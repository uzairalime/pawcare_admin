// Deterministic demo implementation. Everything is dated and derived, so
// changing the global date range genuinely recomputes KPIs, funnels and
// charts — the same behaviour the admin_stats_* RPCs were tested for.
// Demo state lives in memory; mutations (break-glass, publish, suspend...)
// really change it and really append to the audit log, but nothing persists
// across a reload and no real person or pet appears anywhere in here.
import type { AdminRepository } from "../repository";
import { addDays, granularity, previousRange, rangeDays, today } from "../range";
import { MODERATION_FLAT_DEFAULTS, checkUserFacingFacts, moderationFromFlat } from "../moderation";
import type {
  AdminUserRow, Analytics, AuditEntry, Content, DateRange, FunnelStep, Kpi,
  Messaging, Operations, Overview, PetMetadata, PetSensitive, Privacy,
  ReferenceItem, SeriesPoint, Session, SettingsData, Subscriptions, Support,
  SupportTicket, Trust, UserDetail, QrAlert, OfferConfig, Announcement,
  AccountStatusResult, Appeal, DecideAppealInput, DeletionImpact, DeletionRequest,
  ModerationConfig, RefundRequestStatus, RefundsData, SafetyCase, SafetyOutcome,
  SafetyQueue, SafetySeverity, SessionRevokeOutcome, SafetyStatus, ScheduleDeletionInput, SetAccountStatusInput,
} from "../types";

// ---------- deterministic helpers ----------
function rng(seed: number) { let a = seed; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const daySeed = (d: string) => [...d].reduce((s, c) => s * 31 + c.charCodeAt(0), 7);
const inRange = (d: string, r: DateRange) => d >= r.start && d < r.end;
const DATA_START = addDays(today(), -400);

const FIRST = ["Anna","James","Saoirse","Oliver","Priya","Liam","Emma","Noah","Aoife","Lucas","Mia","Ethan","Niamh","Sophia","Conor","Isla","Jack","Freya","Oisin","Amelia","Harry","Ciara","George","Ella","Sean","Grace","Thomas","Ruby","Padraig","Evie","Charlie","Orla","Alfie","Poppy","Cian","Lily","Archie","Roisin","Henry","Florence","Darragh","Daisy","Leo","Siobhan","Arthur","Willow","Eoin","Harper","Rory","Evelyn","Tadhg","Abigail","Finn","Molly","Callum","Erin","Adam","Katie","Ryan","Lucy","Luke","Chloe","Ben","Hannah"];
const LAST = ["Murphy","Smith","O'Brien","Jones","Kelly","Taylor","Byrne","Brown","Walsh","Williams","O'Connor","Wilson","Doyle","Evans","McCarthy","Thomas","Gallagher","Roberts","O'Neill","Walker","Kennedy","Wright","Lynch","Thompson","Murray","White","Quinn","Hughes","Moore","Edwards"];
const DOGS = [["Milo","Beagle"],["Bella","Cockapoo"],["Archie","Labrador"],["Ruby","Border Collie"],["Teddy","Cavapoo"],["Lola","French Bulldog"],["Buddy","Golden Retriever"],["Daisy","Cocker Spaniel"],["Rocky","Staffordshire Bull Terrier"],["Poppy","Dachshund"],["Alfie","Shih Tzu"],["Rosie","Springer Spaniel"]];
const CATS = [["Luna","Domestic Shorthair"],["Oliver","British Shorthair"],["Milo","Maine Coon"],["Bella","Ragdoll"],["Leo","Bengal"],["Lily","Siamese"],["Charlie","Domestic Longhair"],["Nala","Russian Blue"],["Simba","Tabby"],["Coco","Persian"]];

interface DemoUser extends AdminUserRow { petsList: PetMetadata[]; premiumAt: string | null; firstRecordAt: string | null; reminderAt: string | null }

function buildUsers(): DemoUser[] {
  const r = rng(20261219); const users: DemoUser[] = [];
  for (let i = 0; i < 64; i++) {
    const name = i === 0 ? "Anna Murphy" : `${FIRST[i % FIRST.length]} ${LAST[Math.floor(r() * LAST.length)]}`;
    // Signups lean recent, with an older cohort so Yearly/All-time differ from 30 days.
    const age = i < 10 ? 260 + Math.floor(r() * 130) : Math.floor(Math.pow(r(), 1.6) * 260);
    const signedUp = addDays(today(), -age);
    const country = r() < 0.34 ? "IE" : "GB";
    const petCount = i === 0 ? 2 : r() < 0.55 ? 1 : r() < 0.8 ? 2 : 3;
    const petsList: PetMetadata[] = [];
    for (let p = 0; p < petCount; p++) {
      const cat = i === 0 ? p === 1 : r() < 0.42;
      const [pname, breed] = i === 0 ? (p === 0 ? DOGS[0] : CATS[0]) : (cat ? CATS : DOGS)[Math.floor(r() * (cat ? CATS : DOGS).length)];
      petsList.push({
        id: `pet-${i}-${p}`, userId: `user-${i}`, name: pname, species: cat ? "cat" : "dog", breed,
        sex: r() < 0.5 ? "Female" : "Male", born: addDays(today(), -(180 + Math.floor(r() * 3000))),
        neutered: r() < 0.7, microchipMasked: `•••••••••${1000 + Math.floor(r() * 9000)}`,
        counts: { vaccines: 2 + Math.floor(r() * 6), medications: Math.floor(r() * 3), documents: Math.floor(r() * 8), photos: Math.floor(r() * 40), visits: Math.floor(r() * 7), logs: Math.floor(r() * 300) },
        nextDue: r() < 0.8 ? addDays(today(), Math.floor(r() * 90) - 10) : null,
        createdAt: addDays(signedUp, Math.floor(r() * 3)),
        colour: ["Tri-colour","Golden","Black & tan","Cream","Ginger tabby","Grey","Chocolate","White & ginger"][Math.floor(r()*8)],
        weightKg: Math.round((cat ? 3.4 + r()*2.6 : 6 + r()*22) * 10) / 10,
        gotcha: addDays(signedUp, -Math.floor(r() * 400)),
        recentLogs: [
          { at: addDays(today(), -Math.floor(r()*2)), kind: cat ? "Litter & appetite" : "Walk", detail: cat ? "Eating well, normal litter" : "42 min, sniffy park loop" },
          { at: addDays(today(), -(1+Math.floor(r()*3))), kind: "Dose given", detail: "Marked given by the household, on time" },
          { at: addDays(today(), -(3+Math.floor(r()*6))), kind: "Photo added", detail: "Memory photo saved to the gallery" },
          { at: addDays(today(), -(6+Math.floor(r()*10))), kind: "Weight", detail: "Weigh-in logged at home" },
        ],
        travel: r() < 0.35 ? "GB → FR trip planned; AHC window tracked from real vaccine dates" : "No trip planned",
        qrStatus: (i === 0 && p === 0) || r() < 0.6 ? "QR tag active — finder page shows a relay form only" : "No QR tag yet",
        sitter: r() < 0.25 ? "Sitter handover link used recently, now expired" : "No sitter handover yet",
      });
    }
    const premium = r() < 0.3;
    users.push({
      id: `user-${i}`, name, email: `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.${country === "IE" ? "ie" : "co.uk"}`,
      country, pets: petCount, plan: i === 0 ? "premium" : premium ? (r() < 0.15 ? "lifetime" : r() < 0.25 ? "trial" : "premium") : "free",
      status: i === 57 ? "suspended" : i === 53 ? "secured" : i === 54 ? "restricted" : i === 59 ? "terminated" : "active",
      statusReasonCode: i === 57 ? "finder_scam" : i === 53 ? "suspected_compromise" : i === 54 ? "link_abuse" : i === 59 ? "payment_fraud" : null,
      statusNote: i === 57 ? "Sample: finder messages reported by two owners; review with the appeal."
        : i === 53 ? "Sample: 18 code attempts in an hour, secured by a person."
        : i === 54 ? "Sample: QR page changed eleven times in a week; links paused, care untouched."
        : i === 59 ? "Sample: chargeback after two refunds; export window running." : null,
      statusChangedAt: [53, 54, 57, 59].includes(i) ? addDays(today(), -9) + "T10:24:00Z" : null,
      statusUntil: i === 57 ? addDays(today(), 18) + "T10:24:00Z" : null,
      restrictionScope: i === 54 ? "links" : null,
      signedUp,
      lastActive: addDays(today(), -Math.floor(r() * 12)), devices: r() < 0.25 ? 2 : 1,
      householdSize: i === 0 ? 3 : [57, 59, 12].includes(i) ? 2 : r() < 0.4 ? 2 + Math.floor(r() * 2) : 1,
      tags: [...(i === 0 ? ["pilot"] : []), ...(r() < 0.2 ? ["first-year"] : []), ...(r() < 0.15 ? ["medication"] : [])],
      petsList,
      premiumAt: premium || i === 0 ? addDays(signedUp, 3 + Math.floor(r() * 40)) : null,
      firstRecordAt: r() < 0.92 ? addDays(signedUp, Math.floor(r() * 2)) : null,
      reminderAt: r() < 0.78 ? addDays(signedUp, 1 + Math.floor(r() * 5)) : null,
    });
  }
  return users.sort((a, b) => b.signedUp.localeCompare(a.signedUp));
}

/** Care actions on a given day: grows with the user base, weekly rhythm, seeded noise. */
function careOn(day: string, users: DemoUser[]): { actions: number; active: number; doses: number; reminders: number; failed: number } {
  if (day < DATA_START || day > today()) return { actions: 0, active: 0, doses: 0, reminders: 0, failed: 0 };
  const base = users.filter((u) => u.signedUp <= day).length;
  const r = rng(daySeed(day)); const dow = new Date(day + "T00:00:00Z").getUTCDay();
  const weekend = dow === 0 || dow === 6 ? 1.18 : 1;
  const active = Math.min(base, Math.round(base * (0.42 + r() * 0.2) * weekend));
  const actions = Math.round(active * (2.4 + r() * 1.6));
  const reminders = Math.round(base * (1.1 + r() * 0.5));
  return { actions, active, doses: Math.round(actions * 0.34), reminders, failed: Math.round(reminders * (0.01 + r() * 0.03)) };
}
function bucket(range: DateRange, value: (day: string) => number, secondary?: (day: string) => number, force?: "day"|"week"|"month"): SeriesPoint[] {
  const g = force ?? granularity(range); const out: SeriesPoint[] = [];
  if (g === "hour") {
    const total = value(range.start); const r = rng(daySeed(range.start) + 5);
    const weights = Array.from({ length: 24 }, (_, h) => (h < 6 ? 0.2 : h < 10 ? 2.2 : h < 17 ? 1 : h < 22 ? 1.8 : 0.5) * (0.7 + r() * 0.6));
    const sum = weights.reduce((a, b) => a + b, 0);
    return weights.map((w, h) => ({ label: `${String(h).padStart(2, "0")}:00`, value: Math.round(total * w / sum) }));
  }
  const key = (d: string) => g === "day" ? d : g === "week" ? addDays(d, -((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7)) : d.slice(0, 7);
  const map = new Map<string, SeriesPoint>();
  for (let d = range.start; d < range.end; d = addDays(d, 1)) {
    const k = key(d); const p = map.get(k) ?? { label: k, value: 0, secondary: 0 };
    p.value += value(d); if (secondary) p.secondary = (p.secondary ?? 0) + secondary(d);
    map.set(k, p);
  }
  out.push(...map.values()); return out;
}
const sumRange = (r: DateRange, f: (d: string) => number) => { let s = 0; for (let d = r.start; d < r.end; d = addDays(d, 1)) s += f(d); return s; };
const kpi = (key: string, label: string, range: DateRange, f: (r: DateRange) => number, format: Kpi["format"] = "int", note?: string): Kpi => {
  const prev = previousRange(range);
  return { key, label, value: f(range), previous: prev.end > DATA_START ? f(prev) : null, format, note };
};

export class DemoRepository implements AdminRepository {
  readonly mode = "demo" as const;
  private usersData = buildUsers();
  private auditLog: AuditEntry[] = [];
  private grants = new Map<string, { petId: string; expiresAt: string }>();
  private counter = 100;
  private contentState: Content | null = null;
  private referenceState: ReferenceItem[] | null = null;
  private ticketsState: SupportTicket[] | null = null;
  private subsState: { offered: Record<string, boolean>; revoked: Set<string>; replayed: Set<string> } = { offered: {}, revoked: new Set(), replayed: new Set() };
  private privacyState: Record<string, { status: string; evidence?: string }> = {};
  private blocksState: Record<string, boolean> = {};
  private notesState: Record<string, { id: string; author: string; body: string; at: string }[]> = {};
  private adminsState: SettingsData["admins"] | null = null;
  private offerState: OfferConfig = { trialDays: 14, freePetLimit: 2, paywallHeadline: "PawCare Premium, for the whole household", paywallSub: "Reminders stay free. Your records are never locked — Premium sells convenience, not care.", showLifetime: true, annualBestValue: true };
  private promosState: Subscriptions["promos"] | null = null;
  private refundsDataState: Omit<RefundsData, "summary"> | null = null;
  private safetyState: SafetyCase[] | null = null;
  private appealsState: Appeal[] | null = null;
  private deletionsState: DeletionRequest[] | null = null;
  private campaignsState: Messaging["campaigns"] | null = null;
  private staleTokens = 9;
  private maintenanceState = { enabled: false, message: "", minVersion: "0.9.0", forceBelow: "0.8.0" };
  private rulesState: Trust["rules"] | null = null;
  private restoreScheduled: string | null = null;
  private qrAlerts(): QrAlert[] { return [
    { id: "qr1", pet: "Bruno", breed: "Staffordshire Bull Terrier", species: "dog", owner: "Jack Hughes", status: "lost", area: "Leeds, Roundhay area (rough area only)", at: addDays(today(), -1), scans: 3, note: "Slipped his lead near the park. Three finder scans relayed; the owner replied through the relay — no phone number was ever shown." },
    { id: "qr2", pet: "Poppy", breed: "Dachshund", species: "dog", owner: "Emma Taylor", status: "scanned", area: "Bristol, Clifton area", at: addDays(today(), -3), scans: 1, note: "Tag scanned once; owner confirmed Poppy was with a neighbour. Alert never needed to go live." },
    { id: "qr3", pet: "Duke", breed: "Golden Retriever", species: "dog", owner: "Conor Quinn", status: "found", area: "Dublin, Rathmines area", at: addDays(today(), -9), scans: 5, note: "Found the same evening after a finder relay message. Tag stayed active; the lost alert was closed by the owner." },
  ]; }

  constructor() {
    const seed: [number, string, string, string, string | null][] = [
      [2, "config.publish", "app_config", "v4", "Support hours updated"], [5, "reference.approve", "symptom_guide", "Vomiting — dog", null],
      [9, "entitlement.grant", "user", "Anna Murphy", "Pilot thank-you comp"], [14, "flag.update", "feature_flag", "travel_countdown", "Rollout 50% → 100%"],
      [21, "break_glass.grant", "pet", "Milo (Beagle)", "Owner reported missing vaccine record"], [33, "export", "waitlist", "waitlist.csv", "Launch email prep"],
    ];
    this.auditLog = seed.map(([ago, action, tt, target, reason], i) => ({
      id: `audit-seed-${i}`, at: addDays(today(), -ago) + "T10:24:00Z", actor: "uzair@pawcare.example",
      action, targetType: tt, target, reason,
    }));
  }
  private log(action: string, targetType: string, target: string, reason: string | null, before?: string, after?: string) {
    this.auditLog.unshift({ id: `audit-${++this.counter}`, at: new Date().toISOString(), actor: "uzair@pawcare.example (demo)", action, targetType, target, reason, before, after });
  }

  async signIn() { return { needsTotp: true, needsEnrolment: false }; }
  async requestEmailCode() { /* demo: no email leaves the building */ }
  async verifyEmailCode() { return { needsTotp: true, needsEnrolment: false }; }
  async enrolTotp(): Promise<{ factorId: string; qrCode: string; secret: string }> { throw new Error("Demo mode has no authenticator to enrol."); }
  async confirmTotpEnrolment(): Promise<Session> { return this.demoSession()!; }
  async verifyTotp(): Promise<Session> { return this.demoSession()!; }
  demoSession(): Session { return { email: "uzair@pawcare.example", name: "Uzair (demo)", role: "owner", demo: true, totpVerified: true }; }

  private funnel(r: DateRange): FunnelStep[] {
    const cohort = this.usersData.filter((u) => inRange(u.signedUp, r));
    return [
      { label: "Signed up", value: cohort.length, source: "postgres" },
      { label: "Added a pet", value: cohort.filter((u) => u.petsList.length).length, source: "postgres" },
      { label: "First medical record", value: cohort.filter((u) => u.firstRecordAt).length, source: "postgres" },
      { label: "Reminder switched on", value: cohort.filter((u) => u.reminderAt).length, source: "postgres" },
      { label: "Saw the paywall", value: 0, source: "posthog" },
      { label: "Premium", value: cohort.filter((u) => u.premiumAt).length, source: "postgres" },
    ];
  }

  async overview(range: DateRange): Promise<Overview> {
    const U = this.usersData;
    return {
      granularity: granularity(range),
      kpis: [
        kpi("signups", "Signups", range, (r) => U.filter((u) => inRange(u.signedUp, r)).length),
        kpi("pets", "Pets added", range, (r) => U.flatMap((u) => u.petsList).filter((p) => inRange(p.createdAt, r)).length),
        kpi("care", "Care actions", range, (r) => sumRange(r, (d) => careOn(d, U).actions), "int", "Doses, logs, walks, completions"),
        kpi("doses", "Doses acknowledged", range, (r) => sumRange(r, (d) => careOn(d, U).doses)),
        kpi("premium", "New Premium", range, (r) => U.filter((u) => u.premiumAt && inRange(u.premiumAt, r)).length),
        kpi("reminders", "Reminders delivered", range, (r) => sumRange(r, (d) => { const c = careOn(d, U); return c.reminders - c.failed; })),
      ],
      currentState: [
        { label: "Total users (current)", value: String(U.length) },
        { label: "Pets (current)", value: String(U.reduce((s, u) => s + u.pets, 0)) },
        { label: "Premium now", value: String(U.filter((u) => u.plan !== "free").length) },
        { label: "Open tickets", value: String((await this.support(range)).tickets.filter((t) => t.status === "open" || t.status === "pending").length) },
        { label: "Data requests due ≤7d", value: "1" },
        { label: "Countries", value: "GB · IE" },
      ],
      activeUsers: bucket(range, (d) => careOn(d, U).active, (d) => careOn(d, U).actions),
      signups: bucket(range, (d) => U.filter((u) => u.signedUp === d).length),
      funnel: this.funnel(range),
      alerts: [
        { id: "a1", severity: "high", title: "Data request due in 4 days", detail: "Erasure request — the one-month legal clock doesn't pause.", href: "/privacy" },
        { id: "a2", severity: "medium", title: "Irish vaccine rows still missing", detail: "IE catalogue has booklet names pending; mobile only reads published rows.", href: "/reference" },
        { id: "a3", severity: "medium", title: "RevenueCat, PostHog EU, Sentry EU not connected", detail: "Revenue, behaviour analytics and crashes stay blank until keys exist — no invented numbers.", href: "/operations" },
        { id: "a4", severity: "low", title: "Restore test due", detail: "Last recorded restore test is older than 30 days.", href: "/operations" },
      ],
      headline: (() => {
        const pets = U.flatMap((u) => u.petsList);
        const premium = U.filter((u) => u.plan !== "free").length;
        // Demo-only sample revenue, dated and recomputed with the range. Live
        // mode returns null until RevenueCat is connected — never an estimate.
        const revenue = Math.round(sumRange(range, (d) => U.filter((u) => u.premiumAt && u.premiumAt <= d && u.plan !== "lifetime" && u.plan !== "comp").length * 4.99 / 30.4
          + U.filter((u) => u.premiumAt === d && u.plan === "lifetime").length * 79.99) * 100) / 100;
        return { registered: U.length, registeredNew: U.filter((u) => inRange(u.signedUp, range)).length,
          pets: pets.length, dogs: pets.filter((x) => x.species === "dog").length, cats: pets.filter((x) => x.species === "cat").length,
          premium, premiumNew: U.filter((u) => u.premiumAt && inRange(u.premiumAt, range)).length,
          premiumPct: U.length ? Math.round(100 * premium / U.length) : 0, revenue,
          revenueNote: "Sample demo revenue — RevenueCat isn't connected, so live mode shows —" };
      })(),
      activeBy: {
        daily: bucket(range, (d) => careOn(d, U).active, (d) => U.filter((u) => u.signedUp === d).length, "day"),
        weekly: bucket(range, (d) => careOn(d, U).active, (d) => U.filter((u) => u.signedUp === d).length, "week"),
        monthly: bucket(range, (d) => careOn(d, U).active, (d) => U.filter((u) => u.signedUp === d).length, "month"),
      },
      countries: [
        { label: "United Kingdom", value: U.filter((u) => u.country === "GB").length },
        { label: "Ireland", value: U.filter((u) => u.country === "IE").length },
        { label: "Elsewhere", value: U.filter((u) => u.country !== "GB" && u.country !== "IE").length },
      ],
      waitlist: { total: 14, gb: 10, ie: 4 },
    };
  }

  async analytics(range: DateRange): Promise<Analytics> {
    const U = this.usersData; const days = rangeDays(range);
    const usage = (label: string, f: number) => ({ label, value: Math.round(sumRange(range, (d) => careOn(d, U).actions) * f) });
    return {
      funnel: this.funnel(range),
      careFunnel: [
        { label: "Reminders sent", value: sumRange(range, (d) => careOn(d, U).reminders), source: "postgres" },
        { label: "Delivered", value: sumRange(range, (d) => { const c = careOn(d, U); return c.reminders - c.failed; }), source: "postgres" },
        { label: "Care actions logged", value: sumRange(range, (d) => careOn(d, U).actions), source: "postgres" },
        { label: "Doses acknowledged", value: sumRange(range, (d) => careOn(d, U).doses), source: "postgres" },
      ],
      featureUsage: [usage("Daily logs", .31), usage("Doses acknowledged", .34), usage("Walks", .12), usage("Plan tasks", .09), usage("Documents added", .04), usage("Photos & memories", .07), usage("Travel tasks", .03), usage("Vet summary PDF", .015), usage("QR tag views", .012), usage("Sitter handovers", .008), usage("Household invites", .01), usage("Symptom guides opened", .02)],
      retention: Array.from({ length: 6 }, (_, i) => {
        const start = addDays(today(), -7 * (i + 1) - 6);
        const cohort = U.filter((u) => u.signedUp >= start && u.signedUp < addDays(start, 7));
        const r = rng(900 + i);
        return { cohort: `Week of ${start}`, size: Math.max(cohort.length, 2 + Math.floor(r() * 6)), weeks: Array.from({ length: 6 }, (_, w) => w > i ? null : Math.round(100 * Math.pow(0.82, w) * (0.9 + r() * 0.15))) };
      }).reverse(),
      countries: [
        { label: "United Kingdom", value: U.filter((u) => u.country === "GB" && inRange(u.signedUp, range)).length },
        { label: "Ireland", value: U.filter((u) => u.country === "IE" && inRange(u.signedUp, range)).length },
      ],
      eventDictionary: [
        ["dose_acknowledged", "A dose was marked given", "species, on_time", "Never pet or medication names"],
        ["pet_added", "A pet profile was created", "species, country", "No name, no breed free text"],
        ["reminder_opened", "A reminder notification was opened", "category", "Category only"],
        ["paywall_viewed", "Premium paywall shown", "surface", "PostHog EU, consent-gated"],
        ["document_uploaded", "A document photo was stored", "kind", "No file name or content"],
        ["travel_plan_created", "Travel countdown started", "destination_country", "No dates"],
      ].map(([event, description, properties, pii]) => ({ event, description, properties, pii })),
      posthogConnected: false,
      events: (() => {
        // Consent-aware demo stream, dated inside the range. Categories and
        // counts only — no medication names, conditions or free text, ever.
        const kinds: [string, string, string][] = [
          ["dose_acknowledged", "Care", "Dose marked given · on time"], ["pet_added", "Activation", "Pet profile created"],
          ["reminder_opened", "Care", "Vaccine reminder opened"], ["document_uploaded", "Records", "Document stored · kind: vaccine"],
          ["travel_plan_created", "Travel", "Travel countdown started"], ["photo_added", "Records", "Memory photo saved"],
          ["paywall_viewed", "Premium", "Paywall shown · surface: pet limit"], ["household_invited", "Household", "Family member invited"],
          ["qr_tag_scanned", "Trust", "Tag scanned via gateway"], ["vet_summary_exported", "Records", "A4 vet summary generated"],
        ];
        const out: Analytics["events"] = [];
        for (let d = range.start; d < range.end; d = addDays(d, 1)) {
          if (d < DATA_START || d > today()) continue;
          const r = rng(daySeed(d) + 77); const nE = 2 + Math.floor(r() * 4);
          for (let i = 0; i < nE; i++) {
            const [event, type, detail] = kinds[Math.floor(r() * kinds.length)];
            const u = U[Math.floor(r() * U.length)];
            out.push({ id: `${d}-${i}`, at: `${d}T${String(7 + Math.floor(r() * 14)).padStart(2, "0")}:${String(Math.floor(r() * 60)).padStart(2, "0")}:00Z`,
              event, type, user: u.name, detail, platform: r() < 0.62 ? "iOS" : "Android", consent: true });
          }
        }
        return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 160);
      })(),
    };
    void days;
  }

  async users(f: { q?: string; country?: string; plan?: string; status?: string }): Promise<AdminUserRow[]> {
    return this.usersData
      .filter((u) => (!f.q || `${u.name} ${u.email}`.toLowerCase().includes(f.q.toLowerCase()))
        && (!f.country || u.country === f.country) && (!f.plan || u.plan === f.plan) && (!f.status || u.status === f.status))
      .map(({ petsList: _p, premiumAt: _a, firstRecordAt: _b, reminderAt: _c, ...row }) => row);
  }

  async user(id: string): Promise<UserDetail | null> {
    const u = this.usersData.find((x) => x.id === id); if (!u) return null;
    const r = rng(daySeed(id));
    const { petsList, premiumAt: _a, firstRecordAt: _b, reminderAt: _c, ...row } = u;
    return {
      user: row, pets: petsList,
      household: u.householdSize > 1 ? Array.from({ length: u.householdSize - 1 }, (_, i) => ({
        name: `${FIRST[Math.floor(r() * 40)]} ${u.name.split(" ").slice(-1)[0]}`, email: `household${i + 1}.${u.email}`,
        role: i === 0 ? "Co-owner" : "Family", pets: petsList.map((p) => p.name),
      })) : [],
      devices: Array.from({ length: u.devices }, (_, i) => ({
        platform: i ? "Android" : "iOS", model: i ? "Pixel 9" : "iPhone 17", appVersion: "0.9.2",
        lastSeen: u.lastActive, push: (r() < 0.12 ? "token_error" : "ok") as "ok" | "token_error",
      })),
      consents: [
        { kind: "Terms & privacy", granted: true, at: u.signedUp, policyVersion: "2026-12-01" },
        { kind: "Analytics (PostHog EU)", granted: r() < 0.6, at: u.signedUp, policyVersion: "2026-12-01" },
        { kind: "Marketing email", granted: r() < 0.3, at: u.signedUp, policyVersion: "2026-12-01" },
      ],
      notes: this.notesState[id] ?? (id === "user-0" ? [{ id: "n1", author: "Uzair", body: "Pilot household — Milo on daily medication, Luna first-year plan.", at: addDays(today(), -20) }] : []),
      tickets: (await this.support({ start: DATA_START, end: addDays(today(), 1) })).tickets.filter((t) => t.userId === id),
      activity: bucket({ start: addDays(today(), -29), end: addDays(today(), 1) }, (d) => Math.round(rng(daySeed(d + id))() * 6)),
      subscription: u.plan === "free" ? null : { plan: u.plan === "lifetime" ? "Lifetime" : u.plan === "comp" ? "Comp Premium" : "Premium yearly",
        store: u.plan === "comp" ? "PawCare grant" : r() < 0.62 ? "Apple" : "Google", status: u.plan === "trial" ? "trial" : "active",
        started: u.premiumAt, renews: u.plan === "lifetime" ? null : addDays(today(), 40 + Math.floor(r() * 280)) },
      dataRequests: (await this.privacy({ start: DATA_START, end: addDays(today(), 1) })).requests.filter((x) => x.user === u.name),
    };
  }

  async requestBreakGlass(petId: string, reason: string, opts?: { ticket?: string; minutes?: number }): Promise<PetSensitive> {
    if (reason.trim().length < 8) throw new Error("A real reason is required — the database refuses empty break-glass grants.");
    const pet = this.usersData.flatMap((u) => u.petsList).find((p) => p.id === petId);
    if (!pet) throw new Error("Pet not found");
    const grantId = `bg-${++this.counter}`; const mins = Math.min(240, Math.max(5, opts?.minutes ?? 30)); const expiresAt = new Date(Date.now() + mins * 60e3).toISOString();
    this.grants.set(grantId, { petId, expiresAt });
    this.log("break_glass.grant", "pet", `${pet.name} (${pet.breed})`, `${reason}${opts?.ticket ? ` · ticket ${opts.ticket}` : ""} · ${mins} minutes · owner notified`);
    this.log("break_glass.read", "pet", `${pet.name} (${pet.breed})`, reason);
    const r = rng(daySeed(petId));
    return {
      petId, grantId, expiresAt, microchipFull: `98514100${pet.microchipMasked.slice(-4)}${Math.floor(r() * 90 + 10)}`,
      conditions: pet.id === "pet-0-0" ? ["Atopic dermatitis"] : r() < 0.4 ? ["Sensitive stomach"] : [],
      allergies: r() < 0.3 ? ["Chicken"] : [],
      medications: pet.counts.medications ? Array.from({ length: pet.counts.medications }, (_, i) => ({
        name: ["Apoquel 5.4mg", "Milbemax", "Thyforon 200mcg"][i % 3], dose: i ? "1 tablet" : "1 tablet",
        schedule: i === 1 ? "Every 3 months" : "Daily, morning", since: addDays(today(), -60 - i * 40),
      })) : [],
      doctor: { name: "Dr Ana Patel", clinic: "Riverside Veterinary Practice", phone: "+44 20 7946 0100", education: "BVSc, University of Liverpool", experience: "11 years, small animal" },
      documents: Array.from({ length: Math.min(pet.counts.documents, 5) }, (_, i) => ({
        name: ["Vaccination card", "Insurance policy", "Lab results", "Invoice — dental", "Pet passport page"][i],
        kind: ["vaccine", "insurance", "lab", "bill", "travel"][i], uploaded: addDays(today(), -20 - i * 35),
      })),
      photos: pet.counts.photos, notes: "Owner-entered notes stay visible only for this grant window.",
    };
  }
  async revokeBreakGlass(grantId: string) { this.grants.delete(grantId); this.log("break_glass.revoke", "grant", grantId, null); }
  // --- Moderation & refunds, sample data -----------------------------------
  // Clearly demo: example addresses, the same generated households as the
  // rest of the panel, and cases chosen to show the rules that matter — a
  // finder scam where the attached account is the victim, an overdue appeal,
  // a transfer offer, and refunds in two currencies that never add up.
  private at(days: number, time = "10:24:00") { return `${addDays(today(), days)}T${time}Z`; }
  private person(id: string) { return this.usersData.find((u) => u.id === id)!; }
  async moderationConfig(): Promise<ModerationConfig> {
    const c = await this.content();
    const live = c.config.find((v) => v.status === "published");
    return moderationFromFlat({ ...MODERATION_FLAT_DEFAULTS, ...(live?.values ?? {}) }, true);
  }
  async revokeSessions(): Promise<SessionRevokeOutcome> {
    return { state: "done", detail: "Demo: every device would be signed out here. Refresh dies at once; an access token issued earlier could still read until it expires." };
  }
  async setAccountStatus(x: SetAccountStatusInput): Promise<AccountStatusResult> {
    const u = this.usersData.find((y) => y.id === x.userId);
    if (!u) throw new Error("User not found");
    if (x.note.trim().length < 5) throw new Error("This action needs a note a colleague could act on");
    if (x.status === "restricted" && !x.restrictionScope) throw new Error("A restriction needs a scope: links, invites or both");
    if (x.status === "secured" && !["suspected_compromise", "security_attack"].includes(x.reasonCode))
      throw new Error("Secured is for suspected compromise, not punishment — pick the state that matches");
    const facts = checkUserFacingFacts(x.userFacingFacts);
    if (facts && x.status === "active" && u.status === "active")
      throw new Error("This change sends no email, so there's nowhere for user-facing facts to go — leave them out, or make the change that actually notifies the person");
    const cfg = await this.moderationConfig();
    const before = u.status;
    let until = x.until ?? (x.durationDays ? new Date(Date.now() + x.durationDays * 86400000).toISOString() : null);
    if (x.status === "suspended" && !until && !x.openEnded && cfg.suspensionDefaultDays > 0)
      until = new Date(Date.now() + cfg.suspensionDefaultDays * 86400000).toISOString();
    if (!["restricted", "suspended"].includes(x.status)) until = null;
    u.status = x.status; u.statusReasonCode = x.reasonCode; u.statusNote = x.note;
    u.statusChangedAt = new Date().toISOString(); u.statusUntil = until;
    u.restrictionScope = x.status === "restricted" ? x.restrictionScope ?? null : null;
    this.log(`user.${x.status}`, "user", u.name, x.note, before,
      `${x.status}${u.restrictionScope ? ` (${u.restrictionScope})` : ""}${until ? ` until ${until.slice(0, 10)}` : ""} · ${x.reasonCode}${x.userFacingFacts ? " · user-facing facts queued with the notice" : ""}`);
    // Termination schedules its own deletion in SQL; demo does the same.
    if (x.status === "terminated" && !(await this.deletionRequests())
      .some((d) => d.subjectUserId === u.id && ["scheduled", "export_window"].includes(d.status))) {
      const impact = await this.deletionImpact(u.id);
      this.deletionsState!.unshift(this.makeDeletion(impact, "termination", x.reasonCode, x.note,
        {}, this.at(cfg.exportWindowDays), "export_window", null));
    }
    if (before === "terminated" && x.status !== "terminated" && this.deletionsState)
      this.deletionsState.filter((d) => d.subjectUserId === u.id && d.requestedBy === "termination"
        && ["scheduled", "export_window"].includes(d.status))
        .forEach((d) => { d.status = "cancelled"; d.cancelledAt = new Date().toISOString(); });
    const needs = ["secured", "suspended", "terminated"].includes(x.status);
    return { status: x.status, restrictionScope: u.restrictionScope ?? null, statusUntil: until,
      auditId: `audit-${this.counter}`, emailQueued: x.status !== "active" || before !== "active",
      requiresSessionRevoke: needs,
      sessionRevoke: needs ? await this.revokeSessions()
        : { state: "not_needed", detail: "This state doesn't revoke sessions." },
      factsDelivered: Boolean(facts) && (x.status !== "active" || before !== "active") };
  }

  private seedSafety(): SafetyCase[] {
    const u = (id: string) => this.person(id);
    const base = { targetId: null, petId: null, petName: null, petSpecies: null,
      reporterUserId: null, reporterEmail: null, subjectHash: null, evidence: {},
      outcome: null, outcomeNote: null, assigneeAdminId: null, acknowledgedAt: null,
      resolvedAt: null, isAnomaly: false } as const;
    return [
      { ...base, id: "sc1", caseType: "link_message", severity: "high", status: "new", source: "user",
        targetType: "qr_scan_event", petId: "pet-0-0", petName: "Milo", petSpecies: "dog",
        subjectUserId: "user-0", subjectEmail: u("user-0").email, subjectName: u("user-0").name,
        subjectStatus: u("user-0").status, reporterUserId: "user-0", reporterEmail: u("user-0").email,
        subjectHash: "9f2c41aa07be", canDeleteSubject: false,
        detail: "Finder message asks for a £200 “release fee” and a six-digit code before saying where Milo is. The owner reported it from the message itself and has already blocked the sender.",
        evidence: { suspicion_reasons: ["asks_for_money", "asks_for_code", "urgency_or_threat"], delivery_status: "delivered", owner_blocked_sender: true },
        createdAt: this.at(0, "08:12:00"), updatedAt: this.at(0, "08:12:00") },
      { ...base, id: "sc2", caseType: "system_signal", severity: "medium", status: "new", source: "system",
        targetType: "public_link", petId: "pet-0-0", petName: "Milo", petSpecies: "dog",
        subjectUserId: "user-0", subjectEmail: u("user-0").email, subjectName: u("user-0").name,
        subjectStatus: u("user-0").status, canDeleteSubject: true, isAnomaly: true,
        detail: "One QR tag drew 63 views in an hour, above the 50-view tripwire. That's what scraping looks like, and it's also what a genuinely lost dog looks like.",
        evidence: { link_views_in_hour: 63, threshold: 50, rate_limited: 11, account_touched: false },
        createdAt: this.at(0, "07:00:00"), updatedAt: this.at(0, "07:00:00") },
      { ...base, id: "sc3", caseType: "account", severity: "high", status: "in_review", source: "chargeback",
        targetType: "webhook_event", subjectUserId: "user-59", subjectEmail: u("user-59").email,
        subjectName: u("user-59").name, subjectStatus: u("user-59").status, canDeleteSubject: true,
        assigneeAdminId: "ad1", acknowledgedAt: this.at(-2),
        detail: "A yearly Premium charge was charged back through the bank after two earlier refunds on the same store account. Access is revoked; the records aren't going anywhere while this is reviewed.",
        evidence: { event_kind: "chargeback", earlier_refunds: 2, entitlement_state: "revoked" },
        createdAt: this.at(-3), updatedAt: this.at(-1) },
      { ...base, id: "sc4", caseType: "household", severity: "medium", status: "acknowledged", source: "user",
        targetType: "family_member", petId: u("user-8").petsList[0].id, petName: u("user-8").petsList[0].name,
        petSpecies: u("user-8").petsList[0].species, subjectUserId: "user-8",
        subjectEmail: u("user-8").email, subjectName: u("user-8").name, subjectStatus: u("user-8").status,
        reporterEmail: `household1.${u("user-8").email}`, canDeleteSubject: true,
        detail: "A family member says they were removed during a separation and can't see the vaccination history they helped keep. Owner controls already did the removal; this is about export and what happens next.",
        evidence: { member_removed: true, records_authored_by_member: 34 },
        createdAt: this.at(-4), updatedAt: this.at(-4), acknowledgedAt: this.at(-4) },
      { ...base, id: "sc5", caseType: "link_message", severity: "low", status: "no_violation", source: "public",
        targetType: "qr_profile", petId: "pet-0-1", petName: "Luna", petSpecies: "cat",
        subjectUserId: "user-0", subjectEmail: u("user-0").email, subjectName: u("user-0").name,
        subjectStatus: u("user-0").status, subjectHash: "41de08c2b7a1", canDeleteSubject: false,
        detail: "“Report this page” from the public QR page: the finder thought the phone number should be visible.",
        outcome: "no_violation", outcomeNote: "The relay is working as designed. No number is shown on purpose, and the page says why.",
        assigneeAdminId: "ad1", createdAt: this.at(-9), updatedAt: this.at(-8), resolvedAt: this.at(-8) },
      { ...base, id: "sc6", caseType: "system_signal", severity: "critical", status: "escalated", source: "system",
        targetType: "account", subjectUserId: "user-53", subjectEmail: u("user-53").email,
        subjectName: u("user-53").name, subjectStatus: u("user-53").status, canDeleteSubject: true,
        isAnomaly: true, assigneeAdminId: "ad1",
        detail: "18 one-time-code attempts in an hour against one address. The account was secured by a person afterwards; the signal itself changed nothing.",
        evidence: { otp_friction_events: 18, threshold: 10, account_touched: false },
        createdAt: this.at(-1), updatedAt: this.at(-1) },
    ];
  }
  async safetyQueue(): Promise<SafetyQueue> {
    this.safetyState ??= this.seedSafety();
    // Subject state is read live from the directory, as the view does.
    for (const c of this.safetyState)
      if (c.subjectUserId) c.subjectStatus = this.usersData.find((u) => u.id === c.subjectUserId)?.status ?? c.subjectStatus;
    return { cases: this.safetyState, meId: "ad1",
      admins: [{ id: "ad1", name: "Uzair Ali", email: "uzair@pawcare.example" },
        { id: "ad2", name: "Dr Ana Patel (vet reviewer)", email: "vet.reviewer@example.co.uk" }] };
  }
  async updateSafetyCase(id: string, patch: { status?: SafetyStatus; severity?: SafetySeverity;
    assigneeAdminId?: string | null; clearAssignee?: boolean }) {
    const c = (this.safetyState ??= this.seedSafety()).find((x) => x.id === id); if (!c) return;
    if (c.resolvedAt) throw new Error("That case is resolved");
    if (patch.status && ["action_taken", "no_violation"].includes(patch.status))
      throw new Error("Use the resolve form to close a case — closing needs an outcome");
    if (patch.status) { c.status = patch.status; if (patch.status === "acknowledged") c.acknowledgedAt ??= new Date().toISOString(); }
    if (patch.severity) c.severity = patch.severity;
    if (patch.clearAssignee) c.assigneeAdminId = null;
    else if (patch.assigneeAdminId) c.assigneeAdminId = patch.assigneeAdminId;
    c.updatedAt = new Date().toISOString();
    this.log("safety_case.updated", "safety_case", id, null, undefined, `${c.status} · ${c.severity} · ${c.assigneeAdminId ?? "unassigned"}`);
  }
  async resolveSafetyCase(id: string, outcome: SafetyOutcome, note: string) {
    const c = (this.safetyState ??= this.seedSafety()).find((x) => x.id === id); if (!c) return;
    if (note.trim().length < 5) throw new Error("Resolving needs a note saying what you found");
    c.outcome = outcome; c.outcomeNote = note.trim();
    c.status = outcome === "no_violation" ? "no_violation" : "action_taken";
    c.resolvedAt = new Date().toISOString(); c.assigneeAdminId ??= "ad1";
    this.log("safety_case.resolved", "safety_case", id, note, undefined, outcome);
  }

  async appeals(): Promise<Appeal[]> {
    if (!this.appealsState) {
      const mk = (id: string, userId: string, submitted: number, due: number, message: string,
        extra: Partial<Appeal> = {}): Appeal => {
        const u = this.person(userId);
        return { id, userId, userEmail: u.email, displayName: u.name, currentStatus: u.status,
          currentScope: u.restrictionScope ?? null, currentUntil: u.statusUntil ?? null,
          snapshot: { account_status: u.status, reason_code: u.statusReasonCode ?? "terms_breach",
            restriction_scope: u.restrictionScope ?? null, status_until: u.statusUntil ?? null },
          message, submittedAt: this.at(submitted), decisionDueAt: this.at(due),
          isOverdue: due < 0, decidedAt: null, decidedBy: null, outcome: null,
          decisionReasons: null, status: "pending", ...extra };
      };
      this.appealsState = [
        mk("ap1", "user-57", -11, -4,
          "I didn't send those messages. My phone was repaired that week and I only got it back on Friday. I can see Milo's records but I can't mark his doses, and my partner is doing everything."),
        mk("ap2", "user-54", -2, 3,
          "The QR page kept changing because our sitter was testing it before a trip, not because anyone was scraping it. Can the links come back?"),
        mk("ap3", "user-20", -40, -33, "I think you've got the wrong account — I've never shared a sitter link.",
          { status: "decided", isOverdue: false, decidedAt: this.at(-36), decidedBy: "ad1",
            outcome: "overturned",
            decisionReasons: "You were right: the link belonged to a different household with a similar address. Everything is back, and we're sorry.",
            snapshot: { account_status: "restricted", reason_code: "link_abuse", restriction_scope: "links" } }),
      ];
    }
    for (const a of this.appealsState) {
      const u = this.usersData.find((x) => x.id === a.userId);
      if (u) { a.currentStatus = u.status; a.currentScope = u.restrictionScope ?? null; a.currentUntil = u.statusUntil ?? null; }
      a.isOverdue = a.status === "pending" && a.decisionDueAt < new Date().toISOString();
    }
    return this.appealsState;
  }
  async decideAppeal(x: DecideAppealInput) {
    const a = (await this.appeals()).find((y) => y.id === x.appealId); if (!a) throw new Error("Appeal not found");
    if (a.decidedAt) throw new Error("That appeal was already decided");
    const rank: Record<string, number> = { active: 0, restricted: 1, secured: 2, suspended: 3, terminated: 4 };
    if (x.outcome === "reduced") {
      if (!x.newStatus) throw new Error("A reduced outcome needs the lesser state");
      if (rank[x.newStatus] >= rank[a.currentStatus]
        && !(x.newStatus === "suspended" && a.currentStatus === "suspended" && x.until))
        throw new Error(`${x.newStatus} isn't lesser than ${a.currentStatus} — reduced has to mean reduced`);
    }
    const u = this.person(a.userId);
    if (x.outcome === "overturned")
      await this.setAccountStatus({ userId: u.id, status: "active", reasonCode: "mistake_reversed",
        note: `Appeal overturned: ${x.reasons}` });
    else if (x.outcome === "reduced" && x.newStatus)
      await this.setAccountStatus({ userId: u.id, status: x.newStatus,
        reasonCode: (a.snapshot.reason_code as never) ?? "terms_breach",
        note: `Appeal reduced: ${x.reasons}`, restrictionScope: x.restrictionScope ?? null,
        until: x.until ?? null, openEnded: x.newStatus === "suspended" && !x.until });
    a.decidedAt = new Date().toISOString(); a.decidedBy = "ad1"; a.outcome = x.outcome;
    a.decisionReasons = x.reasons.trim(); a.status = "decided"; a.isOverdue = false;
    this.log("appeal.decided", "appeal", a.id, x.reasons, undefined, x.outcome);
    return x.outcome === "reduced" && x.newStatus === "suspended" ? this.revokeSessions()
      : { state: "not_needed" as const, detail: "This decision doesn't call for signing devices out." };
  }

  async deletionImpact(userId: string): Promise<DeletionImpact> {
    const u = this.usersData.find((x) => x.id === userId);
    if (!u) throw new Error("User not found");
    const cfg = await this.moderationConfig();
    const members = (petIndex: number) => Array.from({ length: Math.max(0, u.householdSize - 1) }, (_, i) => ({
      userId: `${u.id}-member-${i + 1}`, role: i === 0 ? "family" : "caregiver",
      displayName: `${["Sam", "Jo", "Alex"][i % 3]} ${u.name.split(" ").slice(-1)[0]}`,
      email: `household${i + 1}.${u.email}`, accountStatus: "active",
    })).filter((_, i) => petIndex === 0 || i === 0);
    const cases = (this.safetyState ??= this.seedSafety())
      .filter((c) => c.subjectUserId === userId && !c.resolvedAt).length;
    const appeals = (await this.appeals()).filter((a) => a.userId === userId && a.status === "pending").length;
    return {
      user: { id: u.id, email: u.email, displayName: u.name, accountStatus: u.status, createdAt: u.signedUp },
      pets: u.petsList.map((p, i) => {
        const m = members(i);
        return { petId: p.id, name: p.name, species: p.species, status: "active",
          householdMembers: m, transferCandidates: m.filter((x) => x.role === "family").map((x) => x.userId),
          records: { vaccines: p.counts.vaccines, medications: p.counts.medications,
            doses: p.counts.medications * 46, documents: p.counts.documents,
            photos: p.counts.photos, vetVisits: p.counts.visits },
          qrEnabled: (p.qrStatus ?? "").includes("active"), activeSitterLinks: i === 0 && u.householdSize > 1 ? 1 : 0 };
      }),
      sharedPets: u.householdSize > 1 ? [{ petId: "pet-shared-demo", name: "Bruno", role: "family", ownerId: "user-11" }] : [],
      subscription: u.plan === "free" ? null : { store: u.plan === "comp" ? "manual" : "app_store",
        productId: u.plan === "lifetime" ? "pawcare_lifetime" : "pawcare_premium_yearly",
        status: "active", currentPeriodEnd: this.at(140), willRenew: u.plan !== "lifetime",
        isLifetime: u.plan === "lifetime", storeKeepsBilling: u.plan !== "lifetime" && u.plan !== "comp" },
      activeLinks: { qr: u.petsList.filter((p) => (p.qrStatus ?? "").includes("active")).length,
        sitter: u.householdSize > 1 ? 1 : 0 },
      openCases: cases, openAppeals: appeals, ownerDeleteDispute: cfg.ownerDeleteDispute,
    };
  }
  private makeDeletion(impact: DeletionImpact, requestedBy: DeletionRequest["requestedBy"],
    reasonCode: string, note: string | null, choices: Record<string, string>, scheduledFor: string,
    status: DeletionRequest["status"], safetyCaseId: string | null): DeletionRequest {
    const id = `del-${++this.counter}`;
    return { id, subjectUserId: impact.user.id, userEmail: impact.user.email,
      displayName: impact.user.displayName, accountStatus: impact.user.accountStatus,
      requestedBy, reasonCode, note, safetyCaseId, requestedAt: new Date().toISOString(),
      scheduledFor, hardDeleteBy: reasonCode === "user_request" ? scheduledFor : null,
      exportUntil: scheduledFor, status, transferChoices: choices, claimedAt: null, attempts: 0,
      lastError: null, completedAt: null, cancelledAt: null, impact,
      offers: impact.pets.flatMap((p) => p.transferCandidates.map((to, i) => ({
        id: `${id}-offer-${p.petId}-${i}`, petId: p.petId, petName: p.name, toUserId: to,
        toEmail: p.householdMembers.find((m) => m.userId === to)?.email ?? null,
        status: "offered" as const, expiresAt: scheduledFor, executedAt: null }))) };
  }
  async deletionRequests(): Promise<DeletionRequest[]> {
    if (!this.deletionsState) {
      this.deletionsState = [];
      const self = this.makeDeletion(await this.deletionImpact("user-12"), "self", "user_request",
        null, {}, this.at(24), "scheduled", null);
      self.requestedAt = this.at(-6);
      if (self.offers[0]) self.offers[0].status = "accepted";
      const term = this.makeDeletion(await this.deletionImpact("user-59"), "termination",
        "payment_fraud", "Chargeback after two refunds; export window running.", {},
        this.at(81), "export_window", null);
      term.requestedAt = this.at(-9);
      const done = this.makeDeletion(await this.deletionImpact("user-30"), "self", "user_request",
        null, {}, this.at(-12), "completed", null);
      done.requestedAt = this.at(-42); done.completedAt = this.at(-12);
      this.deletionsState = [self, term, done];
    }
    return this.deletionsState;
  }
  async scheduleDeletion(x: ScheduleDeletionInput): Promise<DeletionRequest> {
    const u = this.usersData.find((y) => y.id === x.userId);
    if (!u) throw new Error("User not found");
    if (x.typedConfirmation.trim().toLowerCase() !== u.email.toLowerCase())
      throw new Error("Type the account's email address to confirm this deletion");
    const facts = checkUserFacingFacts(x.userFacingFacts);
    if (x.safetyCaseId) {
      const c = (this.safetyState ??= this.seedSafety()).find((y) => y.id === x.safetyCaseId);
      if (c?.caseType === "link_message")
        throw new Error("A link-message case can't lead to deletion — the account attached to it is usually the victim (PC015)");
    }
    const open = (await this.deletionRequests())
      .some((d) => d.subjectUserId === u.id && ["scheduled", "export_window"].includes(d.status));
    if (open) throw new Error("A deletion is already scheduled for this account.");
    const cfg = await this.moderationConfig();
    const days = x.reasonCode === "user_request" ? Math.min(cfg.deletionSoftDays, 30) : cfg.deletionSoftDays;
    const d = this.makeDeletion(await this.deletionImpact(u.id), "admin", x.reasonCode, x.note,
      x.transferChoices, this.at(days), "scheduled", x.safetyCaseId ?? null);
    this.deletionsState!.unshift(d);
    if (u.status !== "terminated") {
      u.status = "suspended"; u.statusUntil = null; u.restrictionScope = null;
      u.statusReasonCode = x.reasonCode;
      u.statusNote = `Disabled while a scheduled deletion runs its course: ${x.note}`;
      u.statusChangedAt = new Date().toISOString(); d.accountStatus = "suspended";
    }
    this.log("deletion.scheduled", "user", u.name, x.note, undefined,
      `${d.scheduledFor.slice(0, 10)} · ${d.offers.length} transfer offer(s)${x.userFacingFacts ? " · user-facing facts queued" : ""}`);
    return { ...d, factsDelivered: Boolean(facts), sessionRevoke: await this.revokeSessions() };
  }
  async cancelDeletion(id: string, reason: string): Promise<boolean> {
    const d = (await this.deletionRequests()).find((x) => x.id === id);
    if (!d || !["scheduled", "export_window"].includes(d.status) || d.claimedAt) return false;
    d.status = "cancelled"; d.cancelledAt = new Date().toISOString();
    d.offers.filter((o) => o.status === "offered").forEach((o) => { o.status = "expired"; });
    this.log("deletion.cancelled", "user", d.displayName ?? d.subjectUserId, reason);
    return true;
  }

  private seedRefunds(): Omit<RefundsData, "summary"> {
    const u = (id: string) => this.person(id);
    const ev = (id: string, userId: string, days: number, store: string, amount: number,
      currency: string, extra: Partial<RefundsData["events"][0]> = {}): RefundsData["events"][0] => ({
      id, userId, ownerName: u(userId).name, ownerEmail: u(userId).email,
      countryCode: u(userId).country, store, productId: "pawcare_premium_yearly", isLifetime: false,
      subscriptionStatus: "refunded", refundedAt: this.at(days), amount, currency,
      environment: "production", originalTransactionId: `txn-demo-${id}`,
      webhookEventType: "CANCELLATION", eventKind: "refund", initiatedBy: "customer_support",
      isLatestPeriod: true, entitlementState: "revoked", isChargeback: false, ...extra });
    const req = (id: string, userId: string, kind: string, store: string, received: number,
      message: string, extra: Partial<RefundsData["requests"][0]> = {}): RefundsData["requests"][0] => ({
      id, userId, userEmail: u(userId).email, displayName: u(userId).name,
      countryCode: u(userId).country, accountStatus: u(userId).status, store,
      plan: "pawcare_premium_yearly", kind, message, purchaseAt: this.at(received - 6),
      receivedAt: this.at(received), statutoryWindowEnds: null, refundDueBy: null,
      isOverdue: false, withinStatutoryWindow: false, status: "new", actionTaken: null,
      subscriptionId: null, refundEventId: null, handledBy: null,
      updatedAt: this.at(received), closedAt: null, ...extra });
    return {
      events: [
        ev("re1", "user-3", -2, "app_store", 29.99, "GBP"),
        ev("re2", "user-5", -6, "play_store", 29.99, "EUR", { initiatedBy: "developer" }),
        ev("re3", "user-59", -3, "play_store", 29.99, "GBP",
          { eventKind: "chargeback", isChargeback: true, initiatedBy: "bank", webhookEventType: "CANCELLATION" }),
        ev("re4", "user-9", -21, "app_store", 4.99, "EUR",
          { productId: "pawcare_premium_monthly", isLatestPeriod: false, entitlementState: "active",
            subscriptionStatus: "active", initiatedBy: "store" }),
        ev("re5", "user-15", -12, "play_store", 29.99, "GBP",
          { entitlementState: "unknown", subscriptionStatus: "active", initiatedBy: "unknown" }),
      ],
      requests: [
        req("rr1", "user-15", "cooling_off", "play_store", -18,
          "I bought Premium on the 2nd and I'm withdrawing within the cooling-off period. Please refund the yearly plan.",
          { purchaseAt: this.at(-24), statutoryWindowEnds: this.at(-10), refundDueBy: this.at(-4),
            isOverdue: true, withinStatutoryWindow: true, status: "in_progress",
            actionTaken: "Found the Play transaction; the refund itself still needs doing in Play Console." }),
        req("rr2", "user-21", "cooling_off", "app_store", -1,
          "Changed my mind two days after buying. How do I get the money back?",
          { purchaseAt: this.at(-3), statutoryWindowEnds: this.at(11), refundDueBy: this.at(13),
            withinStatutoryWindow: true }),
        req("rr3", "user-5", "duplicate", "play_store", -8,
          "My partner already pays for Premium and I bought it again on my phone.",
          { status: "refunded", refundEventId: "re2", closedAt: this.at(-6),
            actionTaken: "Refunded in Play Console; RevenueCat revoked the entitlement and the records stayed put." }),
        req("rr4", "user-3", "unintended_renewal", "app_store", -5,
          "It renewed while we were away. Apple has already refunded me, I just want to check my records are safe.",
          { status: "sent_to_store", refundEventId: "re1",
            actionTaken: "Apple refunded it. Told them the records and reminders carry on free." }),
        req("rr5", "user-27", "fault", "play_store", -3,
          "Reminders stopped for a week after the update, so I don't think I should pay for this month."),
      ],
      reconciliation: [
        { flag: "request_past_deadline", severity: "critical", userId: "user-15",
          userEmail: u("user-15").email, subscriptionId: null, refundEventId: null,
          refundRequestId: "rr1", store: "play_store", amount: null, currency: null,
          eventAt: this.at(-4),
          detail: { kind: "cooling_off", status: "in_progress",
            explanation: "A valid withdrawal passed its refund deadline still open. This is the flag that matters most." } },
        { flag: "refund_without_revoke", severity: "high", userId: "user-15",
          userEmail: u("user-15").email, subscriptionId: null, refundEventId: "re5",
          refundRequestId: null, store: "play_store", amount: 29.99, currency: "GBP",
          eventAt: this.at(-12),
          detail: { event_kind: "refund", is_latest_period: true, entitlement_state: "unknown",
            subscription_status: "active",
            explanation: "The ledger has a refund the subscription row never absorbed. Replay the webhook or check RevenueCat before touching entitlement." } },
        { flag: "access_active_after_latest_refund", severity: "high", userId: "user-9",
          userEmail: u("user-9").email, subscriptionId: null, refundEventId: "re4",
          refundRequestId: null, store: "app_store", amount: 4.99, currency: "EUR",
          eventAt: this.at(-21),
          detail: { has_active_grant: true,
            explanation: "has_premium still answers true. If an active grant explains it, this is fine; otherwise entitlement outlived the money." } },
      ],
      notices: [
        { id: "no1", userId: "user-15", userEmail: u("user-15").email, templateKey: "withdrawal_acknowledged",
          status: "sent", provider: "brevo", providerMessageId: "demo-1", error: null, at: this.at(-18) },
        { id: "no2", userId: "user-15", userEmail: u("user-15").email, templateKey: "cooling_off_notice",
          status: "sent", provider: "brevo", providerMessageId: "demo-2", error: null, at: this.at(-24) },
        { id: "no3", userId: "user-15", userEmail: u("user-15").email, templateKey: "subscription_reminder",
          status: "queued", provider: "brevo", providerMessageId: null,
          error: "Brevo API key isn't in function secrets yet", at: this.at(-1) },
        { id: "no4", userId: "user-3", userEmail: u("user-3").email, templateKey: "refund_access_ended",
          status: "sent", provider: "brevo", providerMessageId: "demo-3", error: null, at: this.at(-2) },
        { id: "no5", userId: "user-21", userEmail: u("user-21").email, templateKey: "withdrawal_acknowledged",
          status: "sent", provider: "brevo", providerMessageId: "demo-4", error: null, at: this.at(-1) },
        { id: "no6", userId: "user-5", userEmail: u("user-5").email, templateKey: "refund_access_ended",
          status: "sent", provider: "brevo", providerMessageId: "demo-5", error: null, at: this.at(-6) },
      ],
    };
  }
  async refunds(range: DateRange): Promise<RefundsData> {
    const d = (this.refundsDataState ??= this.seedRefunds());
    const cfg = await this.moderationConfig();
    const events = d.events.filter((e) => inRange(e.refundedAt.slice(0, 10), range));
    const by = new Map<string, RefundsData["summary"]["byCurrency"][0]>();
    for (const e of events) {
      const k = `${e.currency}|${e.store}|${e.eventKind}`;
      const row = by.get(k) ?? { currency: e.currency, store: e.store, eventKind: e.eventKind, events: 0, amount: 0 };
      row.events++; row.amount = (row.amount ?? 0) + (e.amount ?? 0); by.set(k, row);
    }
    const count = (f: (r: RefundsData["requests"][0]) => string) => {
      const out: Record<string, number> = {};
      d.requests.filter((r) => inRange(r.receivedAt.slice(0, 10), range))
        .forEach((r) => { out[f(r)] = (out[f(r)] ?? 0) + 1; });
      return out;
    };
    return { events, requests: d.requests, reconciliation: d.reconciliation, notices: d.notices,
      summary: { byCurrency: [...by.values()], requests: count((r) => r.status),
        requestsByKind: count((r) => r.kind),
        overdueRequests: d.requests.filter((r) => r.isOverdue && !r.closedAt).length,
        goodwillRefundDays: cfg.goodwillRefundDays } };
  }
  async updateRefundRequest(id: string, status: RefundRequestStatus,
    actionTaken?: string, refundEventId?: string | null) {
    const r = (this.refundsDataState ??= this.seedRefunds()).requests.find((x) => x.id === id);
    if (!r) return;
    if (["refunded", "closed_no_refund"].includes(status) && (actionTaken ?? "").trim().length < 5)
      throw new Error("Closing a request needs what we did, in words");
    r.status = status;
    if (actionTaken?.trim()) r.actionTaken = actionTaken.trim();
    if (refundEventId) r.refundEventId = refundEventId;
    r.handledBy = "ad1"; r.updatedAt = new Date().toISOString();
    r.closedAt = ["refunded", "closed_no_refund"].includes(status) ? (r.closedAt ?? new Date().toISOString()) : null;
    r.isOverdue = Boolean(r.refundDueBy && !r.closedAt && r.refundDueBy < new Date().toISOString());
    this.log("refund_request.updated", "refund_request", id, actionTaken ?? null, undefined, status);
  }
  async accountAction(userId: string, action: string, reason: string) {
    const u = this.usersData.find((x) => x.id === userId); if (!u) return;
    if (action === "comp_premium") { u.plan = "comp"; u.premiumAt = today(); }
    this.log(`account.${action}`, "user", u.name, reason);
  }
  async addSupportNote(userId: string, body: string) {
    (this.notesState[userId] ??= []).unshift({ id: `n-${++this.counter}`, author: "Uzair (demo)", body, at: today() });
    this.log("support.note", "user", userId, null);
  }

  async subscriptions(range: DateRange): Promise<Subscriptions> {
    const U = this.usersData; const r = rng(4242);
    const products = [
      ["apple", "pawcare_premium_monthly", "Premium Monthly", "£4.99 / €4.99", "Monthly"],
      ["apple", "pawcare_premium_yearly", "Premium Yearly", "£29.99 / €29.99", "Yearly"],
      ["apple", "pawcare_lifetime", "Lifetime", "£79.99 / €79.99", "One-time"],
      ["google", "pawcare_premium_monthly", "Premium Monthly", "£4.99 / €4.99", "Monthly"],
      ["google", "pawcare_premium_yearly", "Premium Yearly", "£29.99 / €29.99", "Yearly"],
      ["google", "pawcare_lifetime", "Lifetime", "£79.99 / €79.99", "One-time"],
    ].map(([store, productId, title, priceDisplay, period], i) => ({
      id: `${store}-${productId}`, store: store as "apple" | "google", productId, title, priceDisplay, period,
      offered: this.subsState.offered[`${store}-${productId}`] ?? i % 3 !== 2, syncedAt: "Not synced — RevenueCat not connected",
    }));
    const subscribers = U.filter((u) => u.plan !== "free").map((u, i) => ({
      userId: u.id, name: u.name, email: u.email, country: u.country,
      plan: u.plan === "lifetime" ? "Lifetime" : u.plan === "comp" ? "Comp" : r() < 0.6 ? "Yearly" : "Monthly",
      store: (u.plan === "comp" ? "comp" : r() < 0.62 ? "apple" : "google") as "apple" | "google" | "comp",
      status: (u.plan === "lifetime" ? "lifetime" : u.plan === "trial" ? "trial" : i % 9 === 4 ? "billing_issue" : i % 11 === 6 ? "grace" : i % 13 === 8 ? "cancelled_paid" : "active") as Subscriptions["subscribers"][0]["status"],
      started: u.premiumAt ?? u.signedUp, renews: u.plan === "lifetime" ? null : addDays(today(), 5 + Math.floor(r() * 300)),
    }));
    return {
      kpis: [
        kpi("new", "New Premium", range, (x) => U.filter((u) => u.premiumAt && inRange(u.premiumAt, x)).length),
        kpi("trials", "Trials started", range, (x) => Math.round(U.filter((u) => u.premiumAt && inRange(u.premiumAt, x)).length * 1.7)),
        kpi("conv", "Signup → Premium", range, (x) => { const c = U.filter((u) => inRange(u.signedUp, x)); return c.length ? Math.round(100 * c.filter((u) => u.premiumAt).length / c.length) : 0; }, "pct"),
        { key: "rev", label: "Revenue (sample)", value: Math.round(sumRange(range, (d) => U.filter((u) => u.premiumAt && u.premiumAt <= d && u.plan !== "lifetime" && u.plan !== "comp").length * 4.99 / 30.4) ), previous: null, format: "money", note: "Sample demo revenue — RevenueCat isn't connected, so live mode shows —" },
      ],
      products, subscribers: subscribers.filter((s) => inRange(s.started, { start: DATA_START, end: range.end })),
      grants: [
        { id: "g1", user: "Anna Murphy", kind: "comp" as const, reason: "Pilot thank-you", expires: addDays(today(), 180), grantedBy: "Uzair", active: !this.subsState.revoked.has("g1") },
        { id: "g2", user: "Liam Kelly", kind: "trial_extension" as const, reason: "Reminder bug apology", expires: addDays(today(), 21), grantedBy: "Uzair", active: !this.subsState.revoked.has("g2") },
      ],
      promos: (this.promosState ??= [
        { code: "PILOT2027", description: "3 months Premium for pilot households and shelters", redemptions: 6, expires: addDays(today(), 90), active: true },
        { code: "FIRSTYEAR", description: "Breeder/shelter first-year pack (planned)", redemptions: 0, expires: addDays(today(), 365), active: false },
      ]),
      webhookEvents: [
        { id: "wh-1", type: "INITIAL_PURCHASE", at: addDays(today(), -2) + "T09:12:00Z", status: "processed" as const },
        { id: "wh-2", type: "RENEWAL", at: addDays(today(), -3) + "T14:03:00Z", status: "duplicate" as const },
        { id: "wh-3", type: "BILLING_ISSUE", at: addDays(today(), -6) + "T08:44:00Z", status: (this.subsState.replayed.has("wh-3") ? "queued" : "failed") as "failed" | "queued" },
      ],
      revenuecatConnected: false,
      rules: { freePets: this.offerState.freePetLimit, remindersFree: true, recordsNeverLocked: true },
      offer: { ...this.offerState },
    };
  }
  async setProductOffered(productId: string, offered: boolean) { this.subsState.offered[productId] = offered; this.log("offering.update", "store_product", productId, null, String(!offered), String(offered)); }
  async revokeGrant(id: string, reason: string) { this.subsState.revoked.add(id); this.log("entitlement.revoke", "grant", id, reason); }
  async replayWebhook(id: string) { this.subsState.replayed.add(id); this.log("webhook.replay", "webhook_event", id, null); }

  async content(): Promise<Content> {
    if (this.contentState) return this.contentState;
    const base = {
      support_email: "support@pawcare.example", support_hours: "Mon–Fri, 9:00–17:00 (UK/Ireland)",
      privacy_url: "https://pawcare.example/privacy", terms_url: "https://pawcare.example/terms",
      company_name: "PawCare Ltd (placeholder)", company_address: "To be confirmed before launch",
      eu_representative: "Article 27 advice pending", free_pet_limit: "2",
      reminders_free: "true", records_never_locked: "true", min_app_version: "0.9.0",
      ...MODERATION_FLAT_DEFAULTS,
    };
    this.contentState = {
      config: [
        { version: 4, status: "published", createdAt: addDays(today(), -2), createdBy: "Uzair", note: "Support hours updated", values: base },
        { version: 3, status: "superseded", createdAt: addDays(today(), -18), createdBy: "Uzair", note: "Privacy URL final", values: { ...base, support_hours: "Mon–Fri, 10:00–16:00" } },
        { version: 2, status: "superseded", createdAt: addDays(today(), -40), createdBy: "Uzair", note: "Launch placeholders", values: { ...base, privacy_url: "https://pawcare.example/privacy-draft" } },
      ],
      helpArticles: [
        { id: "h1", title: "Sharing a pet with your household", locale: "en", status: "published", updated: addDays(today(), -6) },
        { id: "h2", title: "What Premium includes — and what stays free", locale: "en", status: "published", updated: addDays(today(), -12) },
        { id: "h3", title: "Travelling GB → EU: the AHC window", locale: "en", status: "in_review", updated: addDays(today(), -3) },
      ],
      copyKeys: [
        { key: "onboarding.title", en: "Your pet's whole record, in one place", de: null },
        { key: "today.empty", en: "Nothing due today. Enjoy the quiet.", de: null },
        { key: "paywall.promise", en: "Reminders stay free. Your records are never locked.", de: null },
      ],
      announcements: [
        { id: "an1", title: "Travel countdown is live", body: "Plan GB/EU trips from real vaccine dates.", countries: ["GB", "IE"], starts: addDays(today(), -4), ends: addDays(today(), 20), status: "live" },
        { id: "an2", title: "German is coming", body: "Second fully localised language, in progress.", countries: ["DE"], starts: addDays(today(), 30), ends: addDays(today(), 90), status: "scheduled" },
      ],
      flags: [
        { key: "travel_countdown", description: "Travel prep from real dates", enabled: true, rollout: 100, countries: ["GB", "IE"], updated: addDays(today(), -14) },
        { key: "symptom_router", description: "Vet-reviewed urgency router — off until a named vet approves", enabled: false, rollout: 0, countries: [], updated: addDays(today(), -30) },
        { key: "sitter_handover", description: "Sitter links through the rate-limited gateway", enabled: true, rollout: 50, countries: ["GB"], updated: addDays(today(), -7) },
        { key: "qr_lost_pet", description: "QR lost-pet profile", enabled: true, rollout: 100, countries: ["GB", "IE"], updated: addDays(today(), -20) },
      ],
      maintenance: this.maintenanceState,
    };
    return this.contentState;
  }
  async saveConfigDraft(values: Record<string, string>, note: string) {
    if (values.reminders_free === "false" || values.records_never_locked === "false")
      throw new Error("The database refuses a config that paywalls reminders or locks existing records.");
    if (values.support_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.support_email)) throw new Error("Support email isn't a valid address.");
    const c = await this.content();
    c.config.unshift({ version: Math.max(...c.config.map((v) => v.version)) + 1, status: "draft", createdAt: today(), createdBy: "Uzair (demo)", note: note || "Draft", values });
    this.log("config.draft", "app_config", `v${c.config[0].version}`, note || null);
  }
  async publishConfig(version: number) {
    const c = await this.content();
    c.config.forEach((v) => { if (v.status === "published") v.status = "superseded"; if (v.version === version) v.status = "published"; });
    this.log("config.publish", "app_config", `v${version}`, null);
  }
  async rollbackConfig(version: number) {
    const c = await this.content(); const src = c.config.find((v) => v.version === version); if (!src) return;
    c.config.forEach((v) => { if (v.status === "published") v.status = "superseded"; });
    const n = Math.max(...c.config.map((v) => v.version)) + 1;
    c.config.unshift({ version: n, status: "published", createdAt: today(), createdBy: "Uzair (demo)", note: `Rollback of v${version} (as a new version)`, values: { ...src.values } });
    this.log("config.rollback", "app_config", `v${version} → v${n}`, null);
  }
  async setFeatureFlag(key: string, enabled: boolean, rollout: number) {
    const c = await this.content(); const f = c.flags.find((x) => x.key === key); if (!f) return;
    this.log("flag.update", "feature_flag", key, null, `${f.enabled}/${f.rollout}%`, `${enabled}/${rollout}%`);
    f.enabled = enabled; f.rollout = rollout; f.updated = today();
  }

  async reference(): Promise<ReferenceItem[]> {
    this.referenceState ??= [
      ["r1", "country_rule", "GB → EU: Animal Health Certificate (10-day window)", "GB", "published", "gov.uk", 25, null, false],
      ["r2", "country_rule", "Tapeworm treatment before GB entry (24–120h)", "GB", "published", "gov.uk", 25, null, false],
      ["r3", "country_rule", "Ireland entry rules & booklet names", "IE", "draft", "gov.ie", 120, null, false],
      ["r4", "vaccine", "UK dog core vaccines (DHP, L4, kennel cough)", "GB", "published", "WSAVA / NOAH", 40, null, true],
      ["r5", "vaccine", "UK cat core vaccines (RCP, FeLV)", "GB", "published", "WSAVA", 40, null, true],
      ["r6", "vaccine", "Irish vaccine catalogue", "IE", "draft", "Pending source check", 150, null, true],
      ["r7", "symptom_guide", "Vomiting — dog: when it's urgent", "GB/IE", "in_review", "Drafted from vet triage guidance", 10, null, true],
      ["r8", "symptom_guide", "Cat not eating for 24 hours", "GB/IE", "draft", "Drafted from vet triage guidance", 8, null, true],
      ["r9", "symptom_guide", "Bloat signs — emergency now", "GB/IE", "approved", "Vet triage guidance", 30, "Dr Ana Patel BVSc", true],
    ].map(([id, kind, title, country, status, source, ago, reviewer, clinical]) => ({
      id: id as string, kind: kind as ReferenceItem["kind"], title: title as string, country: country as string,
      status: status as ReferenceItem["status"], source: source as string, checkedOn: addDays(today(), -(ago as number)),
      reviewer: reviewer as string | null, clinical: clinical as boolean, stale: (ago as number) > 90,
      history: [{ at: addDays(today(), -(ago as number)), by: "Uzair", action: `Checked against ${source}` }],
    }));
    return this.referenceState;
  }
  async transitionReference(id: string, to: ReferenceItem["status"], reviewer?: string) {
    const items = await this.reference(); const it = items.find((x) => x.id === id); if (!it) return;
    if (to === "published" && it.status !== "approved") throw new Error("Publish without approval is refused by the database.");
    if ((to === "approved" || to === "published") && it.clinical && !(reviewer || it.reviewer))
      throw new Error("Clinical content needs a named vet reviewer before approval.");
    if (reviewer) it.reviewer = reviewer;
    it.history.unshift({ at: today(), by: "Uzair (demo)", action: `${it.status} → ${to}${reviewer ? ` · reviewer ${reviewer}` : ""}` });
    it.status = to; this.log(`reference.${to}`, it.kind, it.title, reviewer ?? null);
  }

  async support(range: DateRange): Promise<Support> {
    this.ticketsState ??= [
      ["t1", "user-0", "Anna Murphy", "Milo's vaccine record looks duplicated", "open", "high", 1],
      ["t2", "user-3", "Oliver Jones", "Partner can't see our cat", "open", "normal", 2],
      ["t3", "user-5", "Liam Kelly", "Reminders stopped after iOS update", "pending", "high", 4],
      ["t4", "user-8", "Aoife Walsh", "Can I add a third pet on free?", "resolved", "low", 9],
      ["t5", "user-12", "Niamh Doyle", "AHC countdown question", "resolved", "normal", 16],
      ["t6", "user-20", "Jack Hughes", "QR tag arrived scratched", "closed", "low", 40],
      ["t7", "user-30", "Grace White", "Export my data please", "closed", "normal", 75],
    ].map(([id, userId, user, subject, status, priority, ago]) => ({
      id: id as string, userId: userId as string, user: user as string, subject: subject as string,
      body: "Demo ticket body — the real queue reads support_tickets, and internal notes below are never visible to the owner.",
      status: status as SupportTicket["status"], priority: priority as SupportTicket["priority"], kind: "support",
      createdAt: addDays(today(), -(ago as number)), appVersion: "0.9.2", platform: "iOS", tags: [],
      internalNotes: id === "t1" ? [{ author: "Uzair", body: "Check break-glass before touching medical rows — metadata first.", at: today() }] : [],
    }));
    const tickets = this.ticketsState.filter((t) => inRange(t.createdAt, range) || t.status === "open" || t.status === "pending");
    return {
      tickets,
      qrAlerts: this.qrAlerts(),
      waitlist: Array.from({ length: 14 }, (_, i) => ({ email: `waitlist${i + 1}@example.${i % 3 ? "co.uk" : "ie"}`, country: i % 3 ? "GB" : "IE", pets: i % 2 ? "Dog" : "Cat", at: addDays(today(), -i * 4) })).filter((w) => inRange(w.at, range)),
      kpis: [
        kpi("tickets", "Tickets created", range, (r) => this.ticketsState!.filter((t) => inRange(t.createdAt, r)).length),
        { key: "open", label: "Open now", value: this.ticketsState.filter((t) => t.status === "open" || t.status === "pending").length, previous: null, format: "int" },
        kpi("waitlist", "Waitlist signups", range, (r) => Array.from({ length: 14 }, (_, i) => addDays(today(), -i * 4)).filter((d) => inRange(d, r)).length),
      ],
    };
  }
  async updateTicket(id: string, patch: { status?: string; priority?: string; note?: string }) {
    await this.support({ start: DATA_START, end: addDays(today(), 1) });
    const t = this.ticketsState!.find((x) => x.id === id); if (!t) return;
    if (patch.status) t.status = patch.status as SupportTicket["status"];
    if (patch.priority) t.priority = patch.priority as SupportTicket["priority"];
    if (patch.note) t.internalNotes.unshift({ author: "Uzair (demo)", body: patch.note, at: today() });
    this.log("support.ticket_update", "ticket", t.subject, patch.note ?? null);
  }
  async logExport(what: string) { this.log("export", "export", what, "Admin export — always audited"); }

  async messaging(range: DateRange): Promise<Messaging> {
    const U = this.usersData;
    return {
      kpis: [
        kpi("sent", "Reminders sent", range, (r) => sumRange(r, (d) => careOn(d, U).reminders)),
        kpi("failed", "Delivery failures", range, (r) => sumRange(r, (d) => careOn(d, U).failed)),
        kpi("rate", "Delivery rate", range, (r) => { const s = sumRange(r, (d) => careOn(d, U).reminders); return s ? Math.round(1000 * (s - sumRange(r, (d) => careOn(d, U).failed)) / s) / 10 : 0; }, "pct"),
      ],
      deliveries: bucket(range, (d) => careOn(d, U).reminders, (d) => careOn(d, U).failed),
      failures: Array.from({ length: 6 }, (_, i) => ({
        at: addDays(today(), -i * 2) + "T08:00:00Z", channel: (i % 3 === 2 ? "email" : "push") as "push" | "email",
        category: ["dose", "vaccine", "travel", "dose", "appointment", "dose"][i],
        error: i % 3 === 2 ? "bounce: mailbox full" : "FCM: registration-token-not-registered",
        user: U[i * 3 + 2].name,
      })).filter((f) => inRange(f.at.slice(0, 10), range)),
      templates: [
        { key: "dose_due", channel: "push", subject: "Dose due for {pet}", updated: addDays(today(), -20) },
        { key: "vaccine_due_14d", channel: "push + email (opt-in)", subject: "{pet}'s vaccine is due in 2 weeks", updated: addDays(today(), -20) },
        { key: "travel_ahc_window", channel: "push + email (opt-in)", subject: "Your AHC window opens today", updated: addDays(today(), -9) },
      ],
      campaigns: (this.campaignsState ??= [
        { id: "c1", name: "Pilot thank-you", status: "draft", audience: "Marketing consent only (18 users)", approver: null, scheduled: null },
        { id: "c2", name: "Launch announcement", status: "planned", audience: "Waitlist + consent", approver: null, scheduled: null },
      ]),
      quietHours: { start: "22:00", end: "07:00" }, staleTokens: this.staleTokens,
    };
  }

  async privacy(range: DateRange): Promise<Privacy> {
    const mk = (id: string, user: string, type: Privacy["requests"][0]["type"], ago: number, status: string) => {
      const received = addDays(today(), -ago);
      const d = new Date(received + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1);
      const over = this.privacyState[id];
      return { id, user, email: `${user.toLowerCase().replace(/[^a-z]+/g, ".")}@example.co.uk`, type, received,
        due: d.toISOString().slice(0, 10), status: (over?.status ?? status) as Privacy["requests"][0]["status"], evidence: over?.evidence ?? (status === "completed" ? "Export delivered; closed evidence pseudonymised on deletion" : null) };
    };
    const requests = [
      mk("pr1", "Grace White", "erasure", 26, "in_progress"), mk("pr2", "Jack Hughes", "export", 6, "received"),
      mk("pr3", "Ciara Lynch", "access", 50, "completed"), mk("pr4", "Ben Walker", "rectification", 80, "completed"),
    ];
    return {
      requests: requests.filter((x) => inRange(x.received, range) || x.status === "received" || x.status === "in_progress"),
      kpis: [
        kpi("req", "Requests received", range, (r) => requests.filter((x) => inRange(x.received, r)).length),
        { key: "due", label: "Due within 7 days", value: requests.filter((x) => x.status !== "completed" && x.due <= addDays(today(), 7)).length, previous: null, format: "int" },
        { key: "bg", label: "Break-glass grants (all time, demo)", value: this.auditLog.filter((a) => a.action === "break_glass.grant").length, previous: null, format: "int" },
      ],
      incidents: [{ id: "i1", title: "No incidents recorded", discovered: "—", icoDue: "72h clock starts on discovery", status: "none", risk: "—" }],
      retention: [
        { data: "Sitter links & reports", keep: "90 days after expiry", action: "Purge" },
        { data: "QR scan events (hashed)", keep: "180 days", action: "Purge" },
        { data: "Waitlist", keep: "Until launch + 6 months", action: "Delete or re-consent" },
        { data: "Audit log", keep: "6 years, pseudonymised", action: "Append-only; never edited" },
        { data: "Deleted accounts", keep: "30-day grace, then erase", action: "Storage included" },
      ],
      subprocessors: [
        { name: "Supabase", purpose: "Database, auth, storage", region: "Frankfurt (eu-central-1)", dpa: "On project creation" },
        { name: "RevenueCat", purpose: "Subscriptions", region: "US/EU", dpa: "Pending account" },
        { name: "PostHog", purpose: "Product analytics (consent-gated)", region: "EU (Frankfurt)", dpa: "Pending account" },
        { name: "Sentry", purpose: "Crash reporting, PII scrubbed", region: "EU", dpa: "Pending account" },
        { name: "Resend / FCM", purpose: "Email and push delivery", region: "EU / global", dpa: "Pending" },
      ],
      breakGlassCount: this.auditLog.filter((a) => a.action.startsWith("break_glass")).length,
      breakGlassLog: this.auditLog.filter((a) => a.action.startsWith("break_glass")),
    };
  }
  async updateDataRequest(id: string, status: string, evidence?: string) {
    this.privacyState[id] = { status, evidence }; this.log("privacy.request_update", "data_request", id, evidence ?? null, undefined, status);
  }

  async trust(range: DateRange): Promise<Trust> {
    const eventsOn = (d: string) => d < DATA_START || d > today() ? 0 : Math.round(6 + rng(daySeed(d) + 11)() * 30);
    return {
      kpis: [
        kpi("scans", "Public-link events", range, (r) => sumRange(r, eventsOn)),
        kpi("blocked", "Rate-limit blocks", range, (r) => Math.round(sumRange(r, eventsOn) * 0.04)),
        { key: "links", label: "Active sitter links (current)", value: 7, previous: null, format: "int" },
      ],
      events: bucket(range, eventsOn),
      rules: (this.rulesState ??= [
        { surface: "QR profile (gateway)", limit: "30 requests", window: "per hour / IP hash", enabled: true },
        { surface: "Sitter sheet + photo upload", limit: "60 requests", window: "per hour / link", enabled: true },
        { surface: "Waitlist signup", limit: "5 signups", window: "per hour / IP hash", enabled: true },
        { surface: "Email OTP", limit: "5 codes", window: "per hour / email", enabled: true },
      ]),
      qrAlerts: this.qrAlerts(),
      blocks: [
        { id: "b1", surface: "QR", target: "IP hash 9f2c…", reason: "Scan scraping pattern", at: addDays(today(), -3), active: this.blocksState.b1 ?? true },
        { id: "b2", surface: "Sitter link", target: "Link sl_84…", reason: "Revoked at owner request", at: addDays(today(), -12), active: this.blocksState.b2 ?? true },
      ],
      anomalies: [
        { at: addDays(today(), -3), surface: "QR", detail: "42 scans of one tag in an hour from 3 IP hashes — limiter held, owner notified.", severity: "medium" as const },
        { at: addDays(today(), -18), surface: "Waitlist", detail: "Disposable-email cluster rejected by the gateway.", severity: "low" as const },
      ].filter((a) => inRange(a.at, range)),
    };
  }
  async setBlock(id: string, active: boolean, reason: string) { this.blocksState[id] = active; this.log(active ? "trust.block" : "trust.unblock", "public_link", id, reason); }

  async operations(range: DateRange): Promise<Operations> {
    const integrations = (await this.settings()).integrations;
    return {
      kpis: [
        kpi("jobs", "Job runs", range, (r) => rangeDays(r) * 4),
        kpi("fails", "Failed runs", range, (r) => Math.round(rangeDays(r) * 0.06)),
        { key: "crashes", label: "Crashes", value: 0, previous: null, format: "int", note: "Sentry EU not connected" },
      ],
      jobs: [
        { name: "generate-doses", lastRun: today() + "T03:00:00Z", status: "ok", durationMs: 1840, rows: 312 },
        { name: "generate-reminders", lastRun: today() + "T03:10:00Z", status: "ok", durationMs: 2210, rows: 428 },
        { name: "send-reminders", lastRun: today() + "T08:00:00Z", status: "ok", durationMs: 6400, rows: 96 },
        { name: "generate-trip-tasks", lastRun: addDays(today(), -1) + "T03:20:00Z", status: "failed", durationMs: 900, rows: 0 },
      ],
      webhooks: (await this.subscriptions(range)).webhookEvents,
      backups: [
        { at: today() + "T02:00:00Z", kind: "Daily (Supabase Pro, once live)", status: "demo record", restoreTested: addDays(today(), -38) },
        { at: addDays(today(), -1) + "T02:00:00Z", kind: "Daily", status: "demo record", restoreTested: null },
      ],
      versions: [
        { version: "0.9.2", platform: "iOS / Android", users: 51, share: 80, released: addDays(today(), -9) },
        { version: "0.9.1", platform: "iOS / Android", users: 10, share: 16, released: addDays(today(), -30) },
        { version: "0.9.0", platform: "Android", users: 3, share: 4, released: addDays(today(), -55) },
      ],
      usage: [
        { label: "Database", used: "—", limit: "8 GB (Pro)", pct: 0 },
        { label: "Storage (photos/documents)", used: "—", limit: "100 GB", pct: 0 },
        { label: "Edge Function invocations", used: "—", limit: "2M/mo", pct: 0 },
      ],
      integrations,
      crashes: { connected: false, note: "Sentry EU isn't connected, so there are no crash issues to list. This card keeps the prototype's shape without inventing stack traces — issues land here, PII-scrubbed, once the DSN exists.", issues: [] },
      restoreTestScheduled: this.restoreScheduled,
    };
  }

  async audit(range: DateRange): Promise<AuditEntry[]> {
    return this.auditLog.filter((a) => inRange(a.at.slice(0, 10), range) || a.at.slice(0, 10) === today());
  }

  async settings(): Promise<SettingsData> {
    const c = await this.content();
    this.adminsState ??= [
      { id: "ad1", email: "uzair@pawcare.example", name: "Uzair Ali", role: "owner", active: true, mfa: true, lastActive: today() },
      { id: "ad2", email: "vet.reviewer@example.co.uk", name: "Dr Ana Patel (vet reviewer)", role: "content", active: true, mfa: true, lastActive: addDays(today(), -5) },
      { id: "ad3", email: "support@example.co.uk", name: "Future support hire", role: "support", active: false, mfa: false, lastActive: null },
    ];
    const P = (permission: string, s: boolean, ct: boolean, ro: boolean) => ({ permission, owner: true, support: s, content: ct, read_only: ro });
    return {
      admins: this.adminsState,
      permissions: [
        P("See user directory (metadata)", true, false, true), P("Break-glass pet data (reason, ≤4h)", true, false, false),
        P("Account states, safety cases & appeals (trust.manage)", true, false, false), P("Comp Premium", true, false, false),
        P("Change store offering", false, false, false), P("Publish app config", false, true, false),
        P("Edit reference data", false, true, false), P("Approve clinical content (named vet)", false, true, false),
        P("Manage admins", false, false, false), P("Read the whole audit log", false, false, true),
        P("Edit prices — nobody; stores own prices", false, false, false),
      ],
      flags: c.flags, announcements: c.announcements,
      maintenance: { enabled: this.maintenanceState.enabled, message: this.maintenanceState.message, minVersion: this.maintenanceState.minVersion },
      integrations: [
        { name: "Supabase", purpose: "Database, auth (TOTP), storage, Edge Functions", status: "not_connected", detail: "Project not created yet — Frankfurt (eu-central-1) when it is. Demo mode until then." },
        { name: "RevenueCat", purpose: "Store products, entitlements, revenue, refunds", status: "not_connected", detail: "No keys yet. Prices and revenue stay blank rather than invented." },
        { name: "PostHog EU", purpose: "Behaviour analytics, paywall views, retention", status: "not_connected", detail: "Event dictionary is ready; consent-gated, no medical text." },
        { name: "Sentry EU", purpose: "Crashes and errors, PII scrubbed", status: "not_connected", detail: "No DSN yet." },
        { name: "FCM / APNs", purpose: "Reminder push delivery", status: "not_connected", detail: "Needs the real app builds and device tokens." },
        { name: "Resend", purpose: "Opt-in email reminders", status: "not_connected", detail: "Function exists; account and domain pending." },
      ],
    };
  }
  async upsertAdmin(email: string, role: string, active: boolean) {
    await this.settings();
    const existing = this.adminsState!.find((a) => a.email === email);
    if (existing && existing.role === "owner" && !active && this.adminsState!.filter((a) => a.role === "owner" && a.active).length <= 1)
      throw new Error("The last active owner can't be deactivated — the database protects this too.");
    if (existing) { existing.role = role as never; existing.active = active; }
    else this.adminsState!.push({ id: `ad-${++this.counter}`, email, name: email.split("@")[0], role: role as never, active, mfa: false, lastActive: null });
    this.log("admin.upsert", "admin_user", email, null, undefined, `${role}/${active ? "active" : "inactive"}`);
  }
  async usersStats() {
    const U = this.usersData;
    return { households: U.filter((u) => u.householdSize > 1).length,
      sharedPets: U.filter((u) => u.householdSize > 1).reduce((n, u) => n + u.pets, 0),
      iosDevices: U.length, androidDevices: U.reduce((n, u) => n + Math.max(0, u.devices - 1), 0) + 14,
      stalePushTokens: this.staleTokens };
  }
  async grantPremium(userId: string, duration: string, reason: string) {
    const u = this.usersData.find((x) => x.id === userId); if (!u) return;
    u.plan = duration === "Lifetime" ? "lifetime" : "comp"; u.premiumAt = today();
    this.log("entitlement.grant", "user", u.name, reason, undefined, duration);
  }
  async extendTrial(userId: string, days: number, reason: string) {
    const u = this.usersData.find((x) => x.id === userId); if (!u) return;
    if (u.plan === "free") u.plan = "trial";
    this.log("entitlement.trial_extension", "user", u.name, reason, undefined, `+${days} days`);
  }
  async saveOfferConfig(cfg: OfferConfig) {
    if (cfg.trialDays < 0 || cfg.trialDays > 90) throw new Error("Trial length must be 0–90 days.");
    if (cfg.freePetLimit < 1) throw new Error("The free plan covers at least one pet.");
    this.log("offering.config", "offer_config", "paywall", null, JSON.stringify(this.offerState), JSON.stringify(cfg));
    this.offerState = { ...cfg };
  }
  async createPromo(code: string, description: string, expires: string) {
    await this.subscriptions({ start: DATA_START, end: addDays(today(), 1) });
    if (this.promosState!.some((x) => x.code === code.toUpperCase())) throw new Error("That code already exists.");
    this.promosState!.unshift({ code: code.toUpperCase(), description, redemptions: 0, expires, active: true });
    this.log("promo.create", "promo", code.toUpperCase(), description);
  }
  async setPromoActive(code: string, active: boolean) {
    const x = this.promosState?.find((y) => y.code === code); if (x) x.active = active;
    this.log(active ? "promo.resume" : "promo.pause", "promo", code, null);
  }
  async checkPriceSync() {
    this.log("offering.sync_check", "store_product", "all", null);
    return "Checked just now: RevenueCat isn't connected, so there's no live sync to compare against. The prices shown are the planned launch prices (£4.99 / £29.99 / £79.99, € equivalents in Ireland) — they'll be confirmed by the stores once RevenueCat is wired up.";
  }
  async saveAnnouncement(a: Omit<Announcement, "id"> & { id?: string }) {
    const c = await this.content();
    if (a.id) { const x = c.announcements.find((y) => y.id === a.id); if (x) Object.assign(x, a); }
    else c.announcements.unshift({ ...a, id: `an-${++this.counter}` });
    this.log("announcement.save", "announcement", a.title, null);
  }
  async setMaintenance(m: { enabled: boolean; message: string; minVersion: string; forceBelow: string }) {
    this.maintenanceState = { ...m };
    const c = await this.content(); c.maintenance = this.maintenanceState;
    this.log(m.enabled ? "maintenance.on" : "maintenance.update", "app_config", "maintenance", m.message || null, undefined, `min ${m.minVersion} · force below ${m.forceBelow}`);
  }
  async markReferenceChecked(id: string) {
    const items = await this.reference(); const it = items.find((x) => x.id === id); if (!it) return;
    it.checkedOn = today(); it.stale = false;
    it.history.unshift({ at: today(), by: "Uzair (demo)", action: `Re-checked against ${it.source}` });
    this.log("reference.checked", it.kind, it.title, null);
  }
  async cleanPushTokens() { const n = this.staleTokens; this.staleTokens = 0; this.log("messaging.clean_tokens", "devices", `${n} stale tokens`, null); return n; }
  async createCampaign(name: string, audience: string) {
    await this.messaging({ start: DATA_START, end: addDays(today(), 1) });
    this.campaignsState!.unshift({ id: `c-${++this.counter}`, name, status: "draft", audience, approver: null, scheduled: null });
    this.log("campaign.create", "campaign", name, "Draft — needs a named approver before any send");
  }
  async saveRateLimits(rules: Trust["rules"]) { this.rulesState = rules.map((r) => ({ ...r })); this.log("trust.rate_limits", "gateway", "rate limits", null, undefined, rules.map((r) => `${r.surface}: ${r.limit} ${r.window}`).join(" · ")); }
  async scheduleRestoreTest(date: string) { this.restoreScheduled = date; this.log("operations.restore_test_scheduled", "backup", date, null); }
}
