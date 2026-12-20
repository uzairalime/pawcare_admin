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
  Support, Trust, UserDetail, AdminUserRow, UsersStats, Announcement,
  AccountStatusResult, Appeal, DecideAppealInput, DeletionImpact, DeletionRequest,
  ModerationConfig, RefundRequestStatus, SessionRevokeOutcome, RefundsData, SafetyOutcome, SafetyQueue,
  SafetySeverity, SafetyStatus, ScheduleDeletionInput, SetAccountStatusInput,
} from "./types";
import type { AppSettingsData, ConfigVersionRow, SettingsPatch } from "./app-settings";
import type { LegalData, LegalDraftInput, LegalVersion } from "./legal";
import type { VaccineCatalogueInput, VaccineSourceStats } from "./vaccines";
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
  createPromo(code: string, description: string, expires: string): Promise<void>;
  setPromoActive(code: string, active: boolean): Promise<void>;
  checkPriceSync(): Promise<string>;

  content(): Promise<Content>; // help articles, labelled as not in the app yet

  // --- Admin-editable settings and legal documents (0013). One door for
  // every setting: a patch of sections, merged over what's published,
  // validated whole in SQL on draft and on publish. Unknown keys raise, so
  // there's no way to save a control nothing reads — an SOS number, a
  // trial length and a price all bounce off the same wall.
  appSettings(): Promise<AppSettingsData>;
  saveSettings(patch: SettingsPatch, note: string, publish: boolean): Promise<ConfigVersionRow>;
  /** Publishing re-validates, so a pre-0013 draft or a stale one can still
   *  be refused with the offending key named. */
  publishConfig(version: number, reason?: string): Promise<void>;
  rollbackConfig(version: number, reason: string): Promise<void>; // a new version, never a rewrite
  /** Three kill switches only; rollout and country scope resolve in SQL. */
  setFeatureFlag(key: string, enabled: boolean, rollout: number, countries: string[]): Promise<void>;
  saveAnnouncement(a: Omit<Announcement, "id"> & { id?: string }): Promise<void>;

  legal(): Promise<LegalData>;
  saveLegalDraft(input: LegalDraftInput): Promise<LegalVersion>;
  /** SQL refuses without a dated solicitor check. The panel explains the
   *  gate beforehand and doesn't try to route around it. */
  publishLegal(versionId: string): Promise<LegalVersion>;

  reference(): Promise<ReferenceItem[]>;
  transitionReference(id: string, to: ReferenceItem["status"], reviewer?: string): Promise<void>;
  /** Country rules and vaccine rows (0014); refuses a row with no source
   *  link, and symptom guides still need a real vet review instead. */
  markReferenceChecked(id: string): Promise<void>;
  /** Direct vaccine_catalogue write under content.write. New rows land in
   *  draft; an approved or published row is refused in place and only saves
   *  with demoteToDraft set, because RLS won't land it anywhere else. */
  saveVaccineCatalogue(input: VaccineCatalogueInput): Promise<void>;
  /** Aggregates only (admin_vaccine_source_stats): where reminder dates
   *  came from, in range and currently. No pet or record is reachable. */
  vaccineSourceStats(range: DateRange): Promise<VaccineSourceStats>;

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
