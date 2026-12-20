// One interface, two implementations: deterministic demo data (default,
// runs fully before live Supabase exists) and Supabase (anon key + the
// admin's own TOTP-verified JWT — never the service-role key in a browser).
//
// Note what this interface does NOT offer, because the tested schema doesn't:
// no raw pets/medical table reads, no price writes, no audit edits, no
// impersonation. Sensitive pet data exists only behind requestBreakGlass().
import type {
  Analytics, AuditEntry, Content, DateRange, Messaging, Operations, Overview,
  PetSensitive, Privacy, ReferenceItem, Session, SettingsData, Subscriptions,
  Support, Trust, UserDetail, AdminUserRow, UsersStats, OfferConfig, Announcement,
  AccountStatusResult, Appeal, DecideAppealInput, DeletionImpact, DeletionRequest,
  ModerationConfig, RefundRequestStatus, SessionRevokeOutcome, RefundsData, SafetyOutcome, SafetyQueue,
  SafetySeverity, SafetyStatus, ScheduleDeletionInput, SetAccountStatusInput,
} from "./types";
import { DemoRepository } from "./demo/repository";
import { SupabaseRepository } from "./supabase/repository";

export interface AdminRepository {
  readonly mode: "demo" | "supabase";
  signIn(email: string, password: string): Promise<{ needsTotp: boolean; needsEnrolment: boolean }>;
  /** The app's own route in: PawCare accounts have no password by default. */
  requestEmailCode(email: string): Promise<void>;
  verifyEmailCode(email: string, code: string): Promise<{ needsTotp: boolean; needsEnrolment: boolean }>;
  /** First admin sign-in enrols the authenticator right on the login screen. */
  enrolTotp(): Promise<{ factorId: string; qrCode: string; secret: string }>;
  confirmTotpEnrolment(factorId: string, code: string): Promise<Session>;
  verifyTotp(code: string): Promise<Session>;
  demoSession(): Session | null;

  overview(range: DateRange): Promise<Overview>;
  analytics(range: DateRange): Promise<Analytics>;
  users(filters: { q?: string; country?: string; plan?: string; status?: string }): Promise<AdminUserRow[]>;
  user(id: string): Promise<UserDetail | null>;
  /** One pet, a real reason, <=4h, read-only; the grant and every read are audited. */
  requestBreakGlass(petId: string, reason: string, opts?: { ticket?: string; minutes?: number }): Promise<PetSensitive>;
  usersStats(): Promise<UsersStats>;
  grantPremium(userId: string, duration: string, reason: string): Promise<void>;
  extendTrial(userId: string, days: number, reason: string): Promise<void>;
  revokeBreakGlass(grantId: string): Promise<void>;
  // --- Moderation (0007-0010). The old three-argument
  // admin_set_account_status is dropped in 0007, so this is the only door.
  moderationConfig(): Promise<ModerationConfig>;
  /** Five states, always a reason code and a note. When the database says
   *  requires_session_revoke, the implementation calls the session-revocation
   *  Edge Function and reports exactly what happened to the devices. */
  setAccountStatus(input: SetAccountStatusInput): Promise<AccountStatusResult>;
  /** Retry is safe: revoking twice revokes zero. */
  revokeSessions(userId: string): Promise<SessionRevokeOutcome>;
  safetyQueue(): Promise<SafetyQueue>;
  /** Moving a case. It can't close one — closing needs an outcome. */
  updateSafetyCase(id: string, patch: { status?: SafetyStatus; severity?: SafetySeverity;
    assigneeAdminId?: string | null; clearAssignee?: boolean }): Promise<void>;
  resolveSafetyCase(id: string, outcome: SafetyOutcome, note: string): Promise<void>;
  appeals(): Promise<Appeal[]>;
  decideAppeal(input: DecideAppealInput): Promise<SessionRevokeOutcome>;
  deletionImpact(userId: string): Promise<DeletionImpact>;
  /** Scheduled, never instant. SQL checks the typed email again. */
  scheduleDeletion(input: ScheduleDeletionInput): Promise<DeletionRequest>;
  deletionRequests(): Promise<DeletionRequest[]>;
  cancelDeletion(id: string, reason: string): Promise<boolean>;
  /** Ledger, direct requests, reconciliation, notices, summary. Read-only
   *  for money: there's no refund call here because the stores own refunds. */
  refunds(range: DateRange): Promise<RefundsData>;
  updateRefundRequest(id: string, status: RefundRequestStatus,
    actionTaken?: string, refundEventId?: string | null): Promise<void>;
  accountAction(userId: string, action: "force_sign_out"|"resend_otp"|"comp_premium", reason: string): Promise<void>;
  addSupportNote(userId: string, body: string): Promise<void>;

  subscriptions(range: DateRange): Promise<Subscriptions>;
  setProductOffered(productId: string, offered: boolean): Promise<void>;
  revokeGrant(grantId: string, reason: string): Promise<void>;
  replayWebhook(eventId: string): Promise<void>;
  saveOfferConfig(cfg: OfferConfig): Promise<void>;
  createPromo(code: string, description: string, expires: string): Promise<void>;
  setPromoActive(code: string, active: boolean): Promise<void>;
  checkPriceSync(): Promise<string>;

  content(): Promise<Content>;
  saveConfigDraft(values: Record<string, string>, note: string): Promise<void>;
  publishConfig(version: number): Promise<void>;
  rollbackConfig(version: number): Promise<void>; // rollback = new version, never a rewrite
  setFeatureFlag(key: string, enabled: boolean, rollout: number): Promise<void>;
  saveAnnouncement(a: Omit<Announcement, "id"> & { id?: string }): Promise<void>;
  setMaintenance(m: { enabled: boolean; message: string; minVersion: string; forceBelow: string }): Promise<void>;

  reference(): Promise<ReferenceItem[]>;
  transitionReference(id: string, to: ReferenceItem["status"], reviewer?: string): Promise<void>;
  markReferenceChecked(id: string): Promise<void>;

  support(range: DateRange): Promise<Support>;
  updateTicket(id: string, patch: { status?: string; priority?: string; note?: string }): Promise<void>;
  logExport(what: string): Promise<void>;

  messaging(range: DateRange): Promise<Messaging>;
  cleanPushTokens(): Promise<number>;
  createCampaign(name: string, audience: string): Promise<void>;
  privacy(range: DateRange): Promise<Privacy>;
  updateDataRequest(id: string, status: string, evidence?: string): Promise<void>;

  trust(range: DateRange): Promise<Trust>;
  setBlock(id: string, active: boolean, reason: string): Promise<void>;
  saveRateLimits(rules: Trust["rules"]): Promise<void>;

  operations(range: DateRange): Promise<Operations>;
  scheduleRestoreTest(date: string): Promise<void>;
  audit(range: DateRange): Promise<AuditEntry[]>; // append-only; no update/delete exists
  settings(): Promise<SettingsData>;
  upsertAdmin(email: string, role: string, active: boolean): Promise<void>;
}

export function isDemoMode(): boolean {
  if (process.env.NEXT_PUBLIC_ADMIN_DEMO_MODE === "true") return true;
  return !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
}

let instance: AdminRepository | null = null;
export function repo(): AdminRepository {
  if (!instance) instance = isDemoMode() ? new DemoRepository() : new SupabaseRepository();
  return instance;
}
