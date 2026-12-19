// PawCare Admin — database types, generated from the v3.2 schema catalogue.
// Regenerate after schema changes (see functions/README.md); don't hand-edit
// columns, or the panel and the database will start telling different stories.
//
// The admin client uses the anon key plus the admin's own JWT. It never
// holds the service-role key: roles, break-glass and audit are enforced by
// RLS and RPCs in Postgres, and the UI only reflects them.

export type AdminRole = 'owner' | 'support' | 'content' | 'read_only';
export type DateRange = { start: string; end: string }; // half-open [start, end)

export interface AdminUsers {
  user_id: string;
  email: string;
  display_name: string | null;
  role: AdminRole;
  is_active: boolean;
  mfa_enrolled_at: string | null;
  invited_by: string | null;
  last_active_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminRolePermissions {
  role: AdminRole;
  permission: string;
}

export interface AuditLog {
  id: string;
  actor_admin_id: string | null;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  reason: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip_hash: string | null;
  created_at: string;
}

export interface SupportTickets {
  id: string;
  user_id: string | null;
  pet_id: string | null;
  kind: string;
  channel: string;
  external_id: string | null;
  subject: string;
  body: string | null;
  status: string;
  priority: string;
  assigned_admin_id: string | null;
  app_version: string | null;
  platform: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

export interface SupportNotes {
  id: string;
  user_id: string;
  ticket_id: string | null;
  author_admin_id: string;
  body: string;
  created_at: string;
}

export interface UserTags {
  user_id: string;
  tag: string;
  added_by: string | null;
  created_at: string;
}

export interface BreakGlassGrants {
  id: string;
  admin_id: string;
  subject_user_id: string;
  pet_id: string;
  ticket_id: string | null;
  reason: string;
  granted_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
  user_notified_at: string | null;
}

export interface AppConfigVersions {
  id: string;
  version: number;
  status: string;
  config: Record<string, unknown>;
  change_note: string;
  rolled_back_from: number | null;
  created_by: string | null;
  published_by: string | null;
  created_at: string;
  published_at: string | null;
}

export interface FeatureFlags {
  key: string;
  description: string;
  enabled: boolean;
  rollout_percent: number;
  country_codes: string[];
  min_app_version: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface Announcements {
  id: string;
  title: string;
  body: string;
  severity: string;
  country_codes: string[];
  min_app_version: string | null;
  max_app_version: string | null;
  link_url: string | null;
  status: string;
  starts_at: string;
  ends_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface HelpArticles {
  id: string;
  slug: string;
  locale: string;
  title: string;
  body: string;
  category: string | null;
  sort_order: number;
  status: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContentStrings {
  key: string;
  locale: string;
  value: string;
  status: string;
  updated_by: string | null;
  updated_at: string;
}

export interface ReferenceReviews {
  id: string;
  entity_type: string;
  entity_id: string;
  from_status: string | null;
  to_status: string;
  reviewer_admin_id: string | null;
  reviewer_name: string | null;
  notes: string | null;
  created_at: string;
}

export interface EntitlementGrants {
  id: string;
  user_id: string;
  entitlement_id: string;
  source: string;
  reason: string;
  starts_at: string;
  expires_at: string | null;
  granted_by: string | null;
  revenuecat_promotional_id: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
  revoke_reason: string | null;
  created_at: string;
}

export interface StoreProducts {
  store: string;
  product_id: string;
  storefront: string;
  entitlement_id: string;
  display_name: string | null;
  period: string | null;
  price_amount: number | null;
  price_currency: string | null;
  trial_days: number | null;
  is_offered: boolean;
  revenuecat_offering: string | null;
  synced_at: string;
}

export interface WebhookEvents {
  id: string;
  provider: string;
  event_id: string;
  event_type: string;
  app_user_id: string | null;
  user_id: string | null;
  payload: Record<string, unknown>;
  status: string;
  error: string | null;
  attempt_count: number;
  received_at: string;
  processed_at: string | null;
}

export interface DataRequests {
  id: string;
  user_id: string | null;
  email: string | null;
  request_type: string;
  status: string;
  received_at: string;
  due_at: string;
  extended_due_at: string | null;
  extension_reason: string | null;
  identity_verified_at: string | null;
  handled_by: string | null;
  completed_at: string | null;
  evidence: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface PrivacyIncidents {
  id: string;
  title: string;
  severity: string;
  status: string;
  detected_at: string;
  ico_due_at: string;
  ico_reported_at: string | null;
  users_notified_at: string | null;
  description: string | null;
  runbook_notes: string | null;
  handled_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface RetentionRules {
  key: string;
  description: string;
  retain_days: number | null;
  action: string;
  last_run_at: string | null;
  updated_at: string;
}

export interface SubProcessors {
  key: string;
  name: string;
  purpose: string;
  region: string;
  dpa_signed_on: string | null;
  privacy_url: string | null;
  is_active: boolean;
  updated_at: string;
}

export interface ReminderDeliveries {
  id: string;
  reminder_id: string | null;
  user_id: string;
  device_id: string | null;
  source_type: string | null;
  channel: string;
  attempt: number;
  status: string;
  provider: string;
  provider_message_id: string | null;
  error_code: string | null;
  attempted_at: string;
}

export interface MessageTemplates {
  key: string;
  locale: string;
  kind: string;
  title: string;
  body: string;
  status: string;
  updated_by: string | null;
  updated_at: string;
}

export interface Campaigns {
  id: string;
  name: string;
  channel: string;
  template_key: string | null;
  segment: Record<string, unknown>;
  consent_purpose: string;
  status: string;
  scheduled_at: string | null;
  sent_at: string | null;
  recipient_count: number;
  delivered_count: number;
  failed_count: number;
  created_by: string | null;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface RateLimitRules {
  surface: string;
  max_requests: number;
  window_seconds: number;
  is_enabled: boolean;
  updated_by: string | null;
  updated_at: string;
}

export interface PublicLinkEvents {
  id: string;
  surface: string;
  outcome: string;
  token_hash: string | null;
  ip_hash: string | null;
  pet_id: string | null;
  detail: Record<string, unknown>;
  created_at: string;
}

export interface PublicLinkBlocks {
  id: string;
  surface: string;
  subject_hash: string;
  reason: string;
  blocked_by: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface JobRuns {
  id: string;
  job_name: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  counts: Record<string, unknown>;
  error: string | null;
}

export interface Integrations {
  key: string;
  name: string;
  category: string;
  status: string;
  region: string | null;
  dashboard_url: string | null;
  detail: Record<string, unknown>;
  last_checked_at: string | null;
  last_success_at: string | null;
  updated_at: string;
}

export interface BackupRecords {
  id: string;
  kind: string;
  status: string;
  started_at: string;
  completed_at: string | null;
  size_bytes: number | null;
  recovery_point_at: string | null;
  restored_to: string | null;
  verified_by: string | null;
  notes: string | null;
}

export interface AppReleases {
  platform: string;
  version: string;
  build_number: number | null;
  status: string;
  released_at: string | null;
  notes: string | null;
}

export interface UsageSnapshots {
  id: string;
  captured_at: string;
  database_bytes: number | null;
  storage_bytes: number | null;
  monthly_active_users: number | null;
  edge_invocations: number | null;
  estimated_cost: Record<string, unknown>;
}

export interface AnalyticsEventDictionary {
  event_name: string;
  description: string;
  properties: Record<string, unknown>;
  consent_required: boolean;
  destination: string;
  is_active: boolean;
  updated_at: string;
}

export interface WaitlistSignups {
  id: string;
  email: string;
  country_code: string;
  pet_species: string[];
  consent: boolean;
  source: string;
  created_at: string;
}

export interface AdminUserDirectory {
  user_id: string | null;
  email: string | null;
  display_name: string | null;
  phone: string | null;
  country_code: string | null;
  language: string | null;
  timezone: string | null;
  theme: string | null;
  account_status: string | null;
  suspended_at: string | null;
  joined_at: string | null;
  updated_at: string | null;
  active_pets: number | null;
  dogs: number | null;
  cats: number | null;
  shared_pets: number | null;
  last_device_seen_at: string | null;
  devices: number | null;
  premium: boolean | null;
  subscription_status: string | null;
  product_id: string | null;
  tags: string[] | null;
  open_tickets: number | null;
}

export interface AdminPetMetadata {
  pet_id: string | null;
  owner_id: string | null;
  name: string | null;
  species: string | null;
  breed: string | null;
  sex: string | null;
  date_of_birth: string | null;
  gotcha_date: string | null;
  weight_kg: number | null;
  colour: string | null;
  markings: string | null;
  country_code: string | null;
  region_code: string | null;
  status: string | null;
  photo_url: string | null;
  created_at: string | null;
  microchip_masked: string | null;
  chip_register_name: string | null;
  indoor_outdoor: string | null;
  neutered: boolean | null;
  household_size: number | null;
  vaccines: number | null;
  next_vaccine_due: string | null;
  active_medications: number | null;
  documents: number | null;
  photos: number | null;
  next_appointment_at: string | null;
  upcoming_trips: number | null;
  qr_lost_mode: boolean | null;
  qr_enabled: boolean | null;
  active_sitter_links: number | null;
  has_doctor: boolean | null;
}

export interface AdminHouseholds {
  pet_id: string | null;
  user_id: string | null;
  role: string | null;
  display_name: string | null;
  email: string | null;
  invite_status: string | null;
  invited_at: string | null;
}

export interface AdminDevices {
  id: string | null;
  user_id: string | null;
  platform: string | null;
  app_version: string | null;
  last_seen_at: string | null;
  created_at: string | null;
  has_push_token: boolean | null;
}

export interface AdminSubscribers {
  id: string | null;
  user_id: string | null;
  email: string | null;
  country_code: string | null;
  store: string | null;
  product_id: string | null;
  entitlement_id: string | null;
  status: string | null;
  is_lifetime: boolean | null;
  current_period_end: string | null;
  will_renew: boolean | null;
  billing_issue_at: string | null;
  grace_period_end: string | null;
  refunded_at: string | null;
  price_amount: number | null;
  price_currency: string | null;
  environment: string | null;
  last_synced_at: string | null;
  original_transaction_id: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface AdminReferenceStaleness {
  entity_type: string | null;
  entity_id: string | null;
  label: string | null;
  checked_on: string | null;
  days_since_checked: number | null;
  review_status: string | null;
  source_url: string | null;
}

export interface AdminAppVersions {
  platform: string | null;
  app_version: string | null;
  devices: number | null;
  users: number | null;
  last_seen_at: string | null;
}


// Stats RPCs all take the panel's one global date filter. Operational truth
// comes from Postgres; behaviour (true DAU, retention, paywall views) comes
// from PostHog EU, and revenue from RevenueCat. Don't merge them silently.
export interface AdminStatsRpcs {
  admin_stats_overview: (r: DateRange) => Promise<Record<string, unknown>>;
  admin_active_users: (r: DateRange & { granularity: 'day' | 'week' | 'month' }) =>
    Promise<{ bucket: string; care_active_users: number; signups: number; care_actions: number }[]>;
  admin_activation_funnel: (r: DateRange) => Promise<Record<string, unknown>>;
  admin_subscription_stats: (r: DateRange) => Promise<Record<string, unknown>>;
  admin_messaging_stats: (r: DateRange) => Promise<Record<string, unknown>>;
  admin_support_stats: (r: DateRange) => Promise<Record<string, unknown>>;
  admin_privacy_stats: (r: DateRange) => Promise<Record<string, unknown>>;
  admin_trust_stats: (r: DateRange) => Promise<Record<string, unknown>>;
  admin_operations_stats: (r: DateRange) => Promise<Record<string, unknown>>;
  admin_content_stats: (r: DateRange) => Promise<Record<string, unknown>>;
}

// Write RPCs. Every one checks a permission in Postgres and audits itself;
// a 42501 from any of these means the UI showed a button it shouldn't have.
export const ADMIN_WRITE_RPCS = [
  'admin_request_break_glass', 'admin_revoke_break_glass', 'admin_get_pet_sensitive',
  'admin_save_config_draft', 'admin_publish_config', 'admin_rollback_config',
  'admin_set_feature_flag', 'admin_transition_reference',
  'admin_grant_entitlement', 'admin_revoke_entitlement', 'admin_set_product_offered',
  'admin_replay_webhook', 'admin_revoke_sitter_link', 'admin_disable_qr',
  'admin_set_account_status', 'admin_log_account_action', 'admin_log_export',
  'admin_upsert_admin',
] as const;
