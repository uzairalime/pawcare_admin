// PawCare admin domain types. These mirror the tested v3.2 schema's admin
// views and RPCs (admin_user_directory, admin_pet_metadata, admin_stats_*,
// break-glass, audit_log...), not the raw mobile tables. Admins have no
// direct access to pets/profiles/medical tables — by design there is no
// type here for a raw pet row, only permission-checked metadata plus the
// time-boxed break-glass payload.

export type AdminRole = "owner" | "support" | "content" | "read_only";
export interface DateRange { start: string; end: string } // half-open [start, end), ISO dates
export type RangePreset = "today"|"7d"|"30d"|"90d"|"this_month"|"monthly"|"yearly"|"all"|"custom";

export interface SeriesPoint { label: string; value: number; secondary?: number }
export interface Kpi { key: string; label: string; value: number; previous: number | null; format: "int"|"pct"|"money"; note?: string }
export interface FunnelStep { label: string; value: number; source: "postgres"|"posthog" }

export interface Overview {
  kpis: Kpi[];
  currentState: { label: string; value: string }[]; // labelled current, never date-filtered
  activeUsers: SeriesPoint[];
  signups: SeriesPoint[];
  funnel: FunnelStep[];
  alerts: { id: string; severity: "high"|"medium"|"low"; title: string; detail: string; href: string }[];
  granularity: "hour"|"day"|"week"|"month";
  /** Prototype headline cards. Revenue is null when RevenueCat isn't connected in live mode. */
  headline: { registered: number; registeredNew: number; pets: number; dogs: number; cats: number;
    premium: number; premiumNew: number; premiumPct: number; revenue: number | null; revenueNote: string };
  activeBy: { daily: SeriesPoint[]; weekly: SeriesPoint[]; monthly: SeriesPoint[] };
  countries: SeriesPoint[];
  waitlist: { total: number; gb: number; ie: number };
}

export interface Analytics {
  funnel: FunnelStep[];
  careFunnel: FunnelStep[];
  featureUsage: SeriesPoint[];      // operational counts from Postgres
  retention: { cohort: string; size: number; weeks: (number|null)[] }[];
  countries: SeriesPoint[];
  eventDictionary: { event: string; description: string; properties: string; pii: string }[];
  posthogConnected: boolean;
  events: EventRow[];
}
export interface EventRow { id: string; at: string; event: string; type: string; user: string; detail: string; platform: string; consent: boolean }
export interface QrAlert { id: string; pet: string; breed: string; species: "dog"|"cat"; owner: string; status: "lost"|"found"|"scanned"; area: string; at: string; scans: number; note: string }

export interface AdminUserRow {
  id: string; name: string; email: string; country: "GB"|"IE"|string;
  pets: number; plan: "free"|"premium"|"lifetime"|"trial"|"comp";
  status: "active"|"suspended"; signedUp: string; lastActive: string;
  devices: number; householdSize: number; tags: string[];
}
export interface PetMetadata {
  id: string; userId: string; name: string; species: "dog"|"cat"; breed: string;
  sex: string; born: string; neutered: boolean; microchipMasked: string;
  counts: { vaccines: number; medications: number; documents: number; photos: number; visits: number; logs: number };
  nextDue: string | null; createdAt: string;
  colour?: string; weightKg?: number | null; gotcha?: string | null;
  recentLogs?: { at: string; kind: string; detail: string }[];
  travel?: string; qrStatus?: string; sitter?: string;
}
/** Only ever returned through break-glass: one pet, a reason, <=4h, audited. */
export interface PetSensitive {
  petId: string; grantId: string; expiresAt: string; microchipFull: string;
  conditions: string[]; allergies: string[];
  medications: { name: string; dose: string; schedule: string; since: string }[];
  doctor: { name: string; clinic: string; phone: string; education?: string; experience?: string } | null;
  documents: { name: string; kind: string; uploaded: string }[];
  photos: number; notes: string;
}
export interface UserDetail {
  user: AdminUserRow; pets: PetMetadata[];
  household: { name: string; email: string; role: string; pets: string[] }[];
  devices: { platform: string; model: string; appVersion: string; lastSeen: string; push: "ok"|"token_error"|"off" }[];
  consents: { kind: string; granted: boolean; at: string; policyVersion: string }[];
  notes: { id: string; author: string; body: string; at: string }[];
  tickets: SupportTicket[];
  activity: SeriesPoint[];
  subscription: { plan: string; store: string; status: string; started: string | null; renews: string | null } | null;
  dataRequests: DataRequest[];
}
export interface UsersStats { households: number; sharedPets: number; iosDevices: number; androidDevices: number; stalePushTokens: number }

export interface StoreProduct {
  id: string; store: "apple"|"google"; productId: string; title: string;
  priceDisplay: string; // synced from the store, read-only here — no write path exists
  period: string; offered: boolean; syncedAt: string;
}
export interface Subscriber {
  userId: string; name: string; email: string; country: string; plan: string;
  store: "apple"|"google"|"comp"; status: "active"|"trial"|"grace"|"billing_issue"|"cancelled_paid"|"refunded"|"lifetime";
  started: string; renews: string | null;
}
export interface Subscriptions {
  kpis: Kpi[]; products: StoreProduct[]; subscribers: Subscriber[];
  grants: { id: string; user: string; kind: "comp"|"promo"|"trial_extension"; reason: string; expires: string; grantedBy: string; active: boolean }[];
  promos: { code: string; description: string; redemptions: number; expires: string; active: boolean }[];
  webhookEvents: { id: string; type: string; at: string; status: "processed"|"failed"|"duplicate"|"queued" }[];
  revenuecatConnected: boolean;
  rules: { freePets: number; remindersFree: boolean; recordsNeverLocked: boolean };
  offer: OfferConfig; refunds: RefundRequest[];
}
export interface OfferConfig { trialDays: number; freePetLimit: number; paywallHeadline: string; paywallSub: string; showLifetime: boolean; annualBestValue: boolean }
export interface RefundRequest { id: string; user: string; userId: string | null; plan: string; amount: string; store: string; reason: string; at: string; status: "pending"|"approved"|"declined" }

export interface ConfigVersion {
  version: number; status: "draft"|"published"|"superseded"; createdAt: string; createdBy: string;
  note: string; values: Record<string, string>;
}
export interface Content {
  config: ConfigVersion[];
  helpArticles: { id: string; title: string; locale: string; status: string; updated: string }[];
  copyKeys: { key: string; en: string; de: string | null }[];
  announcements: Announcement[];
  flags: FeatureFlag[];
  maintenance: { enabled: boolean; message: string; minVersion: string; forceBelow: string };
}
export interface FeatureFlag { key: string; description: string; enabled: boolean; rollout: number; countries: string[]; updated: string }
export interface Announcement { id: string; title: string; body: string; countries: string[]; starts: string; ends: string; status: "scheduled"|"live"|"ended"|"draft" }

export interface ReferenceItem {
  id: string; kind: "country_rule"|"vaccine"|"symptom_guide"; title: string; country: string;
  status: "draft"|"in_review"|"approved"|"published"; source: string; checkedOn: string;
  reviewer: string | null; clinical: boolean; stale: boolean; history: { at: string; by: string; action: string }[];
}

export interface SupportTicket {
  id: string; userId: string | null; user: string; subject: string; body: string;
  status: "open"|"pending"|"resolved"|"closed"; priority: "low"|"normal"|"high"|"urgent";
  kind: string; createdAt: string; appVersion: string; platform: string; tags: string[];
  internalNotes: { author: string; body: string; at: string }[]; // owner can never read these
}
export interface Support {
  tickets: SupportTicket[];
  waitlist: { email: string; country: string; pets: string; at: string }[];
  kpis: Kpi[]; qrAlerts: QrAlert[];
}

export interface Messaging {
  kpis: Kpi[]; deliveries: SeriesPoint[];
  failures: { at: string; channel: "push"|"email"; category: string; error: string; user: string }[];
  templates: { key: string; channel: string; subject: string; updated: string }[];
  campaigns: { id: string; name: string; status: string; audience: string; approver: string | null; scheduled: string | null }[];
  quietHours: { start: string; end: string }; staleTokens: number;
}

export interface DataRequest {
  id: string; user: string; email: string; type: "access"|"erasure"|"rectification"|"export";
  received: string; due: string; // one month, computed by trigger, uneditable
  status: "received"|"in_progress"|"completed"|"rejected"; evidence: string | null;
}
export interface Privacy {
  requests: DataRequest[]; kpis: Kpi[];
  incidents: { id: string; title: string; discovered: string; icoDue: string; status: string; risk: string }[];
  retention: { data: string; keep: string; action: string }[];
  subprocessors: { name: string; purpose: string; region: string; dpa: string }[];
  breakGlassCount: number; breakGlassLog: AuditEntry[];
}

export interface Trust {
  kpis: Kpi[]; events: SeriesPoint[];
  rules: { surface: string; limit: string; window: string; enabled: boolean }[];
  blocks: { id: string; surface: string; target: string; reason: string; at: string; active: boolean }[];
  anomalies: { at: string; surface: string; detail: string; severity: "high"|"medium"|"low" }[];
  abuseReports: AbuseReport[]; qrAlerts: QrAlert[];
}
export interface AbuseReport { id: string; surface: string; target: string; detail: string; at: string; severity: "high"|"medium"|"low"; status: "open"|"resolved" }

export interface AuditEntry {
  id: string; at: string; actor: string; action: string; targetType: string;
  target: string; reason: string | null; before?: string; after?: string;
}
export interface Integration { name: string; purpose: string; status: "connected"|"not_connected"|"degraded"; detail: string; href?: string }
export interface Operations {
  jobs: { name: string; lastRun: string; status: "ok"|"failed"|"running"; durationMs: number; rows: number }[];
  webhooks: Subscriptions["webhookEvents"];
  backups: { at: string; kind: string; status: string; restoreTested: string | null }[];
  versions: { version: string; platform: string; users: number; share: number; released: string }[];
  usage: { label: string; used: string; limit: string; pct: number }[];
  integrations: Integration[];
  kpis: Kpi[];
  crashes: { connected: boolean; note: string; issues: { title: string; events: number; users: number; lastSeen: string }[] };
  restoreTestScheduled: string | null;
}

export interface AdminAccount { id: string; email: string; name: string; role: AdminRole; active: boolean; mfa: boolean; lastActive: string | null }
export interface SettingsData {
  admins: AdminAccount[];
  permissions: { permission: string; owner: boolean; support: boolean; content: boolean; read_only: boolean }[];
  flags: FeatureFlag[]; announcements: Announcement[];
  maintenance: { enabled: boolean; message: string; minVersion: string };
  integrations: Integration[];
}

export interface Session { email: string; name: string; role: AdminRole; demo: boolean; totpVerified: boolean }
