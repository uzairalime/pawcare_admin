// PawCare admin domain types. These mirror the tested v3.2 schema's admin
// views and RPCs (admin_user_directory, admin_pet_metadata, admin_stats_*,
// break-glass, audit_log...), not the raw mobile tables. Admins have no
// direct access to pets/profiles/medical tables — by design there is no
// type here for a raw pet row, only permission-checked metadata plus the
// time-boxed break-glass payload.

import type { PetVaccineRecord, VaccineCatalogueFields } from "./vaccines";

export type AdminRole = "owner" | "support" | "content" | "read_only";
export interface DateRange { start: string; end: string } // half-open [start, end), ISO dates
export type RangePreset = "today"|"7d"|"30d"|"90d"|"this_month"|"monthly"|"yearly"|"all"|"custom";

export interface SeriesPoint { label: string; value: number; secondary?: number }
export interface Kpi { key: string; label: string; value: number; previous: number | null; format: "int"|"pct"|"money"; note?: string; currency?: string }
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
    premium: number; premiumNew: number; premiumPct: number; revenue: { currency: string; amount: number }[] | null; revenueNote: string };
  activeBy: { daily: SeriesPoint[]; weekly: SeriesPoint[]; monthly: SeriesPoint[] };
  countries: SeriesPoint[];
  waitlist: { total: number; byCountry: SeriesPoint[] };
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
  status: AccountStatus; signedUp: string; lastActive: string;
  devices: number; householdSize: number; tags: string[];
  // 0007 state columns. statusNote is trust readers only and null otherwise.
  statusReasonCode?: string | null; statusChangedAt?: string | null;
  statusUntil?: string | null; restrictionScope?: RestrictionScope | null;
  statusNote?: string | null;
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
  /** Read-only, like everything here: where each reminder date came from. */
  vaccines?: PetVaccineRecord[];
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
  offer: OfferConfig;
}
/** What the paywall currently offers, read from the published config for
 *  display. Editing happens in App Settings through admin_save_settings();
 *  prices and trial length aren't here at all, because Apple and Google
 *  own both and a box in this panel would be decoration. */
export interface OfferConfig {
  freePetLimit: number; freeOtherPeopleLimit: number; premiumStoreLive: boolean;
  paywallHeadline: string; paywallSub: string;
  showLifetime: boolean; annualBestValue: boolean;
}

/** Help articles only. The app doesn't fetch them yet, and the screen says
 *  so; copy keys are gone entirely, because paywall copy lives in the
 *  published config and a second copy system is how drift starts. */
export interface Content {
  helpArticles: { id: string; title: string; locale: string; status: string; updated: string }[];
}
/** One of the three kill switches a trigger actually reads. */
export interface FeatureFlag { key: string; description: string; enabled: boolean; rollout: number; countries: string[]; updated: string }
/** announcements, as the table holds it. `scheduled` can exist in the
 *  database but get_active_announcements() never serves it, so the editor
 *  publishes with a window instead. */
export interface Announcement {
  id: string; title: string; body: string; severity: "info"|"warning"|"critical";
  countries: string[]; minAppVersion: string | null; maxAppVersion: string | null;
  linkUrl: string | null; starts: string; ends: string;
  status: "draft"|"scheduled"|"published"|"archived";
}

export interface ReferenceItem {
  id: string; kind: "country_rule"|"vaccine"|"symptom_guide"; title: string; country: string;
  status: "draft"|"in_review"|"approved"|"published"; source: string; checkedOn: string;
  reviewer: string | null; clinical: boolean; stale: boolean; history: { at: string; by: string; action: string }[];
  /** The real source link, when one has been checked. Empty source and
   *  checkedOn mean nobody has — the panel says so rather than filling in. */
  sourceUrl?: string | null;
  /** Editable catalogue fields; present on vaccine rows only. */
  vaccine?: VaccineCatalogueFields;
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
  /** Typed, because the RPC wants numbers and guessing at free text could
   *  quietly change a real window. `otp` never appears here. */
  rules: { surface: string; maxRequests: number; windowSeconds: number; enabled: boolean }[];
  blocks: { id: string; surface: string; target: string; reason: string; at: string; active: boolean }[];
  anomalies: { at: string; surface: string; detail: string; severity: "high"|"medium"|"low" }[];
  qrAlerts: QrAlert[];
}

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
  integrations: Integration[];
}

export interface Session { email: string; name: string; role: AdminRole; demo: boolean; totpVerified: boolean }

// ---------------------------------------------------------------------------
// Moderation & refunds (migrations 0007-0010; contract in
// pawcare/docs/moderation-refunds-contract.md). Nothing is live yet, so the
// Supabase implementation builds against the documented views and RPCs and
// demo mode carries sample data for every screen.
export type AccountStatus = "active"|"secured"|"restricted"|"suspended"|"terminated";
export type RestrictionScope = "links"|"invites"|"both";
export type ReasonCode = "suspected_compromise"|"link_abuse"|"finder_scam"|"payment_fraud"|
  "chargeback"|"security_attack"|"illegal_content"|"terms_breach"|"household_dispute"|
  "user_request"|"mistake_reversed";

export interface ModerationConfig {
  goodwillRefundDays: number; suspensionDefaultDays: number; suspensionReviewDays: number;
  finderMessageMode: "label"|"hold"; fraudRecordMonths: number;
  ownerDeleteDispute: "transfer_first"|"owner_wins"; appealWindowMonths: number;
  appealDecisionWorkingDays: number; exportWindowDays: number; deletionSoftDays: number;
  coolingOffDays: number; refundDeadlineDays: number;
  /** false when moderation_config() isn't reachable yet and these are the contract defaults. */
  fromDatabase: boolean;
}

/**
 * One state change. `note` is internal and never leaves the database;
 * `userFacingFacts` is what the enforcement email says happened, in
 * observable terms. It travels as p_user_facing_facts (0012), lives only
 * in the outbox payload, and beats the template's generic floor for the
 * reason code. Leaving it out is honest too: the floor still sends.
 */
export interface SetAccountStatusInput {
  userId: string; status: AccountStatus; reasonCode: ReasonCode; note: string;
  userFacingFacts?: string; restrictionScope?: RestrictionScope | null;
  durationDays?: number | null; until?: string | null; openEnded?: boolean;
}
export interface SessionRevokeOutcome {
  state: "not_needed"|"done"|"not_deployed"|"failed"; detail: string;
}
export interface AccountStatusResult {
  status: AccountStatus; restrictionScope: RestrictionScope | null;
  statusUntil: string | null; auditId: string | null; emailQueued: boolean;
  requiresSessionRevoke: boolean; sessionRevoke: SessionRevokeOutcome;
  factsDelivered: boolean;
}

export type SafetyCaseType = "link_message"|"account"|"household"|"system_signal";
export type SafetySeverity = "low"|"medium"|"high"|"critical";
export type SafetyStatus = "new"|"acknowledged"|"in_review"|"action_taken"|"no_violation"|"escalated";
export type SafetyOutcome = "no_violation"|"link_paused"|"sender_blocked"|"member_removed"|
  "account_restricted"|"account_suspended"|"account_terminated"|"content_removed"|
  "referred_authorities"|"duplicate"|"other";
export interface SafetyCase {
  id: string; caseType: SafetyCaseType; severity: SafetySeverity; status: SafetyStatus;
  source: string; targetType: string; targetId: string | null;
  petId: string | null; petName: string | null; petSpecies: string | null;
  subjectUserId: string | null; subjectEmail: string | null; subjectName: string | null;
  subjectStatus: AccountStatus | null; reporterUserId: string | null; reporterEmail: string | null;
  subjectHash: string | null; detail: string; evidence: Record<string, unknown>;
  outcome: SafetyOutcome | null; outcomeNote: string | null; assigneeAdminId: string | null;
  createdAt: string; updatedAt: string; acknowledgedAt: string | null; resolvedAt: string | null;
  /** False for every link_message case: the attached account is usually the victim. */
  canDeleteSubject: boolean; isAnomaly: boolean;
}
export interface SafetyQueue { cases: SafetyCase[]; admins: { id: string; name: string; email: string }[]; meId: string | null }

export interface Appeal {
  id: string; userId: string; userEmail: string; displayName: string;
  currentStatus: AccountStatus; currentScope: RestrictionScope | null; currentUntil: string | null;
  snapshot: Record<string, unknown>; message: string; submittedAt: string;
  decisionDueAt: string; isOverdue: boolean; decidedAt: string | null;
  decidedBy: string | null; outcome: "upheld"|"overturned"|"reduced"|null;
  decisionReasons: string | null; status: "pending"|"decided";
}
export interface DecideAppealInput {
  appealId: string; userId: string; outcome: "upheld"|"overturned"|"reduced"; reasons: string;
  newStatus?: "active"|"restricted"|"suspended" | null;
  restrictionScope?: RestrictionScope | null; until?: string | null;
}

export interface DeletionImpactPet {
  petId: string; name: string; species: string; status: string;
  householdMembers: { userId: string; role: string; displayName: string; email: string; accountStatus: string }[];
  transferCandidates: string[];
  records: { vaccines: number; medications: number; doses: number; documents: number; photos: number; vetVisits: number };
  qrEnabled: boolean; activeSitterLinks: number;
}
export interface DeletionImpact {
  user: { id: string; email: string; displayName: string; accountStatus: AccountStatus; createdAt: string };
  pets: DeletionImpactPet[];
  sharedPets: { petId: string; name: string; role: string; ownerId: string }[];
  subscription: { store: string; productId: string; status: string; currentPeriodEnd: string | null;
    willRenew: boolean; isLifetime: boolean; storeKeepsBilling: boolean } | null;
  activeLinks: { qr: number; sitter: number };
  openCases: number; openAppeals: number; ownerDeleteDispute: string;
}
export interface ScheduleDeletionInput {
  userId: string; reasonCode: ReasonCode; note: string; userFacingFacts?: string;
  typedConfirmation: string; safetyCaseId?: string | null;
  transferChoices: Record<string, "transfer"|"delete">;
}
export interface DeletionRequest {
  id: string; subjectUserId: string; userEmail: string | null; displayName: string | null;
  accountStatus: AccountStatus | null; requestedBy: "self"|"admin"|"termination";
  reasonCode: string; note: string | null; safetyCaseId: string | null;
  requestedAt: string; scheduledFor: string; hardDeleteBy: string | null; exportUntil: string;
  status: "scheduled"|"export_window"|"completed"|"cancelled";
  transferChoices: Record<string, string>; claimedAt: string | null;
  attempts: number; lastError: string | null; completedAt: string | null; cancelledAt: string | null;
  impact: DeletionImpact | null;
  offers: { id: string; petId: string; petName: string | null; toUserId: string; toEmail: string | null;
    status: "offered"|"accepted"|"declined"|"expired"; expiresAt: string; executedAt: string | null }[];
  /** Only set on the value scheduleDeletion returns, never stored. */
  factsDelivered?: boolean; sessionRevoke?: SessionRevokeOutcome;
}

export type RefundRequestStatus = "new"|"in_progress"|"sent_to_store"|"refunded"|"closed_no_refund";
export interface RefundEvent {
  id: string; userId: string | null; ownerName: string | null; ownerEmail: string | null;
  countryCode: string | null; store: string; productId: string | null; isLifetime: boolean;
  subscriptionStatus: string | null; refundedAt: string; amount: number | null;
  currency: string | null; environment: string | null; originalTransactionId: string | null;
  webhookEventType: string | null; eventKind: "refund"|"chargeback"|"revoke";
  initiatedBy: string; isLatestPeriod: boolean | null; entitlementState: string; isChargeback: boolean;
}
export interface RefundCase {
  id: string; userId: string; userEmail: string | null; displayName: string | null;
  countryCode: string | null; accountStatus: AccountStatus | null; store: string | null;
  plan: string | null; kind: string; message: string; purchaseAt: string | null;
  receivedAt: string; statutoryWindowEnds: string | null; refundDueBy: string | null;
  isOverdue: boolean; withinStatutoryWindow: boolean; status: RefundRequestStatus;
  actionTaken: string | null; subscriptionId: string | null; refundEventId: string | null;
  handledBy: string | null; updatedAt: string; closedAt: string | null;
}
export interface RefundFlag {
  flag: string; severity: string; userId: string | null; userEmail: string | null;
  subscriptionId: string | null; refundEventId: string | null; refundRequestId: string | null;
  store: string | null; amount: number | null; currency: string | null; eventAt: string | null;
  detail: Record<string, unknown>;
}
export interface NoticeLogRow {
  id: string; userId: string | null; userEmail: string | null; templateKey: string;
  status: string; provider: string | null; providerMessageId: string | null;
  error: string | null; at: string;
}
export interface RefundSummary {
  byCurrency: { currency: string | null; store: string; eventKind: string; events: number; amount: number | null }[];
  requests: Record<string, number>; requestsByKind: Record<string, number>;
  overdueRequests: number; goodwillRefundDays: number;
}
export interface RefundsData {
  events: RefundEvent[]; requests: RefundCase[]; reconciliation: RefundFlag[];
  notices: NoticeLogRow[]; summary: RefundSummary;
}
