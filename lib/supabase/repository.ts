// Live Supabase implementation — mapped and proven against the real
// project on 2026-12-20 (see docs/admin-live-test-2026-12-20.md). The
// browser holds only the publishable key plus the admin's own JWT; every
// admin check in Postgres also demands TOTP (aal2), so a stolen password
// or email code alone buys nothing. There is deliberately no service-role
// key anywhere in this app, no direct read of pets/profiles/medical
// tables, no price write and no audit edit — the schema doesn't offer
// those doors and this client doesn't pretend it does.
//
// Where the UI's words and the database's words differ (ticket "pending"
// vs pending_us, announcement "live" vs published, refund queues that
// don't exist), this file is the one place that translates, in both
// directions, so screens never have to know.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AdminRepository } from "../repository";
import { MODERATION_DEFAULTS, moderationFromJson } from "../moderation";
import {
  KILL_SWITCHES, RATE_SURFACES, checkAnnouncement, checkKillSwitch, checkRateLimits,
  hasPlaceholder, normalizeConfig,
  type ConfigVersionRow, type SettingsPatch,
} from "../app-settings";
import type { LegalData, LegalDocument, LegalDraftInput, LegalKey, LegalVersion } from "../legal";
import {
  emptyStatsBucket, isMissingStatsFunction, isStaleCheckedOn, normaliseDateSource,
  validateVaccineCatalogue, vaccineStatsFromJson,
  type VaccineCatalogueInput, type VaccineKind,
} from "../vaccines";
import type { Announcement, AuditEntry, DateRange, PetSensitive, QrAlert, ReferenceItem, Session, Trust, AccountStatusResult, Appeal, DecideAppealInput, DeletionImpact, DeletionRequest,
  ModerationConfig, RefundRequestStatus, RefundsData, SafetyOutcome, SafetyQueue, SafetySeverity,
  SafetyStatus, ScheduleDeletionInput, SetAccountStatusInput, SessionRevokeOutcome } from "../types";

type Row = Record<string, unknown>;
const s = (v: unknown, d = "") => (v == null ? d : String(v));
const n = (v: unknown) => Number(v ?? 0);
const day = (v: unknown) => s(v).slice(0, 10);
const obj = (v: unknown): Row => (v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {});
const inRange = (at: unknown, r: DateRange) => day(at) >= r.start && day(at) < r.end;

export class SupabaseRepository implements AdminRepository {
  readonly mode = "supabase" as const;
  private db: SupabaseClient;
  constructor() {
    this.db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  }
  private async rpc<T = Row>(name: string, args: Row = {}): Promise<T> {
    const { data, error } = await this.db.rpc(name, args);
    // PC010-PC015 carry a hint written to be shown as-is, so show it.
    if (error) throw new Error(error.hint ? `${error.hint} (${name}: ${error.message})` : `${name}: ${error.message}`);
    return data as T;
  }
  private async from(table: string): Promise<Row[]> {
    const { data, error } = await this.db.from(table).select("*").limit(5000);
    if (error) throw new Error(`${table}: ${error.message}`);
    return (data ?? []) as Row[];
  }
  private range(r: DateRange) { return { p_start: r.start + "T00:00:00Z", p_end: r.end + "T00:00:00Z" }; }
  private async me(): Promise<string> {
    const { data } = await this.db.auth.getUser();
    if (!data.user) throw new Error("Your session has expired — sign in again.");
    return data.user.id;
  }

  // --- Sign-in: email code (the app's own route; admins have no password
  // unless they set one), then TOTP. First time through, the login screen
  // enrols an authenticator right there, because "ask the owner to enrol
  // you in Supabase" isn't a real Supabase feature.
  async signIn(email: string, password: string) {
    const { error } = await this.db.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    return this.totpState();
  }
  async requestEmailCode(email: string) {
    const { error } = await this.db.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) throw new Error(error.message);
  }
  async verifyEmailCode(email: string, code: string) {
    const { error } = await this.db.auth.verifyOtp({ email, token: code, type: "email" });
    if (error) throw new Error(error.message);
    return this.totpState();
  }
  private async totpState() {
    const { data } = await this.db.auth.mfa.listFactors();
    const verified = (data?.totp ?? []).length > 0;
    return { needsTotp: verified, needsEnrolment: !verified };
  }
  async enrolTotp() {
    // A half-finished enrolment from an earlier attempt blocks a new one
    // with the same friendly name, so clear unverified factors first.
    const { data: existing } = await this.db.auth.mfa.listFactors();
    for (const f of existing?.all ?? []) {
      if (f.factor_type === "totp" && f.status !== "verified") await this.db.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await this.db.auth.mfa.enroll({ factorType: "totp", friendlyName: "PawCare admin" });
    if (error) throw new Error(error.message);
    return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
  }
  async confirmTotpEnrolment(factorId: string, code: string): Promise<Session> {
    const { data: ch, error } = await this.db.auth.mfa.challenge({ factorId });
    if (error) throw new Error(error.message);
    const { error: ve } = await this.db.auth.mfa.verify({ factorId, challengeId: ch.id, code });
    if (ve) throw new Error(ve.message);
    return this.adminSession();
  }
  async verifyTotp(code: string): Promise<Session> {
    const { data: factors } = await this.db.auth.mfa.listFactors();
    const factor = factors?.totp?.[0];
    if (!factor) throw new Error("No authenticator is enrolled on this account yet.");
    return this.confirmTotpEnrolment(factor.id, code);
  }
  private async adminSession(): Promise<Session> {
    const role = await this.rpc<string>("current_admin_role");
    if (!role) throw new Error("That code worked, but this account isn't on the admin allowlist (admin_users). The database won't show it anything.");
    const { data } = await this.db.auth.getUser();
    return { email: data.user?.email ?? "", name: data.user?.email ?? "Admin", role: role as Session["role"], demo: false, totpVerified: true };
  }
  demoSession() { return null; }

  // --- Overview and analytics -------------------------------------------------
  async overview(range: DateRange) {
    const span = Date.parse(range.end) - Date.parse(range.start);
    const prev: DateRange = { start: new Date(Date.parse(range.start) - span).toISOString().slice(0, 10), end: range.start };
    const active = (g: string) => this.rpc<Row[]>("admin_active_users", { ...this.range(range), p_granularity: g }).catch(() => []);
    const [o, before, daily, weekly, monthly, funnel, wait] = await Promise.all([
      this.rpc<Row>("admin_stats_overview", this.range(range)),
      this.rpc<Row>("admin_stats_overview", this.range(prev)).catch(() => ({}) as Row),
      active("day"), active("week"), active("month"),
      this.rpc<Row>("admin_activation_funnel", this.range(range)).catch(() => ({}) as Row),
      this.from("waitlist_signups").catch(() => []),
    ]);
    const cur = obj(o.current);
    const k = (key: string, label: string) => ({ key, label, value: n(o[key]),
      previous: before[key] == null ? null : n(before[key]), format: "int" as const });
    const series = (rows: Row[]) => (rows ?? []).map((r) => ({ label: day(r.bucket), value: n(r.care_active_users), secondary: n(r.care_actions) }));
    const alerts = [
      ...(n(cur.lost_pets) ? [{ id: "lost", severity: "high" as const, title: `${n(cur.lost_pets)} pet(s) in lost mode`, detail: "Open lost-pet alerts, with scan counts, are in Support.", href: "/support" }] : []),
      ...(n(cur.open_tickets) ? [{ id: "tickets", severity: "medium" as const, title: `${n(cur.open_tickets)} open support ticket(s)`, detail: "Current queue, whatever range you're looking at.", href: "/support" }] : []),
      ...(n(cur.open_data_requests) ? [{ id: "privacy", severity: "medium" as const, title: `${n(cur.open_data_requests)} open data request(s)`, detail: "The one-month clock runs from receipt.", href: "/privacy" }] : []),
      ...(n(cur.billing_issues) ? [{ id: "billing", severity: "low" as const, title: `${n(cur.billing_issues)} billing issue(s)`, detail: "Synced from the stores through RevenueCat.", href: "/subscriptions" }] : []),
    ];
    return {
      granularity: "day" as const,
      kpis: [k("signups", "Signups"), k("pets_created", "Pets added"), k("care_actions", "Care actions"),
        k("doses_acknowledged", "Doses acknowledged"), k("records_saved", "Records saved"),
        k("new_premium", "New Premium"), k("reminders_sent", "Reminders sent"), k("reminders_failed", "Reminders failed")],
      currentState: Object.entries(cur).map(([label, value]) => ({ label: `${label.replaceAll("_", " ")} (current)`, value: s(value) })),
      activeUsers: series(daily),
      signups: (daily ?? []).map((r) => ({ label: day(r.bucket), value: n(r.signups) })),
      funnel: [["signups", "Signed up"], ["pet_added", "Added a pet"], ["first_record", "First record"],
        ["reminder_scheduled", "Reminder scheduled"], ["care_logged", "Care logged"],
        ["household_invited", "Household invited"], ["premium", "Premium"]].map(([x, label]) => ({
        label, value: n(funnel[x]), source: "postgres" as const })),
      alerts,
      headline: { registered: n(cur.users), registeredNew: n(o.signups),
        pets: n(cur.active_pets), dogs: n(cur.dogs), cats: n(cur.cats),
        premium: n(cur.premium_users), premiumNew: n(o.new_premium),
        premiumPct: n(cur.users) ? Math.round(100 * n(cur.premium_users) / n(cur.users)) : 0,
        // Live revenue comes from RevenueCat only. Not connected = null = "—".
        revenue: null, revenueNote: "RevenueCat isn't connected, so live revenue isn't estimated" },
      activeBy: { daily: series(daily), weekly: series(weekly), monthly: series(monthly) },
      countries: Object.entries(obj(o.signups_by_country)).map(([label, value]) => ({ label, value: n(value) })),
      waitlist: { total: n(cur.waitlist), byCountry: [...new Set(wait.map((w) => s(w.country_code) || "—"))]
        .map((code) => ({ label: code, value: wait.filter((w) => (s(w.country_code) || "—") === code).length }))
        .sort((a, b) => b.value - a.value) },
    };
  }
  async analytics(range: DateRange) {
    const [ov, o, dict] = await Promise.all([this.overview(range),
      this.rpc<Row>("admin_stats_overview", this.range(range)),
      this.from("analytics_event_dictionary").catch(() => [])]);
    return {
      funnel: ov.funnel,
      careFunnel: ov.funnel.filter((f) => ["Added a pet", "First record", "Reminder scheduled", "Care logged"].includes(f.label)),
      featureUsage: [["care_actions", "Care actions"], ["doses_acknowledged", "Doses acknowledged"],
        ["records_saved", "Records saved"], ["trips_created", "Trips planned"], ["qr_scans", "QR scans"],
        ["sitter_links_created", "Sitter links"], ["waitlist_signups", "Waitlist signups"],
        ["reminders_sent", "Reminders sent"]].map(([x, label]) => ({ label, value: n(o[x]) })),
      retention: [], countries: ov.countries,
      eventDictionary: dict.map((r) => ({ event: s(r.event_name), description: s(r.description),
        properties: Array.isArray(r.properties) ? (r.properties as string[]).join(", ") : Object.keys(obj(r.properties)).join(", "),
        pii: r.consent_required ? "Consent required · no medical text" : "No medical text" })),
      posthogConnected: Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY), events: [], // PostHog EU stream; empty until connected
    };
  }

  // --- Users and pets ----------------------------------------------------------
  async users(f: { q?: string; country?: string; plan?: string; status?: string }) {
    const [rows, households] = await Promise.all([this.from("admin_user_directory"), this.from("admin_households").catch(() => [])]);
    // Household size is people, not pets: everyone who shares a pet with you, plus you.
    const byPet = new Map<string, Set<string>>();
    for (const h of households) {
      if (!byPet.has(s(h.pet_id))) byPet.set(s(h.pet_id), new Set());
      byPet.get(s(h.pet_id))!.add(s(h.user_id));
    }
    const size = (id: string) => {
      const people = new Set<string>([id]);
      for (const members of byPet.values()) if (members.has(id)) members.forEach((m) => people.add(m));
      return people.size;
    };
    return rows.map((r) => ({
      id: s(r.user_id), name: s(r.display_name) || s(r.email), email: s(r.email), country: s(r.country_code),
      pets: n(r.active_pets),
      plan: (!r.premium ? "free" : s(r.product_id).includes("lifetime") ? "lifetime"
        : s(r.subscription_status) === "trialing" ? "trial" : r.product_id ? "premium" : "comp") as never,
      status: s(r.account_status, "active") as never,
      signedUp: day(r.joined_at), lastActive: r.last_device_seen_at ? day(r.last_device_seen_at) : day(r.joined_at),
      devices: n(r.devices), householdSize: size(s(r.user_id)), tags: (r.tags as string[]) ?? [],
      statusReasonCode: (r.status_reason_code as string) ?? null,
      statusChangedAt: (r.status_changed_at as string) ?? null,
      statusUntil: (r.status_until as string) ?? null,
      restrictionScope: (r.restriction_scope as never) ?? null,
      statusNote: (r.status_note as string) ?? null,
    })).filter((u) => (!f.q || `${u.name} ${u.email} ${u.id}`.toLowerCase().includes(f.q.toLowerCase()))
      && (!f.country || u.country === f.country) && (!f.plan || u.plan === f.plan) && (!f.status || u.status === f.status));
  }
  async user(id: string) {
    const [all, pets, households, devices, tickets, notes, consents, subs, requests] = await Promise.all([
      this.users({}), this.from("admin_pet_metadata"), this.from("admin_households").catch(() => []),
      this.from("admin_devices").catch(() => []), this.from("support_tickets").catch(() => []),
      this.from("support_notes").catch(() => []), this.from("admin_consents").catch(() => []),
      this.from("admin_subscribers").catch(() => []), this.from("data_requests").catch(() => []),
    ]);
    const u = all.find((x) => x.id === id); if (!u) return null;
    const myPetIds = new Set(households.filter((h) => s(h.user_id) === id).map((h) => s(h.pet_id)));
    const petName = (pid: string) => s(pets.find((p) => s(p.pet_id) === pid)?.name, pid.slice(0, 8));
    const people = new Map<string, { name: string; email: string; role: string; pets: string[] }>();
    for (const h of households.filter((h) => myPetIds.has(s(h.pet_id)) && s(h.user_id) !== id)) {
      const p = people.get(s(h.user_id)) ?? { name: s(h.display_name) || s(h.email), email: s(h.email), role: s(h.role), pets: [] };
      p.pets.push(petName(s(h.pet_id))); people.set(s(h.user_id), p);
    }
    const sub = subs.filter((x) => s(x.user_id) === id).sort((a, b) => s(b.created_at).localeCompare(s(a.created_at)))[0];
    return {
      user: u,
      pets: pets.filter((p) => s(p.owner_id) === id || myPetIds.has(s(p.pet_id))).map((p) => ({
        id: s(p.pet_id), userId: s(p.owner_id), name: s(p.name), species: (s(p.species) as "dog" | "cat"), breed: s(p.breed),
        sex: s(p.sex), born: day(p.date_of_birth), neutered: Boolean(p.neutered),
        microchipMasked: s(p.microchip_masked, "No chip recorded"),
        counts: { vaccines: n(p.vaccines), medications: n(p.active_medications), documents: n(p.documents),
          photos: n(p.photos), visits: n(p.vet_visits), logs: n(p.daily_logs) },
        nextDue: p.next_vaccine_due ? day(p.next_vaccine_due) : null, createdAt: day(p.created_at),
        colour: s(p.colour), weightKg: p.weight_kg == null ? null : n(p.weight_kg),
        gotcha: p.gotcha_date ? day(p.gotcha_date) : null, recentLogs: [],
        travel: n(p.upcoming_trips) ? `${n(p.upcoming_trips)} upcoming trip(s)` : "No trips planned",
        qrStatus: p.qr_lost_mode ? "Lost mode on" : p.qr_enabled ? "Tag enabled" : "No tag / disabled",
        sitter: n(p.active_sitter_links) ? `${n(p.active_sitter_links)} active sitter link(s)` : "No sitter links",
      })),
      household: [...people.values()],
      devices: devices.filter((d) => s(d.user_id) === id).map((d) => ({ platform: s(d.platform), model: "—",
        appVersion: s(d.app_version, "unknown"), lastSeen: day(d.last_seen_at),
        push: (d.has_push_token ? "ok" : "off") as "ok" | "off" })),
      consents: consents.filter((c) => s(c.user_id) === id)
        .sort((a, b) => s(b.recorded_at).localeCompare(s(a.recorded_at)))
        .map((c) => ({ kind: s(c.purpose), granted: Boolean(c.granted), at: day(c.recorded_at), policyVersion: s(c.policy_version) })),
      notes: notes.filter((x) => s(x.user_id) === id && !x.ticket_id)
        .map((x) => ({ id: s(x.id), author: s(x.author_admin_id).slice(0, 8), body: s(x.body), at: day(x.created_at) })),
      tickets: tickets.filter((t) => s(t.user_id) === id).map((t) => this.ticket(t, notes)),
      activity: [],
      subscription: sub ? { plan: s(sub.product_id), store: s(sub.store), status: s(sub.status),
        started: day(sub.created_at), renews: sub.current_period_end ? day(sub.current_period_end) : null } : null,
      dataRequests: requests.filter((r) => s(r.user_id) === id).map((r) => this.dataRequest(r)),
    };
  }
  private ticket(t: Row, notes: Row[] = []) {
    return { id: s(t.id), userId: s(t.user_id) || null, user: s(t.user_id).slice(0, 8) || "—",
      subject: s(t.subject), body: s(t.body),
      status: (s(t.status).startsWith("pending") ? "pending" : s(t.status, "open")) as never,
      priority: s(t.priority, "normal") as never, kind: s(t.kind),
      createdAt: day(t.created_at), appVersion: s(t.app_version), platform: s(t.platform), tags: [],
      internalNotes: notes.filter((x) => s(x.ticket_id) === s(t.id))
        .map((x) => ({ author: s(x.author_admin_id).slice(0, 8), body: s(x.body), at: day(x.created_at) })) };
  }
  private dataRequest(r: Row) {
    return { id: s(r.id), user: s(r.email) || s(r.user_id).slice(0, 8), email: s(r.email),
      type: s(r.request_type) as never, received: day(r.received_at),
      due: day(r.extended_due_at ?? r.due_at),
      status: (s(r.status) === "refused" || s(r.status) === "withdrawn" ? "rejected"
        : s(r.status) === "identity_check" ? "in_progress" : s(r.status)) as never,
      evidence: (r.evidence as string) ?? null };
  }
  async requestBreakGlass(petId: string, reason: string, opts?: { ticket?: string; minutes?: number }): Promise<PetSensitive> {
    const grant = await this.rpc<Row>("admin_request_break_glass",
      { p_pet_id: petId, p_reason: opts?.ticket ? `${reason} · ticket ${opts.ticket}` : reason,
        p_hours: Math.min(4, Math.max(0.05, (opts?.minutes ?? 30) / 60)) });
    const x = await this.rpc<Row>("admin_get_pet_sensitive", { p_pet_id: petId });
    const pet = obj(x.pet); const doctor = x.doctor ? obj(x.doctor) : null;
    return {
      petId, grantId: s(grant.id), expiresAt: s(grant.expires_at),
      microchipFull: s(pet.microchip_number, "No chip recorded"),
      conditions: (pet.conditions as string[]) ?? [], allergies: (pet.allergies as string[]) ?? [],
      medications: ((x.medications as Row[]) ?? []).map((m) => ({ name: s(m.name), dose: s(m.dose_text),
        schedule: [((m.times_of_day as string[]) ?? []).join(", "),
          n(m.interval_days) > 1 ? `every ${n(m.interval_days)} days` : "daily"].filter(Boolean).join(" · "),
        since: day(m.start_date) })),
      doctor: doctor ? { name: s(doctor.name), clinic: s(doctor.clinic_name), phone: s(doctor.phone),
        education: [s(doctor.education_degree), s(doctor.education_university)].filter(Boolean).join(", "),
        experience: doctor.experience_years == null ? "" : `${n(doctor.experience_years)} years` } : null,
      documents: ((x.documents as Row[]) ?? []).map((d) => ({ name: s(d.title), kind: s(d.category), uploaded: day(d.created_at) })),
      // to_jsonb carries the 0014 fields along on its own. Read-only, and
      // only ever inside this grant — admins curate the catalogue, owners
      // own the records, and no write path for these rows exists here.
      vaccines: ((x.vaccines as Row[]) ?? []).map((v) => ({
        name: s(v.name), kind: s(v.kind, "vaccine"),
        dateGiven: v.date_given ? day(v.date_given) : null,
        nextDue: v.next_due ? day(v.next_due) : null,
        source: normaliseDateSource(v.next_due_source, Boolean(v.next_due)),
        cardAttached: Boolean(v.document_id), fromCatalogue: Boolean(v.catalogue_id),
        superseded: Boolean(v.superseded_by_id),
        coversText: (v.covers_text as string) ?? null,
        sourceUrl: (v.next_due_source_url as string) ?? null,
      })),
      photos: ((x.photos as Row[]) ?? []).length,
      notes: [s(pet.markings), pet.passport_number ? "Passport on file" : ""].filter(Boolean).join(" · "),
    };
  }
  async revokeBreakGlass(grantId: string) { await this.rpc("admin_revoke_break_glass", { p_grant_id: grantId }); }
  // --- Moderation & refunds (0007-0010) -------------------------------------
  // Built against the documented surface while nothing's applied live. Two
  // one seam is marked below rather than papered over: the state and
  // deletion RPCs have no user-facing-facts parameter yet, so the email
  // adapter's honest generic floor is what a person gets today. Session
  // revocation is real — admin-revoke-sessions landed during this build.
  async moderationConfig(): Promise<ModerationConfig> {
    try { return moderationFromJson(obj(await this.rpc("moderation_config"))); }
    catch { return { ...MODERATION_DEFAULTS }; } // 0007 not applied yet; fromDatabase stays false
  }

  /**
   * admin-revoke-sessions, which landed while this was being built. The
   * panel calls it after secured, suspended and terminated alike — the
   * RPC's requires_session_revoke flag is only true for secured, where
   * revocation is the whole point, but the other two want devices signed
   * out too and the function accepts all three. It checks trust.manage
   * under the caller's own JWT, so aal2 and the role are decided by SQL.
   * A failure doesn't undo the state change, and the result says so.
   */
  async revokeSessions(userId: string): Promise<SessionRevokeOutcome> {
    const fn = process.env.NEXT_PUBLIC_SESSION_REVOKE_FUNCTION || "admin-revoke-sessions";
    const { data, error } = await this.db.functions.invoke(fn, { body: { user_id: userId } });
    const r = obj(data);
    if (!error && r.ok !== false) {
      const count = r.sessions_revoked == null ? null : Number(r.sessions_revoked);
      return { state: "done", detail:
        `${count == null ? "Sessions revoked" : count === 0 ? "No live sessions to revoke" : `${count} session${count === 1 ? "" : "s"} revoked`} on every device. ${s(r.access_tokens, "Refresh is dead; an access token issued earlier can still read until it expires, and writes stopped when the state changed.")}` };
    }
    // FunctionsHttpError carries the function's own JSON in its context.
    let msg = s(r.error) || error?.message || "the function didn't confirm the revocation";
    const ctx = (error as { context?: Response } | null)?.context;
    if (ctx) { try { msg = s(obj(await ctx.clone().json()).error) || msg; } catch { /* keep the transport message */ } }
    if (/404|not found|failed to (send|fetch)|network|FunctionsFetchError/i.test(msg) && !/user not found/i.test(msg))
      return { state: "not_deployed", detail: `The state change landed and writes already stopped, but the ${fn} Edge Function isn't reachable yet, so devices weren't signed out from here. Deploy it, then use the retry — revoking twice revokes zero.` };
    return { state: "failed", detail: `The state change landed and writes already stopped, but signing devices out failed: ${msg} Treat the sessions as still live, and retry when it's fixed.` };
  }

  async setAccountStatus(x: SetAccountStatusInput): Promise<AccountStatusResult> {
    // The facts travel as their own parameter (0012) and SQL merges them
    // into the queue_email payload, where the template adapter prefers them
    // over the generic floor for the reason code. They never touch p_note:
    // that column is internal, and an email shouldn't be able to reach it.
    const r = obj(await this.rpc("admin_set_account_status", {
      p_user_id: x.userId, p_status: x.status, p_reason_code: x.reasonCode, p_note: x.note,
      p_restriction_scope: x.restrictionScope ?? null, p_until: x.until ?? null,
      p_duration_days: x.durationDays ?? null, p_open_ended: Boolean(x.openEnded),
      p_user_facing_facts: x.userFacingFacts?.trim() || null,
    }));
    const needs = Boolean(r.requires_session_revoke)
      || ["secured", "suspended", "terminated"].includes(s(r.account_status, x.status));
    return {
      status: s(r.account_status, x.status) as never,
      restrictionScope: (r.restriction_scope as never) ?? null,
      statusUntil: (r.status_until as string) ?? null,
      auditId: (r.audit_id as string) ?? null, emailQueued: Boolean(r.email_outbox_id),
      requiresSessionRevoke: needs,
      sessionRevoke: needs ? await this.revokeSessions(x.userId)
        : { state: "not_needed", detail: "This state doesn't revoke sessions." },
      // SQL says whether the facts rode on the mail it queued, so the panel
      // reports that rather than assuming a successful call means they did.
      factsDelivered: Boolean(r.user_facing_facts_included) && Boolean(r.email_outbox_id),
    };
  }

  async safetyQueue(): Promise<SafetyQueue> {
    const [rows, admins] = await Promise.all([
      this.from("admin_safety_queue"),
      // admin_users is settings information: an admin without admins.manage
      // or audit.read sees only their own row, which still allows "assign to me".
      this.from("admin_users").catch(() => []),
    ]);
    const me = await this.db.auth.getUser().then((r) => r.data.user?.id ?? null).catch(() => null);
    return {
      meId: me,
      admins: admins.filter((a) => a.is_active !== false).map((a) => ({
        id: s(a.user_id), name: s(a.display_name) || s(a.email), email: s(a.email) })),
      cases: rows.sort((a, b) => s(b.created_at).localeCompare(s(a.created_at))).map((c) => ({
        id: s(c.id), caseType: s(c.case_type) as never, severity: s(c.severity) as never,
        status: s(c.status) as never, source: s(c.source), targetType: s(c.target_type),
        targetId: (c.target_id as string) ?? null, petId: (c.pet_id as string) ?? null,
        petName: (c.pet_name as string) ?? null, petSpecies: (c.pet_species as string) ?? null,
        subjectUserId: (c.subject_user_id as string) ?? null,
        subjectEmail: (c.subject_email as string) ?? null, subjectName: (c.subject_name as string) ?? null,
        subjectStatus: (c.subject_status as never) ?? null,
        reporterUserId: (c.reporter_user_id as string) ?? null,
        reporterEmail: (c.reporter_email as string) ?? null,
        subjectHash: c.subject_hash ? s(c.subject_hash).slice(0, 16) : null,
        detail: s(c.detail), evidence: obj(c.evidence),
        outcome: (c.outcome as never) ?? null, outcomeNote: (c.outcome_note as string) ?? null,
        assigneeAdminId: (c.assignee_admin_id as string) ?? null,
        createdAt: s(c.created_at), updatedAt: s(c.updated_at),
        acknowledgedAt: (c.acknowledged_at as string) ?? null,
        resolvedAt: (c.resolved_at as string) ?? null,
        canDeleteSubject: Boolean(c.can_delete_subject), isAnomaly: Boolean(c.is_anomaly),
      })),
    };
  }
  async updateSafetyCase(id: string, patch: { status?: SafetyStatus; severity?: SafetySeverity;
    assigneeAdminId?: string | null; clearAssignee?: boolean }) {
    await this.rpc("admin_update_safety_case", { p_case_id: id, p_status: patch.status ?? null,
      p_severity: patch.severity ?? null, p_assignee_admin_id: patch.assigneeAdminId ?? null,
      p_clear_assignee: Boolean(patch.clearAssignee) });
  }
  async resolveSafetyCase(id: string, outcome: SafetyOutcome, note: string) {
    await this.rpc("admin_resolve_safety_case", { p_case_id: id, p_outcome: outcome, p_outcome_note: note });
  }

  async appeals(): Promise<Appeal[]> {
    const rows = await this.from("admin_appeals");
    return rows.sort((a, b) => s(a.decision_due_at).localeCompare(s(b.decision_due_at))).map((a) => ({
      id: s(a.id), userId: s(a.user_id), userEmail: s(a.user_email), displayName: s(a.display_name),
      currentStatus: s(a.current_status) as never, currentScope: (a.current_scope as never) ?? null,
      currentUntil: (a.current_until as string) ?? null, snapshot: obj(a.status_snapshot),
      message: s(a.message), submittedAt: s(a.submitted_at), decisionDueAt: s(a.decision_due_at),
      isOverdue: Boolean(a.is_overdue), decidedAt: (a.decided_at as string) ?? null,
      decidedBy: (a.decided_by as string) ?? null, outcome: (a.outcome as never) ?? null,
      decisionReasons: (a.decision_reasons as string) ?? null, status: s(a.status) as never,
    }));
  }
  async decideAppeal(x: DecideAppealInput): Promise<SessionRevokeOutcome> {
    await this.rpc("admin_decide_appeal", { p_appeal_id: x.appealId, p_outcome: x.outcome,
      p_reasons: x.reasons, p_new_status: x.newStatus ?? null,
      p_restriction_scope: x.restrictionScope ?? null, p_until: x.until ?? null });
    // A reduction that lands on suspended deserves the same sign-out as any
    // other suspension. Upheld leaves the devices as the original change left them.
    return x.outcome === "reduced" && x.newStatus === "suspended"
      ? this.revokeSessions(x.userId)
      : { state: "not_needed", detail: "This decision doesn't call for signing devices out." };
  }

  private impact(x: unknown): DeletionImpact | null {
    const r = obj(x); if (!r.user) return null;
    const u = obj(r.user); const sub = r.subscription ? obj(r.subscription) : null;
    const arr = (v: unknown): Row[] => (Array.isArray(v) ? v as Row[] : []);
    return {
      user: { id: s(u.id), email: s(u.email), displayName: s(u.display_name),
        accountStatus: s(u.account_status) as never, createdAt: s(u.created_at) },
      pets: arr(r.pets).map((p) => ({ petId: s(p.pet_id), name: s(p.name), species: s(p.species),
        status: s(p.status),
        householdMembers: arr(p.household_members).map((m) => ({ userId: s(m.user_id), role: s(m.role),
          displayName: s(m.display_name), email: s(m.email), accountStatus: s(m.account_status) })),
        transferCandidates: (Array.isArray(p.transfer_candidates) ? p.transfer_candidates : []).map(String),
        records: { vaccines: n(obj(p.records).vaccines), medications: n(obj(p.records).medications),
          doses: n(obj(p.records).doses), documents: n(obj(p.records).documents),
          photos: n(obj(p.records).photos), vetVisits: n(obj(p.records).vet_visits) },
        qrEnabled: Boolean(p.qr_enabled), activeSitterLinks: n(p.active_sitter_links) })),
      sharedPets: arr(r.shared_pets).map((p) => ({ petId: s(p.pet_id), name: s(p.name),
        role: s(p.role), ownerId: s(p.owner_id) })),
      subscription: sub ? { store: s(sub.store), productId: s(sub.product_id), status: s(sub.status),
        currentPeriodEnd: (sub.current_period_end as string) ?? null,
        willRenew: Boolean(sub.will_renew), isLifetime: Boolean(sub.is_lifetime),
        storeKeepsBilling: Boolean(sub.store_keeps_billing) } : null,
      activeLinks: { qr: n(obj(r.active_links).qr), sitter: n(obj(r.active_links).sitter) },
      openCases: n(r.open_cases), openAppeals: n(r.open_appeals),
      ownerDeleteDispute: s(r.owner_delete_dispute),
    };
  }
  async deletionImpact(userId: string): Promise<DeletionImpact> {
    const impact = this.impact(await this.rpc("admin_deletion_impact", { p_user_id: userId }));
    if (!impact) throw new Error("The impact preview came back empty — don't schedule anything on the back of it.");
    return impact;
  }
  private deletion(r: Row): DeletionRequest {
    return { id: s(r.id), subjectUserId: s(r.subject_user_id),
      userEmail: (r.user_email as string) ?? (r.contact_email as string) ?? null,
      displayName: (r.display_name as string) ?? null,
      accountStatus: (r.account_status as never) ?? null,
      requestedBy: s(r.requested_by) as never, reasonCode: s(r.reason_code),
      note: (r.note as string) ?? null, safetyCaseId: (r.safety_case_id as string) ?? null,
      requestedAt: s(r.requested_at), scheduledFor: s(r.scheduled_for),
      hardDeleteBy: (r.hard_delete_by as string) ?? null, exportUntil: s(r.export_until),
      status: s(r.status) as never,
      transferChoices: Object.fromEntries(Object.entries(obj(r.transfer_choices)).map(([k, v]) => [k, s(v)])),
      claimedAt: (r.claimed_at as string) ?? null, attempts: n(r.attempts),
      lastError: (r.last_error as string) ?? null, completedAt: (r.completed_at as string) ?? null,
      cancelledAt: (r.cancelled_at as string) ?? null, impact: this.impact(r.impact_snapshot),
      offers: (Array.isArray(r.offers) ? r.offers as Row[] : []).map((o) => ({ id: s(o.id),
        petId: s(o.pet_id), petName: (o.pet_name as string) ?? null, toUserId: s(o.to_user_id),
        toEmail: (o.to_email as string) ?? null, status: s(o.status) as never,
        expiresAt: s(o.expires_at), executedAt: (o.executed_at as string) ?? null })) };
  }
  async scheduleDeletion(x: ScheduleDeletionInput): Promise<DeletionRequest> {
    // The facts go to the subject's deletion notice alone. SQL keeps them
    // off the transfer offers and household notices queued in the same
    // transaction, because why we're deleting someone's account isn't
    // their family's to read.
    const r = await this.rpc<Row>("admin_schedule_deletion", { p_user_id: x.userId,
      p_reason_code: x.reasonCode, p_note: x.note, p_typed_confirmation: x.typedConfirmation,
      p_safety_case_id: x.safetyCaseId ?? null, p_transfer_choices: x.transferChoices,
      p_user_facing_facts: x.userFacingFacts?.trim() || null });
    // The RPC returns the row; the view adds the offers and the person's name.
    const full = (await this.deletionRequests().catch(() => [])).find((d) => d.id === s(obj(r).id));
    // Scheduling disables the account, so the devices go too.
    // The RPC queues the subject's notice in the same transaction, so a
    // returned request means the facts went with it.
    return { ...(full ?? this.deletion(obj(r))), factsDelivered: Boolean(x.userFacingFacts?.trim()),
      sessionRevoke: await this.revokeSessions(x.userId) };
  }
  async deletionRequests(): Promise<DeletionRequest[]> {
    const rows = await this.from("admin_deletion_requests");
    return rows.sort((a, b) => s(a.scheduled_for).localeCompare(s(b.scheduled_for)))
      .map((r) => this.deletion(r));
  }
  async cancelDeletion(id: string, reason: string): Promise<boolean> {
    return Boolean(await this.rpc("admin_cancel_deletion", { p_request_id: id, p_reason: reason }));
  }

  async refunds(range: DateRange): Promise<RefundsData> {
    const [events, requests, flags, notices, summary] = await Promise.all([
      this.from("admin_refund_events"), this.from("admin_refund_requests"),
      this.from("admin_refund_reconciliation"), this.from("admin_notice_log"),
      this.rpc<Row>("admin_refund_summary", this.range(range)),
    ]);
    const num = (v: unknown) => (v == null ? null : Number(v));
    const counts = (v: unknown) => Object.fromEntries(
      Object.entries(obj(v)).map(([k, x]) => [k, n(x)]));
    return {
      events: events.filter((e) => inRange(e.refunded_at, range))
        .sort((a, b) => s(b.refunded_at).localeCompare(s(a.refunded_at))).map((e) => ({
          id: s(e.id), userId: (e.user_id as string) ?? null,
          ownerName: (e.owner_name as string) ?? null, ownerEmail: (e.owner_email as string) ?? null,
          countryCode: (e.country_code as string) ?? null, store: s(e.store),
          productId: (e.product_id as string) ?? null, isLifetime: Boolean(e.is_lifetime),
          subscriptionStatus: (e.status as string) ?? null, refundedAt: s(e.refunded_at),
          amount: num(e.price_amount), currency: (e.price_currency as string) ?? null,
          environment: (e.environment as string) ?? null,
          originalTransactionId: (e.original_transaction_id as string) ?? null,
          webhookEventType: (e.webhook_event_type as string) ?? null,
          eventKind: s(e.event_kind, "refund") as never, initiatedBy: s(e.initiated_by, "unknown"),
          isLatestPeriod: e.is_latest_period == null ? null : Boolean(e.is_latest_period),
          entitlementState: s(e.entitlement_state, "unknown"), isChargeback: Boolean(e.is_chargeback) })),
      // The queue is current state, not a range report: an overdue withdrawal
      // from last month doesn't stop mattering because the bar says 7 days.
      requests: requests.sort((a, b) => s(a.refund_due_by ?? a.received_at)
        .localeCompare(s(b.refund_due_by ?? b.received_at))).map((r) => ({
          id: s(r.id), userId: s(r.user_id), userEmail: (r.user_email as string) ?? null,
          displayName: (r.display_name as string) ?? null,
          countryCode: (r.country_code as string) ?? null,
          accountStatus: (r.account_status as never) ?? null, store: (r.store as string) ?? null,
          plan: (r.plan as string) ?? null, kind: s(r.kind), message: s(r.message),
          purchaseAt: (r.purchase_at as string) ?? null, receivedAt: s(r.received_at),
          statutoryWindowEnds: (r.statutory_window_ends as string) ?? null,
          refundDueBy: (r.refund_due_by as string) ?? null, isOverdue: Boolean(r.is_overdue),
          withinStatutoryWindow: Boolean(r.within_statutory_window),
          status: s(r.status) as never, actionTaken: (r.action_taken as string) ?? null,
          subscriptionId: (r.subscription_id as string) ?? null,
          refundEventId: (r.refund_event_id as string) ?? null,
          handledBy: (r.handled_by as string) ?? null, updatedAt: s(r.updated_at),
          closedAt: (r.closed_at as string) ?? null })),
      reconciliation: flags.map((f) => ({ flag: s(f.flag), severity: s(f.severity),
        userId: (f.user_id as string) ?? null, userEmail: (f.user_email as string) ?? null,
        subscriptionId: (f.subscription_id as string) ?? null,
        refundEventId: (f.refund_event_id as string) ?? null,
        refundRequestId: (f.refund_request_id as string) ?? null,
        store: (f.store as string) ?? null, amount: num(f.amount),
        currency: (f.currency as string) ?? null, eventAt: (f.event_at as string) ?? null,
        detail: obj(f.detail) })),
      notices: notices.sort((a, b) => s(b.at).localeCompare(s(a.at))).map((x) => ({
        id: s(x.id), userId: (x.user_id as string) ?? null,
        userEmail: (x.user_email as string) ?? null, templateKey: s(x.template_key),
        status: s(x.status), provider: (x.provider as string) ?? null,
        providerMessageId: (x.provider_message_id as string) ?? null,
        error: (x.error as string) ?? null, at: s(x.at) })),
      summary: {
        byCurrency: (Array.isArray(summary.by_currency) ? summary.by_currency as Row[] : [])
          .map((x) => ({ currency: (x.currency as string) ?? null, store: s(x.store),
            eventKind: s(x.event_kind), events: n(x.events), amount: num(x.amount) })),
        requests: counts(summary.requests), requestsByKind: counts(summary.requests_by_kind),
        overdueRequests: n(summary.overdue_requests),
        goodwillRefundDays: n(summary.goodwill_refund_days) || MODERATION_DEFAULTS.goodwillRefundDays,
      },
    };
  }
  async updateRefundRequest(id: string, status: RefundRequestStatus,
    actionTaken?: string, refundEventId?: string | null) {
    await this.rpc("admin_update_refund_request", { p_request_id: id, p_status: status,
      p_action_taken: actionTaken?.trim() || null, p_refund_event_id: refundEventId ?? null });
  }
  async accountAction(userId: string, action: string, reason: string) {
    if (action === "comp_premium") { await this.rpc("admin_grant_entitlement", { p_user_id: userId, p_source: "comp", p_reason: reason, p_days: 90 }); return; }
    // Force sign-out and code resend are Auth API calls that need the service
    // role, which lives in an Edge Function that doesn't exist yet. The
    // schema's admin_log_account_action only records that one happened, so
    // calling it here would file an audit row for something nobody did.
    void userId; void reason;
    throw new Error("Force sign-out and code resend need the admin Edge Function (service role), which isn't deployed yet. Nothing was logged, because nothing happened. Changing the account state does work today, and securing it revokes sessions when that function lands.");
  }
  async addSupportNote(userId: string, body: string) {
    const { error } = await this.db.from("support_notes").insert({ user_id: userId, body, author_admin_id: await this.me() });
    if (error) throw new Error(error.message);
  }
  async usersStats() {
    const [households, devices] = await Promise.all([this.from("admin_households").catch(() => []), this.from("admin_devices").catch(() => [])]);
    const byPet = new Map<string, Set<string>>();
    for (const h of households) {
      if (!byPet.has(s(h.pet_id))) byPet.set(s(h.pet_id), new Set());
      byPet.get(s(h.pet_id))!.add(s(h.user_id));
    }
    const shared = [...byPet.values()].filter((m) => m.size > 1);
    return { households: shared.length, sharedPets: shared.length,
      iosDevices: devices.filter((d) => s(d.platform) === "ios").length,
      androidDevices: devices.filter((d) => s(d.platform) === "android").length,
      stalePushTokens: 0 }; // no stale definition yet — the user's call, see gaps doc
  }

  // --- Subscriptions ------------------------------------------------------------
  private async publishedConfig(): Promise<Row> {
    const rows = await this.from("app_config_versions").catch(() => []);
    return obj(rows.find((r) => s(r.status) === "published")?.config);
  }
  async subscriptions(range: DateRange) {
    const [stats, products, subs, grants, hooks, config] = await Promise.all([
      this.rpc<Row>("admin_subscription_stats", this.range(range)).catch(() => ({}) as Row),
      this.from("store_products").catch(() => []), this.from("admin_subscribers").catch(() => []),
      this.from("entitlement_grants").catch(() => []), this.from("webhook_events").catch(() => []),
      this.publishedConfig(),
    ]);
    const pay = obj(config.paywall);
    const store = (x: unknown) => (s(x) === "app_store" ? "apple" : "google") as never;
    return {
      kpis: [{ key: "new", label: "New subscriptions", value: n(stats.new_subscriptions), previous: null, format: "int" as const },
        { key: "premium", label: "Premium now", value: n(stats.current_premium_users), previous: null, format: "int" as const },
        { key: "grants", label: "Grants given", value: n(stats.grants_given), previous: null, format: "int" as const },
        { key: "refunds", label: "Refunds landed", value: n(stats.refunds), previous: null, format: "int" as const },
        { key: "expiring", label: "Expiring in 30 days", value: n(stats.expiring_30d), previous: null, format: "int" as const },
        { key: "rev", label: "Revenue", value: 0, previous: null, format: "money" as const, note: "RevenueCat owns revenue" }],
      products: products.map((p) => ({ id: `${s(p.store)}|${s(p.product_id)}`, store: store(p.store), productId: s(p.product_id),
        title: s(p.display_name) || s(p.product_id),
        priceDisplay: p.price_amount == null ? "Not synced from the store yet" : `${s(p.price_currency)} ${n(p.price_amount).toFixed(2)}`,
        period: s(p.period), offered: Boolean(p.is_offered), syncedAt: day(p.synced_at) })),
      subscribers: subs.map((x) => ({ userId: s(x.user_id), name: s(x.email), email: s(x.email), country: s(x.country_code),
        plan: s(x.product_id), store: store(x.store),
        status: (x.is_lifetime ? "lifetime" : s(x.status) === "trialing" ? "trial"
          : s(x.status) === "cancelled" ? "cancelled_paid" : s(x.status, "active")) as never,
        started: day(x.created_at), renews: x.current_period_end ? day(x.current_period_end) : null })),
      grants: grants.map((g) => ({ id: s(g.id), user: s(g.user_id), kind: s(g.source, "comp") as never, reason: s(g.reason),
        expires: g.expires_at ? day(g.expires_at) : "No expiry", grantedBy: s(g.granted_by).slice(0, 8),
        active: !g.revoked_at && (!g.expires_at || s(g.expires_at) > new Date().toISOString()) })),
      promos: [], // no promo table on purpose — what codes are for is still the user's call
      webhookEvents: hooks.filter((h) => inRange(h.received_at, range))
        .map((h) => ({ id: s(h.id), type: s(h.event_type), at: s(h.received_at),
          status: (s(h.status) === "replay_queued" || s(h.status) === "received" ? "queued"
            : s(h.status) === "ignored" ? "duplicate" : s(h.status, "processed")) as never })),
      revenuecatConnected: Boolean(process.env.NEXT_PUBLIC_REVENUECAT_PROJECT_ID),
      rules: { freePets: n(pay.free_pet_limit) || 2, remindersFree: pay.reminders_free !== false,
        recordsNeverLocked: pay.records_never_locked !== false },
      // Display only, from the published config. Trial length and prices
      // aren't read here because the stores own them; trial_days still sits
      // in old config versions and admin_save_settings() refuses it.
      offer: (() => { const c = normalizeConfig(config).paywall; return {
        freePetLimit: c.free_pet_limit, freeOtherPeopleLimit: c.free_other_people_limit,
        premiumStoreLive: c.premium_store_live, paywallHeadline: c.headline,
        paywallSub: c.sub_copy, showLifetime: c.show_lifetime,
        annualBestValue: c.annual_best_value }; })(),
    };
  }
  async setProductOffered(id: string, offered: boolean) {
    const [store, productId] = id.split("|");
    await this.rpc("admin_set_product_offered", { p_store: store, p_product_id: productId, p_is_offered: offered });
  }
  async revokeGrant(id: string, reason: string) { await this.rpc("admin_revoke_entitlement", { p_grant_id: id, p_reason: reason }); }
  async replayWebhook(id: string) { await this.rpc("admin_replay_webhook", { p_event_id: id }); }
  async grantPremium(userId: string, duration: string, reason: string) {
    const days = duration === "1 month" ? 30 : duration === "3 months" ? 90 : duration === "12 months" ? 365 : null;
    await this.rpc("admin_grant_entitlement", { p_user_id: userId, p_source: "comp", p_reason: reason, p_days: days });
  }
  async extendTrial(userId: string, days: number, reason: string) {
    await this.rpc("admin_grant_entitlement", { p_user_id: userId, p_source: "trial_extension", p_reason: reason, p_days: days });
  }
  async createPromo(): Promise<void> {
    throw new Error("Promo codes don't exist yet, on purpose: nothing in the app can redeem one. Decide what they're for first (docs/admin-backend-gaps.md). Comp Premium from the user screen works today.");
  }
  async setPromoActive(): Promise<void> { throw new Error("Promo codes don't exist yet — see docs/admin-backend-gaps.md."); }
  async checkPriceSync() {
    return process.env.NEXT_PUBLIC_REVENUECAT_PROJECT_ID
      ? "RevenueCat is configured; store_products holds the last synced prices shown here."
      : "RevenueCat isn't connected, so there's no live sync to compare against. Prices shown are planned, not store-confirmed.";
  }

  // --- Help, settings, legal, reference --------------------------------------
  async content() {
    const help = await this.from("help_articles").catch(() => []);
    return { helpArticles: help.map((h) => ({ id: s(h.id), title: s(h.title),
      locale: s(h.locale), status: s(h.status), updated: day(h.updated_at) })) };
  }

  /** Audit rows for one family of actions, newest first. The log is
   *  append-only and permission-checked, so a role that can't read it gets
   *  an honest note instead of an empty screen pretending nothing happened. */
  private async auditFor(actions: string[]): Promise<{ audit: AuditEntry[]; note: string | null }> {
    const { data, error } = await this.db.from("audit_log").select("*")
      .in("action", actions).order("created_at", { ascending: false }).limit(120);
    if (error) return { audit: [], note: `The audit log isn't readable with this role (${error.message}). The entries still exist; an owner or read-only admin can see them.` };
    return { note: null, audit: ((data ?? []) as Row[]).map((a) => ({
      id: s(a.id), at: s(a.created_at),
      actor: s(a.actor_email) || s(a.actor_admin_id).slice(0, 8) || "system",
      action: s(a.action), targetType: s(a.target_type), target: s(a.target_id),
      reason: (a.reason as string) ?? null,
      before: a.before ? JSON.stringify(a.before) : undefined,
      after: a.after ? JSON.stringify(a.after) : undefined })) };
  }
  private configRow(v: Row, names: Map<string, string>): ConfigVersionRow {
    return { version: n(v.version), status: s(v.status) as ConfigVersionRow["status"],
      createdAt: s(v.created_at), publishedAt: v.published_at ? s(v.published_at) : null,
      createdBy: names.get(s(v.created_by)) ?? (s(v.created_by).slice(0, 8) || "seed"),
      note: s(v.change_note),
      rolledBackFrom: v.rolled_back_from == null ? null : n(v.rolled_back_from),
      config: normalizeConfig(v.config),
      // Judged on the stored JSON, not the normalised view: publish
      // re-validates what's stored, placeholders and all.
      placeholder: hasPlaceholder(v.config) };
  }
  private async adminNames(): Promise<Map<string, string>> {
    const admins = await this.from("admin_users").catch(() => []);
    return new Map(admins.map((a) => [s(a.user_id), s(a.email) || s(a.display_name)]));
  }
  private announcementRow(a: Row): Announcement {
    return { id: s(a.id), title: s(a.title), body: s(a.body),
      severity: (s(a.severity, "info")) as Announcement["severity"],
      countries: (a.country_codes as string[]) ?? [],
      minAppVersion: a.min_app_version ? s(a.min_app_version) : null,
      maxAppVersion: a.max_app_version ? s(a.max_app_version) : null,
      linkUrl: a.link_url ? s(a.link_url) : null,
      starts: day(a.starts_at), ends: a.ends_at ? day(a.ends_at) : "",
      status: s(a.status, "draft") as Announcement["status"] };
  }

  async appSettings() {
    const [cfg, flags, ann, names, log] = await Promise.all([
      this.from("app_config_versions"), this.from("feature_flags"),
      this.from("announcements"), this.adminNames(),
      this.auditFor(["config.draft_saved", "config.published", "config.rollback_created",
        "feature_flag.set", "trust.rate_limits_saved"]),
    ]);
    const known = KILL_SWITCHES.map((k) => k.key);
    return {
      versions: cfg.map((v) => this.configRow(v, names)).sort((a, b) => b.version - a.version),
      // Only the switches a trigger reads. Anything else in the table would
      // be a toggle wired to nothing, so it's named rather than shown.
      flags: KILL_SWITCHES.map((k) => {
        const f = flags.find((x) => s(x.key) === k.key);
        return { key: k.key, description: f ? s(f.description) : k.description,
          enabled: f ? Boolean(f.enabled) : true,
          rollout: f ? n(f.rollout_percent) : 100,
          countries: (f?.country_codes as string[]) ?? [],
          updated: f ? day(f.updated_at) : "" };
      }),
      ignoredFlagKeys: flags.map((f) => s(f.key)).filter((k) => !known.includes(k)),
      announcements: ann.map((a) => this.announcementRow(a))
        .sort((a, b) => b.starts.localeCompare(a.starts)),
      audit: log.audit, auditNote: log.note,
    };
  }
  async saveSettings(patch: SettingsPatch, note: string, publish: boolean) {
    // SQL merges this over what's published and validates the whole config,
    // so a screen can't drop keys it doesn't show.
    const row = await this.rpc<Row>("admin_save_settings",
      { p_patch: patch, p_change_note: note, p_publish: publish });
    return this.configRow(row, await this.adminNames());
  }
  async publishConfig(version: number, reason?: string) {
    await this.rpc("admin_publish_config", { p_version: version, p_reason: reason ?? null });
  }
  async rollbackConfig(version: number, reason: string) {
    await this.rpc("admin_rollback_config", { p_to_version: version, p_reason: reason });
  }
  async setFeatureFlag(key: string, enabled: boolean, rollout: number, countries: string[]) {
    checkKillSwitch(key, rollout, countries);
    await this.rpc("admin_set_feature_flag", { p_key: key,
      p_description: KILL_SWITCHES.find((k) => k.key === key)!.description,
      p_enabled: enabled, p_rollout_percent: rollout, p_country_codes: countries,
      p_min_app_version: null });
  }
  async saveAnnouncement(a: Omit<Announcement, "id"> & { id?: string }) {
    checkAnnouncement(a);
    const row: Row = { title: a.title.trim(), body: a.body.trim(), severity: a.severity,
      country_codes: a.countries, min_app_version: a.minAppVersion || null,
      max_app_version: a.maxAppVersion || null, link_url: a.linkUrl || null,
      starts_at: a.starts + "T00:00:00Z",
      ends_at: a.ends ? a.ends + "T23:59:59Z" : null, status: a.status };
    const { error } = a.id
      ? await this.db.from("announcements").update(row).eq("id", a.id)
      : await this.db.from("announcements").insert({ ...row, created_by: await this.me() });
    if (error) throw new Error(error.message);
  }

  // --- Legal documents ---------------------------------------------------------
  private legalRow(v: Row, names: Map<string, string>): LegalVersion {
    return { id: s(v.id), documentKey: s(v.document_key) as LegalKey,
      version: n(v.version), versionLabel: s(v.version_label),
      status: s(v.status) as LegalVersion["status"],
      bodyMarkdown: s(v.body_markdown),
      summaryOfChanges: v.summary_of_changes ? s(v.summary_of_changes) : null,
      isMaterial: Boolean(v.is_material), solicitorChecked: Boolean(v.solicitor_checked),
      solicitorCheckedOn: v.solicitor_checked_on ? day(v.solicitor_checked_on) : null,
      createdAt: s(v.created_at), updatedAt: s(v.updated_at),
      publishedAt: v.published_at ? s(v.published_at) : null,
      createdBy: names.get(s(v.created_by)) ?? (s(v.created_by).slice(0, 8) || "seed") };
  }
  async legal(): Promise<LegalData> {
    const [docs, versions, summary, names, log] = await Promise.all([
      this.from("legal_documents"), this.from("legal_document_versions"),
      this.from("admin_legal_summary").catch(() => []), this.adminNames(),
      this.auditFor(["legal.draft_saved", "legal.published"]),
    ]);
    const documents: LegalDocument[] = docs
      .sort((a, b) => n(a.sort_order) - n(b.sort_order))
      .map((d) => {
        const sum = summary.find((x) => s(x.key) === s(d.key));
        return { key: s(d.key) as LegalKey, title: s(d.title),
          requiresAcceptance: Boolean(d.requires_acceptance), sortOrder: n(d.sort_order),
          versions: versions.filter((v) => s(v.document_key) === s(d.key))
            .map((v) => this.legalRow(v, names)).sort((a, b) => b.version - a.version),
          // admin_legal_summary gives counts without opening who accepted
          // what to anybody who doesn't need it.
          acceptedCurrent: n(sum?.accepted_current), acceptedEver: n(sum?.accepted_ever) };
      });
    return { documents, audit: log.audit, auditNote: log.note };
  }
  async saveLegalDraft(input: LegalDraftInput) {
    const row = await this.rpc<Row>("admin_save_legal_draft", {
      p_document_key: input.documentKey, p_version_label: input.versionLabel,
      p_body_markdown: input.bodyMarkdown,
      p_summary_of_changes: input.summaryOfChanges,
      p_is_material: input.isMaterial, p_solicitor_checked: input.solicitorChecked,
      p_solicitor_checked_on: input.solicitorChecked ? input.solicitorCheckedOn : null,
      p_version_id: input.versionId });
    return this.legalRow(row, await this.adminNames());
  }
  async publishLegal(versionId: string) {
    const row = await this.rpc<Row>("admin_publish_legal", { p_version_id: versionId });
    return this.legalRow(row, await this.adminNames());
  }

  async reference(): Promise<ReferenceItem[]> {
    const [rules, vacc, guides, reviews] = await Promise.all([
      this.from("country_rules").catch(() => []), this.from("vaccine_catalogue").catch(() => []),
      this.from("symptom_guides").catch(() => []), this.from("reference_reviews").catch(() => []),
    ]);
    const history = (id: string) => reviews.filter((r) => s(r.entity_id) === id)
      .sort((a, b) => s(b.created_at).localeCompare(s(a.created_at)))
      .map((r) => ({ at: day(r.created_at), by: s(r.reviewer_name) || s(r.reviewer_admin_id).slice(0, 8),
        action: s(r.notes) || `${s(r.from_status)} → ${s(r.to_status)}` }));
    const stale = isStaleCheckedOn;
    // The vet who last approved or published a row, from the reviews the
    // transition RPC writes. Catalogue rows seeded as published have none,
    // and the panel shows that gap instead of inventing a reviewer.
    const reviewer = (id: string): string | null => {
      const latest = reviews
        .filter((r) => s(r.entity_id) === id && s(r.reviewer_name).trim()
          && ["approved", "published"].includes(s(r.to_status)))
        .sort((a, b) => s(b.created_at).localeCompare(s(a.created_at)))[0];
      return latest ? s(latest.reviewer_name) : null;
    };
    const status = (r: Row) => (s(r.review_status, "draft") === "retired" ? "draft" : s(r.review_status, "draft")) as never;
    return [
      ...rules.map((r): ReferenceItem => ({ id: s(r.id), kind: "country_rule",
        title: s(r.title) || s(r.rule_key), country: s(r.country_code), status: status(r),
        source: s(r.source_url), sourceUrl: s(r.source_url) || null,
        checkedOn: day(r.checked_on), reviewer: reviewer(s(r.id)),
        clinical: false, stale: stale(day(r.checked_on)), history: history(s(r.id)) })),
      // Real source and checked date at last (0014). Before that migration
      // this column showed the booklet name and updated_at, which looked
      // like provenance and wasn't; rows nobody has checked now arrive
      // empty and the panel pills them as such.
      ...vacc.map((r): ReferenceItem => ({ id: s(r.id), kind: "vaccine",
        title: s(r.local_name) || s(r.plain_name), country: s(r.country_code), status: status(r),
        source: s(r.source_name), sourceUrl: (r.source_url as string) ?? null,
        checkedOn: r.checked_on ? day(r.checked_on) : "", reviewer: reviewer(s(r.id)),
        clinical: true, stale: stale(r.checked_on ? day(r.checked_on) : null),
        history: history(s(r.id)),
        vaccine: {
          species: s(r.species) === "cat" ? "cat" : "dog",
          localName: s(r.local_name), plainName: s(r.plain_name),
          vaccineKind: (s(r.kind, "vaccine") as VaccineKind),
          typicalIntervalMonths: r.typical_interval_months == null ? null : n(r.typical_interval_months),
          travelOnly: Boolean(r.travel_only), sortOrder: n(r.sort_order),
          sourceName: (r.source_name as string) ?? null,
          sourceUrl: (r.source_url as string) ?? null,
          checkedOn: r.checked_on ? day(r.checked_on) : null,
        } })),
      ...guides.map((r): ReferenceItem => ({ id: s(r.id), kind: "symptom_guide",
        title: s(r.title), country: "GB/IE", status: status(r), source: s(r.slug),
        checkedOn: day(r.reviewed_on ?? r.updated_at), reviewer: (r.reviewed_by as string) ?? null,
        clinical: true, stale: stale(day(r.reviewed_on)), history: history(s(r.id)) })),
    ];
  }
  async transitionReference(id: string, to: string, reviewer?: string) {
    const items = await this.reference(); const it = items.find((x) => x.id === id);
    const kind = it?.kind === "vaccine" ? "vaccine_catalogue" : it?.kind ?? "country_rule";
    await this.rpc("admin_transition_reference", { p_entity_type: kind, p_entity_id: id, p_to_status: to, p_reviewer_name: reviewer ?? null });
  }
  async markReferenceChecked(id: string) { await this.rpc("admin_mark_reference_checked", { p_entity_id: id }); }

  /**
   * A direct table write, because that's the door the schema built:
   * content.write insert/update policies plus the audit trigger, no RPC in
   * between. The update policy only lets a row land in draft or in_review,
   * so editing an approved or published row demotes it in the same update —
   * and only when the editor explicitly confirmed that, never quietly. A
   * retired row (which the panel lists as a draft) comes back as a real
   * draft, which is safe: drafts aren't visible to owners either way.
   */
  async saveVaccineCatalogue(raw: VaccineCatalogueInput) {
    const input = validateVaccineCatalogue(raw, new Date().toISOString().slice(0, 10));
    let landing: string = "draft";
    if (input.id) {
      const { data, error } = await this.db.from("vaccine_catalogue")
        .select("id, review_status").eq("id", input.id).maybeSingle();
      if (error) throw new Error(`vaccine_catalogue: ${error.message}`);
      if (!data) throw new Error("That catalogue row doesn't exist any more — refresh the page and try again.");
      const before = s((data as Row).review_status, "draft");
      if ((before === "published" || before === "approved") && !input.demoteToDraft)
        throw new Error(before === "published"
          ? "A published row can't be edited in place — the database only lets an editor leave a row in draft or in review. Confirm the demotion, or re-check the source instead."
          : "An approved row can't be edited in place. Confirm dropping the approval first.");
      landing = before === "in_review" ? "in_review" : "draft";
    }
    const row = {
      country_code: input.country, species: input.species,
      local_name: input.localName, plain_name: input.plainName, kind: input.vaccineKind,
      typical_interval_months: input.typicalIntervalMonths,
      travel_only: input.travelOnly, sort_order: input.sortOrder,
      source_name: input.sourceName, source_url: input.sourceUrl,
      checked_on: input.checkedOn, review_status: landing,
    };
    const query = input.id
      ? this.db.from("vaccine_catalogue").update(row).eq("id", input.id)
      : this.db.from("vaccine_catalogue").insert(row);
    const { data, error } = await query.select("id");
    if (error) {
      if (error.code === "23505" || /duplicate key|unique/i.test(error.message))
        throw new Error(`There's already a ${input.country} ${input.species} row called “${input.localName}”. Edit that one instead of making a second.`);
      if (/source_name|source_url|checked_on/.test(error.message) && /column|schema cache/i.test(error.message))
        throw new Error("The catalogue source columns aren't live yet (migration 0014), so this save can't land. Nothing was changed — try again once it's applied.");
      if (error.code === "42501" || /row-level security/i.test(error.message))
        throw new Error("The database refused this write: catalogue editing needs the content.write permission with a verified authenticator, and a row can only be left in draft or in review.");
      throw new Error(`vaccine_catalogue: ${error.message}`);
    }
    if (!data?.length)
      throw new Error("The database didn't change any row — your role may not hold content.write, or the row moved under you. Refresh and look again before retrying.");
  }

  /** Aggregates only; a missing function costs the card, not the page. */
  async vaccineSourceStats(range: DateRange) {
    try {
      return vaccineStatsFromJson(await this.rpc("admin_vaccine_source_stats", this.range(range)));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (!isMissingStatsFunction(message)) throw e;
      return {
        available: false,
        unavailableReason: "admin_vaccine_source_stats isn't live in the database yet (migration 0014), so there's nothing honest to show here. The rest of Analytics is unaffected, and this card fills itself in once the migration lands.",
        created: emptyStatsBucket(), current: emptyStatsBucket(),
        currentTotal: 0, currentSuperseded: 0,
      };
    }
  }

  // --- Support, messaging, privacy, trust ------------------------------------------
  private qrAlerts(rows: Row[]): QrAlert[] {
    return rows.map((a) => ({ id: s(a.id), pet: s(a.pet_name), breed: s(a.breed),
      species: s(a.species) as "dog" | "cat", owner: s(a.owner_name) || s(a.owner_email),
      status: s(a.status, "lost") as "lost" | "found", area: s(a.last_known_area, "Not given"),
      at: s(a.found_at ?? a.missing_at), scans: n(a.scans_during_alert),
      note: s(a.lost_note, a.qr_enabled ? "Tag enabled; finder details stay in the relay." : "Tag disabled.") }));
  }
  async support(range: DateRange) {
    const [tickets, wait, notes, alerts, stats] = await Promise.all([
      this.from("support_tickets"), this.from("waitlist_signups").catch(() => []),
      this.from("support_notes").catch(() => []), this.from("admin_qr_alerts").catch(() => []),
      this.rpc<Row>("admin_support_stats", this.range(range)).catch(() => ({}) as Row)]);
    return { tickets: tickets.map((t) => this.ticket(t, notes)),
      waitlist: wait.map((w) => ({ email: s(w.email), country: s(w.country_code),
        pets: ((w.pet_species as string[]) ?? []).join(" + ") || "—", at: day(w.created_at) })),
      qrAlerts: this.qrAlerts(alerts),
      kpis: [{ key: "open", label: "Open now", value: n(stats.current_open), previous: null, format: "int" as const },
        { key: "created", label: "Tickets in range", value: n(stats.tickets_created), previous: null, format: "int" as const },
        { key: "resolved", label: "Resolved in range", value: n(stats.tickets_resolved), previous: null, format: "int" as const },
        { key: "waitlist", label: "Waitlist in range", value: n(stats.waitlist_signups), previous: null, format: "int" as const },
        { key: "lost", label: "Pets lost now", value: n(stats.current_lost), previous: null, format: "int" as const }] };
  }
  async updateTicket(id: string, patch: { status?: string; priority?: string; note?: string }) {
    if (patch.status || patch.priority) {
      const row: Row = {};
      if (patch.status) {
        row.status = patch.status === "pending" ? "pending_us" : patch.status;
        // The check constraint ties resolved_at to resolved/closed both ways.
        row.resolved_at = ["resolved", "closed"].includes(patch.status) ? new Date().toISOString() : null;
      }
      if (patch.priority) row.priority = patch.priority;
      const { error } = await this.db.from("support_tickets").update(row).eq("id", id);
      if (error) throw new Error(error.message);
    }
    if (patch.note) {
      const { data } = await this.db.from("support_tickets").select("user_id").eq("id", id).single();
      const { error } = await this.db.from("support_notes")
        .insert({ ticket_id: id, user_id: (data as Row | null)?.user_id ?? null, body: patch.note, author_admin_id: await this.me() });
      if (error) throw new Error(error.message);
    }
  }
  async logExport(what: string) { await this.rpc("admin_log_export", { p_kind: what, p_rows: 0, p_reason: "Admin export" }); }
  async messaging(range: DateRange) {
    const [stats, deliveries, templates, campaigns] = await Promise.all([
      this.rpc<Row>("admin_messaging_stats", this.range(range)).catch(() => ({}) as Row),
      this.from("reminder_deliveries").catch(() => []), this.from("message_templates").catch(() => []),
      this.from("campaigns").catch(() => [])]);
    const byStatus = obj(stats.deliveries_by_status);
    const inWin = deliveries.filter((d) => inRange(d.attempted_at, range));
    const byDay = new Map<string, { label: string; value: number; secondary: number }>();
    for (const d of inWin) {
      const row = byDay.get(day(d.attempted_at)) ?? { label: day(d.attempted_at), value: 0, secondary: 0 };
      if (s(d.status) === "sent") row.value++; else row.secondary++;
      byDay.set(row.label, row);
    }
    return { kpis: [{ key: "sent", label: "Reminders sent", value: n(byStatus.sent), previous: null, format: "int" as const },
        { key: "due", label: "Reminders due", value: n(stats.reminders_due), previous: null, format: "int" as const },
        { key: "failed", label: "Failed / no device", value: n(byStatus.failed) + n(byStatus.invalid_token) + n(byStatus.no_devices), previous: null, format: "int" as const },
        { key: "nodevice", label: "Owners without a device", value: n(stats.users_without_devices), previous: null, format: "int" as const },
        { key: "campaigns", label: "Campaigns sent", value: n(stats.campaigns_sent), previous: null, format: "int" as const }],
      deliveries: [...byDay.values()].sort((a, b) => a.label.localeCompare(b.label)),
      failures: inWin.filter((d) => s(d.status) !== "sent").slice(0, 50).map((d) => ({ at: s(d.attempted_at),
        channel: (s(d.channel) === "email" ? "email" : "push") as "push" | "email",
        category: s(d.source_type, "reminder"), error: s(d.error_code) || s(d.status), user: s(d.user_id).slice(0, 8) })),
      templates: templates.map((t) => ({ key: s(t.key), channel: s(t.kind), subject: s(t.title), updated: day(t.updated_at) })),
      campaigns: campaigns.map((c) => ({ id: s(c.id), name: s(c.name), status: s(c.status),
        audience: s(obj(c.segment).audience, "Marketing consent only"),
        approver: c.approved_by ? s(c.approved_by).slice(0, 8) : null,
        scheduled: c.scheduled_at ? day(c.scheduled_at) : null })),
      quietHours: { start: "22:00", end: "07:00" }, staleTokens: 0 };
  }
  async cleanPushTokens(): Promise<number> {
    throw new Error("There's no stale-token definition yet, and invalid tokens already delete themselves when FCM rejects them. See docs/admin-backend-gaps.md.");
  }
  async createCampaign(name: string, audience: string) {
    const { error } = await this.db.from("campaigns").insert({ name, channel: "email",
      segment: { audience }, consent_purpose: "marketing", status: "draft", created_by: await this.me() });
    if (error) throw new Error(error.message);
  }
  async privacy(range: DateRange) {
    const [req, inc, ret, sub, grants, stats] = await Promise.all([
      this.from("data_requests"), this.from("privacy_incidents").catch(() => []),
      this.from("retention_rules").catch(() => []), this.from("sub_processors").catch(() => []),
      this.from("break_glass_grants").catch(() => []),
      this.rpc<Row>("admin_privacy_stats", this.range(range)).catch(() => ({}) as Row)]);
    const inWin = grants.filter((g) => inRange(g.granted_at, range));
    return {
      requests: req.map((r) => this.dataRequest(r)),
      kpis: [{ key: "received", label: "Requests in range", value: n(stats.requests_received), previous: null, format: "int" as const },
        { key: "completed", label: "Completed in range", value: n(stats.requests_completed), previous: null, format: "int" as const },
        { key: "overdue", label: "Overdue now", value: n(stats.current_overdue), previous: null, format: "int" as const },
        { key: "due7", label: "Due within 7 days", value: n(stats.current_due_7d), previous: null, format: "int" as const },
        { key: "bg", label: "Break-glass grants", value: n(stats.break_glass_grants), previous: null, format: "int" as const },
        { key: "bga", label: "Break-glass reads", value: n(stats.break_glass_accesses), previous: null, format: "int" as const }],
      incidents: inc.map((i) => ({ id: s(i.id), title: s(i.title), discovered: day(i.detected_at),
        icoDue: s(i.ico_due_at), status: s(i.status), risk: s(i.severity) })),
      retention: ret.map((r) => ({ data: s(r.description) || s(r.key), keep: `${n(r.retain_days)} days`, action: s(r.action) })),
      subprocessors: sub.map((x) => ({ name: s(x.name), purpose: s(x.purpose), region: s(x.region),
        dpa: x.dpa_signed_on ? `Signed ${day(x.dpa_signed_on)}` : "Not signed yet" })),
      breakGlassCount: inWin.length,
      breakGlassLog: inWin.sort((a, b) => s(b.granted_at).localeCompare(s(a.granted_at)))
        .map((g) => ({ id: s(g.id), at: s(g.granted_at), actor: s(g.admin_id).slice(0, 8),
          action: g.revoked_at ? "break_glass.revoked" : "break_glass.granted",
          targetType: "pet", target: s(g.pet_id), reason: s(g.reason) })),
    };
  }
  async updateDataRequest(id: string, status: string, evidence?: string) {
    const dbStatus = status === "rejected" ? "refused" : status;
    const row: Row = { status: dbStatus, handled_by: await this.me() };
    if (evidence) row.evidence = evidence;
    if (dbStatus === "in_progress") row.identity_verified_at = new Date().toISOString();
    if (["completed", "refused", "withdrawn"].includes(dbStatus)) row.completed_at = new Date().toISOString();
    const { error } = await this.db.from("data_requests").update(row).eq("id", id);
    if (error) throw new Error(error.message);
  }
  async trust(range: DateRange) {
    const [stats, rules, blocks, events, alerts] = await Promise.all([
      this.rpc<Row>("admin_trust_stats", this.range(range)).catch(() => ({}) as Row),
      this.from("rate_limit_rules").catch(() => []), this.from("public_link_blocks").catch(() => []),
      this.from("public_link_events").catch(() => []), this.from("admin_qr_alerts").catch(() => [])]);
    const inWin = events.filter((e) => inRange(e.created_at, range));
    const byDay = new Map<string, { label: string; value: number; secondary: number }>();
    for (const e of inWin) {
      const row = byDay.get(day(e.created_at)) ?? { label: day(e.created_at), value: 0, secondary: 0 };
      row.value++; if (s(e.outcome) !== "allowed") row.secondary++;
      byDay.set(row.label, row);
    }
    const outcomes = obj(stats.events_by_outcome);
    return { kpis: [{ key: "events", label: "Public-link events", value: inWin.length, previous: null, format: "int" as const },
        { key: "limited", label: "Rate-limited", value: n(stats.rate_limited), previous: null, format: "int" as const },
        { key: "blocked", label: "Blocked hits", value: n(outcomes.blocked) + n(outcomes.invalid_token), previous: null, format: "int" as const },
        { key: "scans", label: "QR scans", value: n(stats.qr_scans), previous: null, format: "int" as const },
        { key: "blocks", label: "Active blocks", value: n(stats.current_blocks), previous: null, format: "int" as const }],
      events: [...byDay.values()].sort((a, b) => a.label.localeCompare(b.label)),
      // otp stays in the table and out of the panel: Supabase Auth owns
      // email codes, nothing reads that row, and a save carrying it gets
      // refused. Order follows the gateway surfaces, not the alphabet.
      rules: Object.keys(RATE_SURFACES).flatMap((surface) => {
        const r = rules.find((x) => s(x.surface) === surface);
        return r ? [{ surface, maxRequests: n(r.max_requests),
          windowSeconds: n(r.window_seconds), enabled: Boolean(r.is_enabled) }] : [];
      }),
      blocks: blocks.map((b) => ({ id: s(b.id), surface: s(b.surface), target: s(b.subject_hash).slice(0, 16),
        reason: s(b.reason), at: day(b.created_at),
        active: !b.revoked_at && (!b.expires_at || s(b.expires_at) > new Date().toISOString()) })),
      anomalies: Object.entries(obj(stats.events_by_surface)).map(([surface, count]) => ({
        at: range.end, surface, detail: `${n(count)} public-link event(s) in range; ${n(outcomes.rate_limited)} rate-limited overall. A busy tag is also what a lost dog looks like.`,
        severity: "low" as const })),
      qrAlerts: this.qrAlerts(alerts) };
  }
  async setBlock(id: string, active: boolean, reason: string) {
    const { error } = await this.db.from("public_link_blocks")
      .update({ revoked_at: active ? null : new Date().toISOString(), reason }).eq("id", id);
    if (error) throw new Error(error.message);
  }
  async saveRateLimits(rules: Trust["rules"]) {
    checkRateLimits(rules);
    await this.rpc("admin_save_rate_limits", { p_rules: rules.map((r) => ({
      surface: r.surface, max_requests: r.maxRequests,
      window_seconds: r.windowSeconds, is_enabled: r.enabled })) });
  }

  // --- Operations, audit, settings ---------------------------------------------------
  async operations(range: DateRange) {
    const [jobs, backups, versions, usage, integrations, hooks, stats] = await Promise.all([
      this.from("job_runs").catch(() => []), this.from("backup_records").catch(() => []),
      this.from("admin_app_versions").catch(() => []), this.from("usage_snapshots").catch(() => []),
      this.from("integrations").catch(() => []), this.from("webhook_events").catch(() => []),
      this.rpc<Row>("admin_operations_stats", this.range(range)).catch(() => ({}) as Row)]);
    const latest = new Map<string, Row>();
    for (const j of jobs
      .sort((a, b) => s(b.started_at).localeCompare(s(a.started_at)))) {
      if (!latest.has(s(j.job_name))) latest.set(s(j.job_name), j);
    }
    let totalDevices = 0; for (const v of versions) totalDevices += n(v.devices);
    const snap = usage.sort((a, b) => s(b.captured_at).localeCompare(s(a.captured_at)))[0];
    const scheduled = backups.find((b) => s(b.kind) === "restore_test" && s(b.status) === "scheduled");
    const runsInRange = jobs.filter((j) => inRange(j.started_at, range));
    return { kpis: [{ key: "jobs", label: "Job runs in range", value: runsInRange.length, previous: null, format: "int" as const },
        { key: "failed", label: "Failed runs", value: runsInRange.filter((j) => s(j.status) === "failed").length, previous: null, format: "int" as const },
        { key: "audit", label: "Audit actions", value: n(stats.audit_actions), previous: null, format: "int" as const },
        { key: "devices", label: "Devices", value: totalDevices, previous: null, format: "int" as const }],
      jobs: [...latest.values()].map((j) => ({ name: s(j.job_name), lastRun: s(j.started_at),
        status: (s(j.status) === "succeeded" ? "ok" : s(j.status, "running")) as never,
        durationMs: j.finished_at ? Date.parse(s(j.finished_at)) - Date.parse(s(j.started_at)) : 0,
        rows: Object.values(obj(j.counts)).filter((v) => typeof v === "number").length ? Object.values(obj(j.counts)).map((v) => typeof v === "number" ? v : 0).reduce((a: number, v: number) => a + v, 0) : 0 })),
      webhooks: hooks.filter((h) => inRange(h.received_at, range)).map((h) => ({ id: s(h.id), type: s(h.event_type),
        at: s(h.received_at), status: (s(h.status) === "replay_queued" || s(h.status) === "received" ? "queued"
          : s(h.status) === "ignored" ? "duplicate" : s(h.status, "processed")) as never })),
      backups: backups.filter((b) => s(b.status) !== "scheduled")
        .sort((a, b) => s(b.started_at).localeCompare(s(a.started_at)))
        .map((b) => ({ at: s(b.completed_at ?? b.started_at), kind: s(b.kind), status: s(b.status),
          restoreTested: s(b.kind) === "restore_test" && b.completed_at ? day(b.completed_at) : null })),
      versions: versions.map((v) => ({ version: s(v.app_version), platform: s(v.platform), users: n(v.users),
        share: totalDevices ? Math.round(100 * n(v.devices) / totalDevices) : 0, released: day(v.last_seen_at) })),
      usage: snap ? [["Database", snap.database_bytes], ["Storage", snap.storage_bytes]].map(([label, bytes]) => ({
          label: label as string, used: `${(n(bytes) / 1048576).toFixed(1)} MB`, limit: "see Supabase", pct: 0 }))
        .concat([{ label: "Monthly active users", used: s(snap.monthly_active_users), limit: "see Supabase", pct: 0 },
          { label: "Edge invocations", used: s(snap.edge_invocations), limit: "see Supabase", pct: 0 }]) : [],
      integrations: integrations.map((i) => ({ name: s(i.name), purpose: s(i.category),
        status: (s(i.status) === "connected" ? "connected" : s(i.status) === "degraded" || s(i.status) === "error" ? "degraded" : "not_connected") as never,
        detail: [s(i.region), s(obj(i.detail).note)].filter(Boolean).join(" · ") || s(i.status),
        href: s(i.dashboard_url) || undefined })),
      crashes: { connected: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN), note: "Sentry EU isn't connected yet.", issues: [] },
      restoreTestScheduled: scheduled ? day(scheduled.scheduled_for) : null };
  }
  async scheduleRestoreTest(date: string) { await this.rpc("admin_schedule_restore_test", { p_date: date }); }
  async audit(range: DateRange) {
    const rows = await this.from("audit_log");
    return rows.filter((a) => inRange(a.created_at, range))
      .sort((a, b) => s(b.created_at).localeCompare(s(a.created_at)))
      .map((a) => ({ id: s(a.id), at: s(a.created_at), actor: s(a.actor_email) || s(a.actor_admin_id).slice(0, 8),
        action: s(a.action), targetType: s(a.target_type), target: s(a.target_id),
        reason: (a.reason as string) ?? null,
        before: a.before ? JSON.stringify(a.before) : undefined,
        after: a.after ? JSON.stringify(a.after) : undefined }));
  }
  async settings() {
    const [admins, perms] = await Promise.all([
      this.from("admin_users"), this.from("admin_role_permissions").catch(() => [])]);
    const names = [...new Set(perms.map((p) => s(p.permission)))].sort();
    return { admins: admins.map((a) => ({ id: s(a.user_id), email: s(a.email), name: s(a.display_name) || s(a.email),
        role: s(a.role) as never, active: Boolean(a.is_active), mfa: Boolean(a.mfa_enrolled_at),
        lastActive: a.last_active_at ? day(a.last_active_at) : null })),
      permissions: names.map((permission) => ({ permission,
        owner: perms.some((p) => s(p.permission) === permission && s(p.role) === "owner"),
        support: perms.some((p) => s(p.permission) === permission && s(p.role) === "support"),
        content: perms.some((p) => s(p.permission) === permission && s(p.role) === "content"),
        read_only: perms.some((p) => s(p.permission) === permission && s(p.role) === "read_only") })),
      integrations: (await this.operations({ start: "2025-01-01", end: "2999-01-01" })).integrations };
  }
  async upsertAdmin(email: string, role: string, active: boolean) {
    // The person has to exist as a real account first; then this is one RPC.
    const people = await this.users({});
    const person = people.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
    if (!person) throw new Error(`${email} doesn't have a PawCare account yet. They need to sign in to the app (or this panel) once with an email code, then you can add them here.`);
    await this.rpc("admin_upsert_admin", { p_user_id: person.id, p_email: person.email,
      p_display_name: person.name, p_role: role, p_is_active: active });
  }
}
