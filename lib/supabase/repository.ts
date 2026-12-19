// Live Supabase implementation — written against the tested v3.2 schema,
// not yet proven against a real project (none exists yet). The browser holds
// only the anon key plus the admin's own JWT; every admin check in Postgres
// also demands TOTP (aal2), so a stolen password alone buys nothing. There
// is deliberately no service-role key anywhere in this app, no direct read
// of pets/profiles/medical tables, no price write and no audit edit — the
// schema doesn't offer those doors and this client doesn't pretend it does.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AdminRepository } from "../repository";
import type { Announcement, DateRange, OfferConfig, PetSensitive, ReferenceItem, Session, Trust } from "../types";

type Row = Record<string, unknown>;
const s = (v: unknown, d = "") => (v == null ? d : String(v));
const n = (v: unknown) => Number(v ?? 0);
const day = (v: unknown) => s(v).slice(0, 10);

export class SupabaseRepository implements AdminRepository {
  readonly mode = "supabase" as const;
  private db: SupabaseClient;
  constructor() {
    this.db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  }
  private async rpc<T = Row>(name: string, args: Row = {}): Promise<T> {
    const { data, error } = await this.db.rpc(name, args);
    if (error) throw new Error(`${name}: ${error.message}`);
    return data as T;
  }
  private async from(table: string, build?: (q: ReturnType<SupabaseClient["from"]>) => unknown): Promise<Row[]> {
    const q = this.db.from(table).select("*");
    const { data, error } = await ((build ? build(q as never) : q) as PromiseLike<{ data: Row[] | null; error: { message: string } | null }>);
    if (error) throw new Error(`${table}: ${error.message}`);
    return data ?? [];
  }
  private range(r: DateRange) { return { p_start: r.start + "T00:00:00Z", p_end: r.end + "T00:00:00Z" }; }

  async signIn(email: string, password: string) {
    const { error } = await this.db.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    const { data } = await this.db.auth.mfa.getAuthenticatorAssuranceLevel();
    return { needsTotp: data?.nextLevel === "aal2" && data.currentLevel !== "aal2" };
  }
  async verifyTotp(code: string): Promise<Session> {
    const { data: factors } = await this.db.auth.mfa.listFactors();
    const factor = factors?.totp?.[0];
    if (!factor) throw new Error("No TOTP factor enrolled. Enrol one in Supabase Auth first — admins without a second factor see nothing.");
    const { data: ch, error } = await this.db.auth.mfa.challenge({ factorId: factor.id });
    if (error) throw new Error(error.message);
    const { error: ve } = await this.db.auth.mfa.verify({ factorId: factor.id, challengeId: ch.id, code });
    if (ve) throw new Error(ve.message);
    const role = await this.rpc<string>("current_admin_role");
    if (!role) throw new Error("This account isn't on the admin allowlist (admin_users).");
    const { data } = await this.db.auth.getUser();
    return { email: data.user?.email ?? "", name: data.user?.email ?? "Admin", role: role as Session["role"], demo: false, totpVerified: true };
  }
  demoSession() { return null; }

  // Stats RPCs return jsonb shaped by the schema; map defensively and keep
  // current-state numbers separate from date-filtered ones, as tested.
  async overview(range: DateRange) {
    const [o, active, funnel] = await Promise.all([
      this.rpc<Row>("admin_stats_overview", this.range(range)),
      this.rpc<Row[]>("admin_active_users", { ...this.range(range), p_bucket: "day" }).catch(() => []),
      this.rpc<Row>("admin_activation_funnel", this.range(range)).catch(() => ({}) as Row),
    ]);
    const cur = (o.current ?? {}) as Row;
    const k = (key: string, label: string) => ({ key, label, value: n(o[key]), previous: o[`previous_${key}`] == null ? null : n(o[`previous_${key}`]), format: "int" as const });
    return {
      granularity: "day" as const,
      kpis: [k("signups", "Signups"), k("pets_added", "Pets added"), k("care_actions", "Care actions"),
        k("doses_acknowledged", "Doses acknowledged"), k("new_premium", "New Premium"), k("reminders_delivered", "Reminders delivered")],
      currentState: Object.entries(cur).map(([label, value]) => ({ label: `${label.replaceAll("_", " ")} (current)`, value: s(value) })),
      activeUsers: (active ?? []).map((r) => ({ label: day(r.bucket ?? r.day), value: n(r.active_users ?? r.users), secondary: n(r.actions) })),
      signups: [],
      funnel: ["signed_up", "added_pet", "first_record", "reminder_on", "premium"].map((x) => ({
        label: x.replaceAll("_", " "), value: n(funnel[x]), source: "postgres" as const,
      })),
      alerts: [],
      headline: { registered: n(cur.users ?? cur.total_users), registeredNew: n(o.signups),
        pets: n(cur.pets ?? cur.total_pets), dogs: n(cur.dogs), cats: n(cur.cats),
        premium: n(cur.premium ?? cur.premium_now), premiumNew: n(o.new_premium),
        premiumPct: n(cur.users) ? Math.round(100 * n(cur.premium ?? cur.premium_now) / n(cur.users)) : 0,
        // Live revenue comes from RevenueCat only. Not connected = null = "—".
        revenue: null, revenueNote: "RevenueCat isn't connected, so live revenue isn't estimated" },
      activeBy: { daily: (active ?? []).map((r) => ({ label: day(r.bucket ?? r.day), value: n(r.active_users ?? r.users), secondary: n(r.signups) })), weekly: [], monthly: [] },
      countries: [], waitlist: { total: 0, gb: 0, ie: 0 },
    };
  }
  async analytics(range: DateRange) {
    const [ov, dict] = await Promise.all([this.overview(range), this.from("analytics_event_dictionary").catch(() => [])]);
    return {
      funnel: ov.funnel, careFunnel: [], featureUsage: [], retention: [], countries: [],
      eventDictionary: dict.map((r) => ({ event: s(r.event_name ?? r.event), description: s(r.description), properties: s(r.properties), pii: s(r.pii_notes, "No medical text") })),
      posthogConnected: Boolean(process.env.NEXT_PUBLIC_POSTHOG_KEY), events: [], // PostHog EU stream; empty until connected
    };
  }
  async users(f: { q?: string; country?: string; plan?: string; status?: string }) {
    const rows = await this.from("admin_user_directory");
    return rows.map((r) => ({
      id: s(r.user_id ?? r.id), name: s(r.display_name, "—"), email: s(r.email), country: s(r.country_code),
      pets: n(r.pet_count), plan: (s(r.plan, "free") as never), status: (s(r.account_status, "active") as never),
      signedUp: day(r.created_at), lastActive: day(r.last_active_at), devices: n(r.device_count),
      householdSize: n(r.household_size ?? 1), tags: (r.tags as string[]) ?? [],
    })).filter((u) => (!f.q || `${u.name} ${u.email}`.toLowerCase().includes(f.q.toLowerCase()))
      && (!f.country || u.country === f.country) && (!f.plan || u.plan === f.plan) && (!f.status || u.status === f.status));
  }
  async user(id: string) {
    const [all, pets, devices, tickets] = await Promise.all([
      this.users({}), this.from("admin_pet_metadata"), this.from("admin_devices").catch(() => []), this.from("support_tickets").catch(() => []),
    ]);
    const u = all.find((x) => x.id === id); if (!u) return null;
    return {
      user: u,
      pets: pets.filter((p) => s(p.owner_id ?? p.user_id) === id).map((p) => ({
        id: s(p.pet_id ?? p.id), userId: id, name: s(p.name), species: (s(p.species) as "dog" | "cat"), breed: s(p.breed),
        sex: s(p.sex), born: day(p.date_of_birth), neutered: Boolean(p.neutered), microchipMasked: s(p.microchip_masked, "••••"),
        counts: { vaccines: n(p.vaccine_count), medications: n(p.medication_count), documents: n(p.document_count), photos: n(p.photo_count), visits: n(p.visit_count), logs: n(p.log_count) },
        nextDue: p.next_due ? day(p.next_due) : null, createdAt: day(p.created_at),
      })),
      household: [],
      devices: devices.filter((d) => s(d.user_id) === id).map((d) => ({ platform: s(d.platform), model: s(d.model), appVersion: s(d.app_version), lastSeen: day(d.last_seen_at), push: "ok" as const })),
      consents: [], notes: [],
      tickets: tickets.filter((t) => s(t.user_id) === id).map((t) => this.ticket(t)),
      activity: [], subscription: null, dataRequests: [],
    };
  }
  private ticket(t: Row) {
    return { id: s(t.id), userId: s(t.user_id) || null, user: s(t.user_email, "—"), subject: s(t.subject), body: s(t.body),
      status: s(t.status, "open") as never, priority: s(t.priority, "normal") as never, kind: s(t.kind),
      createdAt: day(t.created_at), appVersion: s(t.app_version), platform: s(t.platform), tags: [], internalNotes: [] };
  }
  async requestBreakGlass(petId: string, reason: string, opts?: { ticket?: string; minutes?: number }): Promise<PetSensitive> {
    const grant = await this.rpc<Row>("admin_request_break_glass", { p_pet_id: petId, p_reason: opts?.ticket ? `${reason} · ticket ${opts.ticket}` : reason, p_hours: Math.min(4, (opts?.minutes ?? 30) / 60) });
    const x = await this.rpc<Row>("admin_get_pet_sensitive", { p_pet_id: petId });
    return {
      petId, grantId: s(grant.id), expiresAt: s(grant.expires_at), microchipFull: s(x.microchip),
      conditions: (x.conditions as string[]) ?? [], allergies: (x.allergies as string[]) ?? [],
      medications: ((x.medications as Row[]) ?? []).map((m) => ({ name: s(m.name), dose: s(m.dose), schedule: s(m.schedule), since: day(m.started_at) })),
      doctor: x.doctor ? { name: s((x.doctor as Row).name), clinic: s((x.doctor as Row).clinic), phone: s((x.doctor as Row).phone) } : null,
      documents: ((x.documents as Row[]) ?? []).map((d) => ({ name: s(d.title), kind: s(d.kind), uploaded: day(d.created_at) })),
      photos: n(x.photo_count), notes: s(x.notes),
    };
  }
  async revokeBreakGlass(grantId: string) { await this.rpc("admin_revoke_break_glass", { p_grant_id: grantId }); }
  async setAccountStatus(userId: string, status: string, reason: string) { await this.rpc("admin_set_account_status", { p_user_id: userId, p_status: status, p_reason: reason }); }
  async accountAction(userId: string, action: string, reason: string) {
    if (action === "comp_premium") { await this.rpc("admin_grant_entitlement", { p_user_id: userId, p_source: "comp", p_reason: reason, p_days: 90 }); return; }
    await this.rpc("admin_log_account_action", { p_user_id: userId, p_action: action, p_reason: reason });
  }
  async addSupportNote(userId: string, body: string) {
    const { error } = await this.db.from("support_notes").insert({ user_id: userId, body });
    if (error) throw new Error(error.message);
  }
  async subscriptions(range: DateRange) {
    const [stats, products, subs, grants, hooks] = await Promise.all([
      this.rpc<Row>("admin_subscription_stats", this.range(range)).catch(() => ({}) as Row),
      this.from("store_products").catch(() => []), this.from("admin_subscribers").catch(() => []),
      this.from("entitlement_grants").catch(() => []), this.from("webhook_events").catch(() => []),
    ]);
    return {
      kpis: [{ key: "new", label: "New Premium", value: n(stats.new_premium), previous: null, format: "int" as const },
        { key: "rev", label: "Revenue", value: 0, previous: null, format: "money" as const, note: "RevenueCat owns revenue" }],
      products: products.map((p) => ({ id: `${s(p.store)}-${s(p.product_id)}`, store: s(p.store) as never, productId: s(p.product_id),
        title: s(p.title), priceDisplay: s(p.price_display, "Synced from store"), period: s(p.period), offered: Boolean(p.is_offered), syncedAt: day(p.synced_at) })),
      subscribers: subs.map((x) => ({ userId: s(x.user_id), name: s(x.display_name), email: s(x.email), country: s(x.country_code),
        plan: s(x.plan), store: s(x.store) as never, status: s(x.status, "active") as never, started: day(x.started_at), renews: x.renews_at ? day(x.renews_at) : null })),
      grants: grants.map((g) => ({ id: s(g.id), user: s(g.user_id), kind: s(g.source, "comp") as never, reason: s(g.reason), expires: day(g.expires_at), grantedBy: s(g.granted_by), active: !g.revoked_at })),
      promos: [],
      webhookEvents: hooks.map((h) => ({ id: s(h.id), type: s(h.event_type), at: s(h.received_at), status: s(h.status, "processed") as never })),
      revenuecatConnected: Boolean(process.env.NEXT_PUBLIC_REVENUECAT_PROJECT_ID),
      rules: { freePets: 2, remindersFree: true, recordsNeverLocked: true },
      offer: { trialDays: 14, freePetLimit: 2, paywallHeadline: "PawCare Premium, for the whole household", paywallSub: "Reminders stay free. Your records are never locked.", showLifetime: true, annualBestValue: true },
      refunds: [], // refund_requests table not in v3.2 yet — honest empty
    };
  }
  async setProductOffered(id: string, offered: boolean) {
    const [store, ...rest] = id.split("-");
    await this.rpc("admin_set_product_offered", { p_store: store, p_product_id: rest.join("-"), p_is_offered: offered });
  }
  async revokeGrant(id: string, reason: string) { await this.rpc("admin_revoke_entitlement", { p_grant_id: id, p_reason: reason }); }
  async replayWebhook(id: string) { await this.rpc("admin_replay_webhook", { p_event_id: id }); }

  async content() {
    const [cfg, flags, ann, help, copy] = await Promise.all([
      this.from("app_config_versions"), this.from("feature_flags"), this.from("announcements"),
      this.from("help_articles").catch(() => []), this.from("content_strings").catch(() => []),
    ]);
    return {
      config: cfg.sort((a, b) => n(b.version) - n(a.version)).map((v) => ({ version: n(v.version), status: s(v.status) as never,
        createdAt: day(v.created_at), createdBy: s(v.created_by_email ?? v.created_by), note: s(v.change_note),
        values: Object.fromEntries(Object.entries((v.config as Row) ?? {}).map(([k, x]) => [k, s(x)])) })),
      helpArticles: help.map((h) => ({ id: s(h.id), title: s(h.title), locale: s(h.locale), status: s(h.status), updated: day(h.updated_at) })),
      copyKeys: copy.map((c) => ({ key: s(c.key), en: s(c.value), de: null })),
      announcements: ann.map((a) => ({ id: s(a.id), title: s(a.title), body: s(a.body), countries: (a.country_codes as string[]) ?? [],
        starts: day(a.starts_at), ends: day(a.ends_at), status: s(a.status, "draft") as never })),
      flags: flags.map((f) => ({ key: s(f.key), description: s(f.description), enabled: Boolean(f.enabled), rollout: n(f.rollout_percent),
        countries: (f.country_codes as string[]) ?? [], updated: day(f.updated_at) })),
      maintenance: { enabled: false, message: "", minVersion: "", forceBelow: "" },
    };
  }
  async saveConfigDraft(values: Record<string, string>, note: string) { await this.rpc("admin_save_config_draft", { p_config: values, p_change_note: note }); }
  async publishConfig(version: number) { await this.rpc("admin_publish_config", { p_version: version }); }
  async rollbackConfig(version: number) { await this.rpc("admin_rollback_config", { p_to_version: version, p_reason: "Admin rollback" }); }
  async setFeatureFlag(key: string, enabled: boolean, rollout: number) {
    const c = await this.content(); const f = c.flags.find((x) => x.key === key);
    await this.rpc("admin_set_feature_flag", { p_key: key, p_description: f?.description ?? key, p_enabled: enabled, p_rollout_percent: rollout, p_country_codes: f?.countries ?? [] });
  }
  async reference(): Promise<ReferenceItem[]> {
    const [rules, vacc, guides] = await Promise.all([
      this.from("country_rules").catch(() => []), this.from("vaccine_catalogue").catch(() => []), this.from("symptom_guides").catch(() => []),
    ]);
    const map = (kind: ReferenceItem["kind"], clinical: boolean) => (r: Row): ReferenceItem => ({
      id: s(r.id), kind, title: s(r.title ?? r.name), country: s(r.country_code), status: s(r.status, "draft") as never,
      source: s(r.source_url ?? r.source), checkedOn: day(r.checked_on ?? r.updated_at), reviewer: (r.reviewer_name as string) ?? null,
      clinical, stale: false, history: [],
    });
    return [...rules.map(map("country_rule", false)), ...vacc.map(map("vaccine", true)), ...guides.map(map("symptom_guide", true))];
  }
  async transitionReference(id: string, to: string, reviewer?: string) {
    const items = await this.reference(); const it = items.find((x) => x.id === id);
    await this.rpc("admin_transition_reference", { p_entity_type: it?.kind ?? "country_rule", p_entity_id: id, p_to_status: to, p_reviewer_name: reviewer ?? null });
  }
  async support(range: DateRange) {
    const [tickets, wait] = await Promise.all([this.from("support_tickets"), this.from("waitlist_signups").catch(() => [])]);
    void range;
    return { tickets: tickets.map((t) => this.ticket(t)),
      waitlist: wait.map((w) => ({ email: s(w.email), country: s(w.country_code), pets: s(w.pet_kind), at: day(w.created_at) })),
      qrAlerts: [], kpis: [{ key: "open", label: "Open now", value: tickets.filter((t) => s(t.status) === "open").length, previous: null, format: "int" as const }] };
  }
  async updateTicket(id: string, patch: { status?: string; priority?: string; note?: string }) {
    if (patch.status || patch.priority) {
      const { error } = await this.db.from("support_tickets").update({ status: patch.status, priority: patch.priority }).eq("id", id);
      if (error) throw new Error(error.message);
    }
    if (patch.note) await this.db.from("support_notes").insert({ ticket_id: id, body: patch.note });
  }
  async logExport(what: string) { await this.rpc("admin_log_export", { p_kind: what, p_rows: 0, p_reason: "Admin export" }); }
  async messaging(range: DateRange) {
    const stats = await this.rpc<Row>("admin_messaging_stats", this.range(range)).catch(() => ({}) as Row);
    return { kpis: [{ key: "sent", label: "Reminders sent", value: n(stats.sent), previous: null, format: "int" as const }],
      deliveries: [], failures: [], templates: [], campaigns: [], quietHours: { start: "22:00", end: "07:00" }, staleTokens: 0 };
  }
  async privacy(range: DateRange) {
    const [req, inc, ret, sub] = await Promise.all([
      this.from("data_requests"), this.from("privacy_incidents").catch(() => []),
      this.from("retention_rules").catch(() => []), this.from("sub_processors").catch(() => []),
    ]); void range;
    return {
      requests: req.map((r) => ({ id: s(r.id), user: s(r.user_email), email: s(r.user_email), type: s(r.request_type) as never,
        received: day(r.received_at), due: day(r.due_at), status: s(r.status) as never, evidence: (r.evidence as string) ?? null })),
      kpis: [], incidents: inc.map((i) => ({ id: s(i.id), title: s(i.title), discovered: day(i.discovered_at), icoDue: s(i.ico_due_at), status: s(i.status), risk: s(i.risk) })),
      retention: ret.map((r) => ({ data: s(r.data_kind), keep: s(r.keep_for), action: s(r.action) })),
      subprocessors: sub.map((x) => ({ name: s(x.name), purpose: s(x.purpose), region: s(x.region), dpa: s(x.dpa_status) })),
      breakGlassCount: 0, breakGlassLog: [],
    };
  }
  async updateDataRequest(id: string, status: string, evidence?: string) {
    const { error } = await this.db.from("data_requests").update({ status, evidence }).eq("id", id);
    if (error) throw new Error(error.message);
  }
  async trust(range: DateRange) {
    const [stats, rules, blocks] = await Promise.all([
      this.rpc<Row>("admin_trust_stats", this.range(range)).catch(() => ({}) as Row),
      this.from("rate_limit_rules").catch(() => []), this.from("public_link_blocks").catch(() => []),
    ]);
    return { kpis: [{ key: "scans", label: "Public-link events", value: n(stats.events), previous: null, format: "int" as const }],
      events: [], rules: rules.map((r) => ({ surface: s(r.surface), limit: `${n(r.max_requests)} requests`, window: s(r.window), enabled: Boolean(r.enabled) })),
      blocks: blocks.map((b) => ({ id: s(b.id), surface: s(b.surface), target: s(b.target_hash), reason: s(b.reason), at: day(b.created_at), active: !b.lifted_at })),
      anomalies: [], abuseReports: [], qrAlerts: [] };
  }
  async setBlock(id: string, active: boolean, reason: string) {
    const { error } = await this.db.from("public_link_blocks").update({ lifted_at: active ? null : new Date().toISOString(), reason }).eq("id", id);
    if (error) throw new Error(error.message);
  }
  async operations(range: DateRange) {
    const [jobs, backups, versions, usage, integrations] = await Promise.all([
      this.from("job_runs").catch(() => []), this.from("backup_records").catch(() => []),
      this.from("admin_app_versions").catch(() => []), this.from("usage_snapshots").catch(() => []), this.from("integrations").catch(() => []),
    ]); void range;
    return { kpis: [], jobs: jobs.slice(0, 20).map((j) => ({ name: s(j.job_name), lastRun: s(j.started_at), status: s(j.status, "ok") as never, durationMs: n(j.duration_ms), rows: n(j.rows_affected) })),
      webhooks: [], backups: backups.map((b) => ({ at: s(b.taken_at), kind: s(b.kind), status: s(b.status), restoreTested: b.restore_tested_at ? day(b.restore_tested_at) : null })),
      versions: versions.map((v) => ({ version: s(v.app_version), platform: s(v.platform), users: n(v.users), share: n(v.share), released: day(v.released_at) })),
      usage: usage.map((u) => ({ label: s(u.metric), used: s(u.used), limit: s(u.limit_value), pct: n(u.pct) })),
      integrations: integrations.map((i) => ({ name: s(i.name), purpose: s(i.purpose), status: s(i.status, "not_connected") as never, detail: s(i.detail) })), crashes: { connected: Boolean(process.env.NEXT_PUBLIC_SENTRY_DSN), note: "Sentry EU isn't connected yet.", issues: [] }, restoreTestScheduled: null };
  }
  async audit(range: DateRange) {
    const rows = await this.from("audit_log");
    return rows.filter((a) => day(a.created_at) >= range.start && day(a.created_at) < range.end)
      .sort((a, b) => s(b.created_at).localeCompare(s(a.created_at)))
      .map((a) => ({ id: s(a.id), at: s(a.created_at), actor: s(a.actor_email), action: s(a.action), targetType: s(a.target_type),
        target: s(a.target_id), reason: (a.reason as string) ?? null }));
  }
  async settings() {
    const [admins, c] = await Promise.all([this.from("admin_users"), this.content()]);
    return { admins: admins.map((a) => ({ id: s(a.user_id), email: s(a.email), name: s(a.display_name), role: s(a.role) as never,
        active: Boolean(a.is_active), mfa: Boolean(a.mfa_enrolled_at), lastActive: a.last_active_at ? day(a.last_active_at) : null })),
      permissions: [], flags: c.flags, announcements: c.announcements,
      maintenance: { enabled: false, message: "", minVersion: "" },
      integrations: (await this.operations({ start: "2025-01-01", end: "2999-01-01" })).integrations };
  }
  async upsertAdmin(email: string, role: string, active: boolean) {
    throw new Error(`Invite ${email} (${role}, ${active ? "active" : "inactive"}) through Supabase Auth first — admin_upsert_admin needs the real Auth user id, and this panel won't invent one.`);
  }
  async usersStats() {
    const u = await this.users({});
    return { households: u.filter((x) => x.householdSize > 1).length,
      sharedPets: u.filter((x) => x.householdSize > 1).reduce((n, x) => n + x.pets, 0),
      iosDevices: 0, androidDevices: 0, stalePushTokens: 0 }; // device split needs admin_devices view live
  }
  async grantPremium(userId: string, duration: string, reason: string) {
    const days = duration === "1 month" ? 30 : duration === "3 months" ? 90 : duration === "12 months" ? 365 : 36500;
    await this.rpc("admin_grant_entitlement", { p_user_id: userId, p_source: "comp", p_reason: reason, p_days: days });
  }
  async extendTrial(userId: string, days: number, reason: string) {
    await this.rpc("admin_grant_entitlement", { p_user_id: userId, p_source: "trial_extension", p_reason: reason, p_days: days });
  }
  async saveOfferConfig(cfg: OfferConfig) { await this.rpc("admin_save_offer_config", { p_config: cfg }); }
  async createPromo(code: string, description: string, expires: string) {
    const { error } = await this.db.from("promo_codes").insert({ code: code.toUpperCase(), description, expires_at: expires, is_active: true });
    if (error) throw new Error(error.message);
  }
  async setPromoActive(code: string, active: boolean) {
    const { error } = await this.db.from("promo_codes").update({ is_active: active }).eq("code", code);
    if (error) throw new Error(error.message);
  }
  async updateRefund(_id: string, _status: "approved"|"declined"): Promise<void> {
    throw new Error("Refund requests have no table in schema v3.2 yet — refunds happen in App Store Connect / Play Console until RevenueCat lands. Records are never deleted either way.");
  }
  async checkPriceSync() {
    return process.env.NEXT_PUBLIC_REVENUECAT_PROJECT_ID
      ? "RevenueCat is configured; store_products holds the last synced prices shown here."
      : "RevenueCat isn't connected, so there's no live sync to compare against. Prices shown are planned, not store-confirmed.";
  }
  async saveAnnouncement(a: Omit<Announcement, "id"> & { id?: string }) {
    const row = { title: a.title, body: a.body, country_codes: a.countries, starts_at: a.starts, ends_at: a.ends, status: a.status };
    const { error } = a.id ? await this.db.from("announcements").update(row).eq("id", a.id) : await this.db.from("announcements").insert(row);
    if (error) throw new Error(error.message);
  }
  async setMaintenance(m: { enabled: boolean; message: string; minVersion: string; forceBelow: string }) {
    await this.rpc("admin_set_maintenance", { p_enabled: m.enabled, p_message: m.message, p_min_version: m.minVersion, p_force_below: m.forceBelow });
  }
  async markReferenceChecked(id: string) { await this.rpc("admin_mark_reference_checked", { p_entity_id: id }); }
  async cleanPushTokens(): Promise<number> { return n(await this.rpc("admin_clean_push_tokens").catch(() => 0)); }
  async createCampaign(name: string, audience: string) {
    const { error } = await this.db.from("campaigns").insert({ name, audience, status: "draft" });
    if (error) throw new Error(error.message);
  }
  async saveRateLimits(rules: Trust["rules"]) { await this.rpc("admin_save_rate_limits", { p_rules: rules }); }
  async resolveAbuse(id: string) {
    const { error } = await this.db.from("abuse_reports").update({ status: "resolved" }).eq("id", id);
    if (error) throw new Error(error.message);
  }
  async scheduleRestoreTest(date: string) { await this.rpc("admin_schedule_restore_test", { p_date: date }); }
}
