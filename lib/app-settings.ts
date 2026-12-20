// The admin-editable settings contract (migration 0013; the shared contract
// lives in pawcare/docs/admin-settings-contract.md), in one place the screens
// and both repositories read. SQL is still the authority —
// validate_app_config() runs on draft and on publish, and
// admin_save_settings() refuses unknown sections and keys — so the checks
// here mirror it to catch a mistake beside the box that made it, not to
// replace it. Demo mode runs these same checks, or demo would teach the
// owner things live won't do.
//
// Deliberately absent, because nothing reads them or somebody else owns
// them: an SOS number (SOS is the owner's own clinic, on their phone),
// store prices and trial length (Apple and Google), OTP limits (Supabase
// Auth), credentials, and reminders_free / records_never_locked as editable
// keys — the validator pins both promises to true.
import { allCountryCodes } from "./global";
import type { Announcement, AuditEntry, FeatureFlag } from "./types";

export type SettingValue = string | number | boolean | string[] | number[] | null;

export interface AppConfig {
  contact: {
    support_email: string | null; privacy_email: string | null;
    support_hours: string | null; website: string | null;
    company_name: string | null; company_address: string | null;
  };
  legal: {
    privacy_url: string | null; terms_url: string | null;
    refund_url: string | null; eu_representative: string | null;
  };
  app: {
    maintenance_mode: boolean; maintenance_message: string | null;
    min_supported_version: string; force_update_below: string | null;
    launch_countries: string[];
  };
  paywall: {
    free_pet_limit: number; free_other_people_limit: number;
    premium_store_live: boolean; headline: string; sub_copy: string;
    show_lifetime: boolean; annual_best_value: boolean;
    /** Not settings. SQL refuses a config that weakens either one. */
    reminders_free: boolean; records_never_locked: boolean;
  };
  links: {
    public_base_url: string | null; invite_expiry_days: number;
    sitter_default_days: number; sitter_max_days: number;
  };
  reminders: {
    morning_time: string; vaccine_lead_days: number[];
    vaccine_overdue_followup_days: number; appointment_lead_hours: number[];
    insurance_renewal_lead_days: number[]; refill_lead_days: number[];
    trip_window_close_warn_hours: number;
  };
  moderation: {
    goodwill_refund_days: number; suspension_default_days: number;
    suspension_review_days: number; finder_message_mode: "label" | "hold";
    fraud_record_months: number;
    owner_delete_dispute: "transfer_first" | "owner_wins";
    appeal_window_months: number; appeal_decision_working_days: number;
    export_window_days: number; deletion_soft_days: number;
    cooling_off_days: number; refund_deadline_days: number;
  };
}
export type ConfigSection = keyof AppConfig;

/** Sections of keys, exactly what admin_save_settings(p_patch) accepts. */
export type SettingsPatch = Partial<Record<ConfigSection, Record<string, SettingValue>>>;

/** The allowlist in admin_save_settings(), restated so demo refuses the
 *  same keys live does — `sos`, `trial_days`, `planned_prices_note` and
 *  any typo included. */
export const ALLOWED_SETTINGS: Record<ConfigSection, string[]> = {
  contact: ["support_email", "privacy_email", "support_hours", "website", "company_name", "company_address"],
  legal: ["privacy_url", "terms_url", "refund_url", "eu_representative"],
  app: ["maintenance_mode", "maintenance_message", "min_supported_version", "force_update_below", "launch_countries"],
  paywall: ["free_pet_limit", "free_other_people_limit", "premium_store_live", "headline", "sub_copy", "show_lifetime", "annual_best_value"],
  links: ["public_base_url", "invite_expiry_days", "sitter_default_days", "sitter_max_days"],
  reminders: ["morning_time", "vaccine_lead_days", "vaccine_overdue_followup_days", "appointment_lead_hours", "insurance_renewal_lead_days", "refill_lead_days", "trip_window_close_warn_hours"],
  moderation: ["goodwill_refund_days", "suspension_default_days", "suspension_review_days", "finder_message_mode", "fraud_record_months", "owner_delete_dispute", "appeal_window_months", "appeal_decision_working_days", "export_window_days", "deletion_soft_days", "cooling_off_days", "refund_deadline_days"],
};

/** settings_config_defaults() + moderation_config_defaults(), plus the
 *  honest pre-launch nulls. get_app_config() merges defaults when it
 *  serves, so an old stored version still reads complete here too. */
export const CONFIG_DEFAULTS: AppConfig = {
  contact: { support_email: null, privacy_email: null, support_hours: null, website: null, company_name: null, company_address: null },
  legal: { privacy_url: null, terms_url: null, refund_url: null, eu_representative: null },
  app: { maintenance_mode: false, maintenance_message: null, min_supported_version: "1.0.0", force_update_below: null, launch_countries: ["GB", "IE"] },
  paywall: {
    free_pet_limit: 2, free_other_people_limit: 1, premium_store_live: false,
    headline: "Reminders stay free. Premium is everyone else.",
    sub_copy: "Free already covers the whole record and every reminder. Premium opens the household and the packs around it.",
    show_lifetime: true, annual_best_value: true,
    reminders_free: true, records_never_locked: true,
  },
  links: { public_base_url: null, invite_expiry_days: 0, sitter_default_days: 7, sitter_max_days: 90 },
  reminders: {
    morning_time: "09:00", vaccine_lead_days: [14, 3, 0], vaccine_overdue_followup_days: 7,
    appointment_lead_hours: [24, 2], insurance_renewal_lead_days: [30, 7],
    refill_lead_days: [3, 0], trip_window_close_warn_hours: 24,
  },
  moderation: {
    goodwill_refund_days: 30, suspension_default_days: 30, suspension_review_days: 7,
    finder_message_mode: "label", fraud_record_months: 12,
    owner_delete_dispute: "transfer_first", appeal_window_months: 6,
    appeal_decision_working_days: 5, export_window_days: 90,
    deletion_soft_days: 30, cooling_off_days: 14, refund_deadline_days: 14,
  },
};

type Raw = Record<string, unknown>;
const rawObj = (v: unknown): Raw =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {};

/** Merge defaults under a stored config, key by key. A present null is a
 *  choice ("not set yet"), not a missing key, so only undefined falls back.
 *  Keys outside the contract (trial_days in old versions) don't survive —
 *  they aren't settings any more, and showing them would imply they are. */
export function normalizeConfig(input: unknown): AppConfig {
  const src = rawObj(input);
  const out = JSON.parse(JSON.stringify(CONFIG_DEFAULTS)) as unknown as Record<string, Raw>;
  for (const section of Object.keys(out)) {
    const given = rawObj(src[section]);
    for (const key of Object.keys(out[section]))
      if (given[key] !== undefined) out[section][key] = given[key];
  }
  return out as unknown as AppConfig;
}
export const cloneConfig = (c: AppConfig): AppConfig => JSON.parse(JSON.stringify(c)) as AppConfig;
export const hasPlaceholder = (v: unknown): boolean =>
  /pawcare\.example/i.test(JSON.stringify(v) ?? "");

export interface ConfigVersionRow {
  version: number; status: "draft" | "published" | "superseded";
  createdAt: string; publishedAt: string | null; createdBy: string;
  note: string; rolledBackFrom: number | null; config: AppConfig;
  /** True for pre-0013 versions: publish re-validates, so a rollback to
   *  one of these gets refused until its placeholders are cleaned. */
  placeholder: boolean;
}

export interface AppSettingsData {
  versions: ConfigVersionRow[];
  flags: FeatureFlag[];
  /** Flag keys in the database that no code reads, if any ever appear. */
  ignoredFlagKeys: string[];
  announcements: Announcement[];
  audit: AuditEntry[];
  auditNote: string | null;
}

/* ---------------------------------------------------------------- fields */

export type FieldKind = "email" | "url" | "text" | "longtext" | "int" | "bool"
  | "version" | "countries" | "time" | "lead" | "choice";

export interface SettingField {
  section: ConfigSection; key: string; label: string; kind: FieldKind;
  /** The SQL bound, in words, shown beside the box. */
  bounds: string;
  /** What changing it does, and to whom. Moderation copy is the contract's. */
  help: string;
  min?: number; max?: number; maxLength?: number;
  nullable?: boolean; unit?: string;
  choices?: [string, string][];
  /** Which tab shows it; legal URLs sit with contact, not the editor. */
  tab: string;
  placeholder?: string;
}

const F = (f: SettingField) => f;

export const SETTING_FIELDS: SettingField[] = [
  // Contact
  F({ section: "contact", key: "support_email", tab: "contact", label: "Support email", kind: "email", nullable: true,
    bounds: "A real address, or empty until one exists",
    help: "Owners see this on the maintenance and refund screens, and enforcement email uses it as reply-to. While it's empty those emails hold in the outbox — that's correct behaviour, not a bug, because mail with nobody to reply to shouldn't send." }),
  F({ section: "contact", key: "privacy_email", tab: "contact", label: "Privacy email", kind: "email", nullable: true,
    bounds: "A real address, or empty",
    help: "Where data requests and privacy questions go. It can be the same inbox as support; naming it separately is what a privacy policy expects." }),
  F({ section: "contact", key: "support_hours", tab: "contact", label: "Support hours", kind: "text", nullable: true, maxLength: 200,
    bounds: "Up to 200 characters, or empty", placeholder: "Monday to Friday, 9am–5pm UK/Ireland time",
    help: "Plain words, as an owner would read them. The app shows this next to the support address so nobody expects a 2am reply." }),
  F({ section: "contact", key: "website", tab: "contact", label: "Website", kind: "url", nullable: true,
    bounds: "An https:// address, or empty",
    help: "Shown in the app's About screen." }),
  F({ section: "contact", key: "company_name", tab: "contact", label: "Legal company name", kind: "text", nullable: true, maxLength: 200,
    bounds: "Up to 200 characters, or empty",
    help: "The registered name, for About and the legal screens. This is one of the values only you can supply — the app says “not set yet” rather than guessing." }),
  F({ section: "contact", key: "company_address", tab: "contact", label: "Company address", kind: "longtext", nullable: true, maxLength: 500,
    bounds: "Up to 500 characters, or empty",
    help: "The registered address for About. Consumer law wants it visible before anyone pays." }),
  F({ section: "legal", key: "eu_representative", tab: "contact", label: "EU representative", kind: "longtext", nullable: true, maxLength: 500,
    bounds: "Up to 500 characters, or empty",
    help: "Article 27 — Irish owners need an EU representative named. This needs advice first; an empty box is honest, an invented name isn't." }),
  F({ section: "legal", key: "terms_url", tab: "contact", label: "Terms — web copy", kind: "url", nullable: true,
    bounds: "An https:// address, or empty until a web copy exists",
    help: "Optional mirror only. The in-app terms come from Legal Documents, which is the source of truth — but enforcement emails link here, so they hold in the outbox while it's empty." }),
  F({ section: "legal", key: "privacy_url", tab: "contact", label: "Privacy policy — web copy", kind: "url", nullable: true,
    bounds: "An https:// address, or empty",
    help: "Optional web mirror of the privacy policy in Legal Documents." }),
  F({ section: "legal", key: "refund_url", tab: "contact", label: "Refund policy — web copy", kind: "url", nullable: true,
    bounds: "An https:// address, or empty",
    help: "Optional web mirror. Google Play wants a written refund policy before launch, and this is where its public copy would live." }),

  // App gate
  F({ section: "app", key: "maintenance_mode", tab: "gate", label: "Maintenance mode", kind: "bool",
    bounds: "Needs a message while it's on",
    help: "Every owner sees your message on next launch, including from a cold start. Their pets' records stay safe, reminders already scheduled still fire, and the clinic number saved on their phone still shows — maintenance never eats a dose." }),
  F({ section: "app", key: "maintenance_message", tab: "gate", label: "Maintenance message", kind: "longtext", nullable: true, maxLength: 500,
    bounds: "Up to 500 characters; required while maintenance is on",
    placeholder: "We're fixing a sync problem — your pets' records are safe and reminders still work.",
    help: "What owners actually read. SQL refuses maintenance without one, because a blank wall at 2am helps nobody." }),
  F({ section: "app", key: "min_supported_version", tab: "gate", label: "Minimum supported version", kind: "version",
    bounds: "Looks like 1.2.0; can't be empty",
    help: "A real floor for released builds: from 1.0.0 on, anything below this stops at an update screen. It deliberately doesn't bite pre-release builds, because the config says 1.0.0 while the app is 0.1.0 and enforcing that today would brick every install with nothing newer to update to. Check Operations → app versions before raising it." }),
  F({ section: "app", key: "force_update_below", tab: "gate", label: "Force update below", kind: "version", nullable: true,
    bounds: "Looks like 1.2.0, or empty for no forced update",
    help: "Builds older than this stop at an update screen, pre-release ones included — this is the switch that always bites. Keep it for a build that's genuinely broken or unsafe, not for tidiness." }),
  F({ section: "app", key: "launch_countries", tab: "gate", label: "Launch countries", kind: "countries",
    bounds: "At least one code from the countries registry",
    help: "This keeps one job since 0015: which countries we're marketing. The picker and tier logic read the registry, and SQL checks these codes against it — marketing a country is a choice, inventing one is not." }),

  // Free tier and paywall
  F({ section: "paywall", key: "free_pet_limit", tab: "paywall", label: "Active pets on free", kind: "int", min: 1, max: 10, unit: "pets",
    bounds: "Whole number, 1 to 10",
    help: "Enforced by a database trigger, so it holds even against a stale app. Lowering it never deletes, hides or locks a pet somebody already has — the trigger only refuses a new active pet, and editing an over-limit pet keeps working." }),
  F({ section: "paywall", key: "free_other_people_limit", tab: "paywall", label: "Other people on free", kind: "int", min: 0, max: 20, unit: "people",
    bounds: "Whole number, 0 to 20",
    help: "Distinct people across every pet an owner owns, pending invites included. The same partner on Milo and Luna counts once, and adding somebody already in the household to another pet is always free. Existing people stay put whatever this says." }),
  F({ section: "paywall", key: "premium_store_live", tab: "paywall", label: "Premium is on sale in the stores", kind: "bool",
    bounds: "Off until Apple and Google can really take money",
    help: "Only turn this on when Apple and Google can really take money. It starts enforcing the household limit immediately, and people it refuses need somewhere to pay." }),
  F({ section: "paywall", key: "headline", tab: "paywall", label: "Paywall headline", kind: "text", maxLength: 120,
    bounds: "Required, up to 120 characters",
    help: "The first line of the Premium screen." }),
  F({ section: "paywall", key: "sub_copy", tab: "paywall", label: "Paywall sub-copy", kind: "longtext", maxLength: 300,
    bounds: "Required, up to 300 characters",
    help: "Don't bake a pet number into this text. The app appends the live limit itself, so the words stay true when the limit moves." }),
  F({ section: "paywall", key: "show_lifetime", tab: "paywall", label: "Show Lifetime", kind: "bool",
    bounds: "On or off",
    help: "Whether the paywall offers the one-time Lifetime plan. Hiding it doesn't touch anybody who already bought it." }),
  F({ section: "paywall", key: "annual_best_value", tab: "paywall", label: "Mark annual as best value", kind: "bool",
    bounds: "On or off",
    help: "The “best value” badge on the annual plan. Only leave it on while the store prices actually make annual the better deal." }),

  // Links
  F({ section: "links", key: "public_base_url", tab: "links", label: "Public link address", kind: "url", nullable: true,
    bounds: "https:// with no trailing slash, or empty",
    help: "Where finder and sitter pages live. Empty means those pages don't exist yet, and the app says the link isn't live rather than copying a fake address or drawing a scannable-looking code." }),
  F({ section: "links", key: "invite_expiry_days", tab: "links", label: "Household invites expire after", kind: "int", min: 0, max: 90, unit: "days",
    bounds: "0 (never) or 1 to 90",
    help: "0 preserves how PawCare has always behaved, so expiry is something you opt into. The deadline is stamped on each invite when it's sent: turning this on doesn't expire invitations already sitting in somebody's inbox." }),
  F({ section: "links", key: "sitter_default_days", tab: "links", label: "Sitter link, default length", kind: "int", min: 1, max: 90, unit: "days",
    bounds: "Whole number, 1 to 90, and no more than the maximum",
    help: "What the sitter form starts on. Owners can still pick another length up to the maximum." }),
  F({ section: "links", key: "sitter_max_days", tab: "links", label: "Sitter link, maximum length", kind: "int", min: 7, max: 365, unit: "days",
    bounds: "Whole number, 7 to 365",
    help: "A trigger refuses new links and date edits past this. Links already running keep the end date they were given — a sitter mid-holiday doesn't lose access because a setting moved." }),

  // Reminders
  F({ section: "reminders", key: "morning_time", tab: "reminders", label: "Morning reminder time", kind: "time",
    bounds: "Looks like 09:00",
    help: "When the day's care reminders land, in the owner's own time zone. Doses keep their own schedule — they're due when they're due." }),
  F({ section: "reminders", key: "vaccine_lead_days", tab: "reminders", label: "Vaccine due — days ahead", kind: "lead", min: 0, max: 60, unit: "days",
    bounds: "1 to 4 leads, each 0 to 60, largest first",
    help: "14, 3, 0 means a fortnight ahead, three days ahead, and on the day. The notification copy is built from these numbers, so it can't promise a fortnight you no longer give." }),
  F({ section: "reminders", key: "vaccine_overdue_followup_days", tab: "reminders", label: "Overdue vaccine nudge after", kind: "int", min: 0, max: 30, unit: "days",
    bounds: "Whole number, 0 to 30 (0 turns it off)",
    help: "One gentle follow-up when a vaccine slips past due. 0 turns the nudge off entirely." }),
  F({ section: "reminders", key: "appointment_lead_hours", tab: "reminders", label: "Vet appointment — hours ahead", kind: "lead", min: 1, max: 168, unit: "hours",
    bounds: "1 to 4 leads, each 1 to 168 hours, largest first",
    help: "24 and 2 is the day before and two hours before. Enough to find the cat carrier, not enough to nag." }),
  F({ section: "reminders", key: "insurance_renewal_lead_days", tab: "reminders", label: "Insurance renewal — days ahead", kind: "lead", min: 0, max: 90, unit: "days",
    bounds: "1 to 4 leads, each 0 to 90, largest first",
    help: "Renewals are worth real notice, because switching insurer takes longer than an afternoon." }),
  F({ section: "reminders", key: "refill_lead_days", tab: "reminders", label: "Medication refill — days ahead", kind: "lead", min: 0, max: 30, unit: "days",
    bounds: "1 to 4 leads, each 0 to 30, largest first",
    help: "Worked out from what's left and how fast it's being used, then warned this far ahead." }),
  F({ section: "reminders", key: "trip_window_close_warn_hours", tab: "reminders", label: "Travel window closing warning", kind: "int", min: 1, max: 168, unit: "hours",
    bounds: "Whole number, 1 to 168 hours",
    help: "How close a certificate or treatment window can get to closing before PawCare says something louder. The windows themselves are law, and they live in Reference Data with named reviewers — not here." }),

  // Trust and safety — consequence copy from the contract, verbatim where
  // it gives it. Bounds encode the law and the approved rules.
  F({ section: "moderation", key: "goodwill_refund_days", tab: "trust", label: "Goodwill refund window", kind: "int", min: 0, max: 180, unit: "days",
    bounds: "Whole number, 0 to 180",
    help: "We help within this many days, no questions. The refund policy promises 30 — changing this without changing the published policy breaks the promise in writing." }),
  F({ section: "moderation", key: "suspension_default_days", tab: "trust", label: "Default suspension", kind: "int", min: 0, max: 90, unit: "days",
    bounds: "0 (open-ended) or 1 to 90",
    help: "0 means open-ended by default. Longer than 90 days is a termination decision, not a bigger suspension, so SQL won't take it. Suspensions already running keep their end date." }),
  F({ section: "moderation", key: "suspension_review_days", tab: "trust", label: "Review suspension", kind: "int", min: 1, max: 30, unit: "days",
    bounds: "Whole number, 1 to 30",
    help: "The one-tap review period. Existing suspensions don't move." }),
  F({ section: "moderation", key: "finder_message_mode", tab: "trust", label: "Suspicious finder messages", kind: "choice",
    bounds: "Label or hold",
    help: "Labelling delivers the message at once with an anti-scam warning. Holding it waits for the owner to release it, and a genuine “I've found your dog” can't usually wait.",
    choices: [["label", "label — deliver now, with a warning"], ["hold", "hold — wait for owner release"]] }),
  F({ section: "moderation", key: "fraud_record_months", tab: "trust", label: "Hashed fraud record kept", kind: "int", min: 1, max: 24, unit: "months",
    bounds: "Whole number, 1 to 24",
    help: "Hash, reason, expiry. Records already written keep their expiry; this only shapes new ones." }),
  F({ section: "moderation", key: "owner_delete_dispute", tab: "trust", label: "When an owner wants everything deleted", kind: "choice",
    bounds: "Transfer first or owner wins",
    help: "Transfer first runs the family offer whenever family exists, so a partner doesn't lose the vaccination history. Applies to deletions scheduled from now on.",
    choices: [["transfer_first", "transfer_first — offer the pet to family first"], ["owner_wins", "owner_wins — the owner's choice stands"]] }),
  F({ section: "moderation", key: "appeal_window_months", tab: "trust", label: "Time to appeal", kind: "int", min: 6, max: 12, unit: "months",
    bounds: "Whole number, 6 to 12 — it can only grow",
    help: "Six months is the approved promise, so this can only grow. Anyone already under a decision keeps the deadline they were given." }),
  F({ section: "moderation", key: "appeal_decision_working_days", tab: "trust", label: "Our appeal promise", kind: "int", min: 1, max: 15, unit: "working days",
    bounds: "Whole number, 1 to 15",
    help: "Our side of the promise. Appeals about decisions already made keep the original promise, even if this changes before they appeal." }),
  F({ section: "moderation", key: "export_window_days", tab: "trust", label: "Export after termination", kind: "int", min: 30, max: 180, unit: "days",
    bounds: "Whole number, 30 to 180",
    help: "Read-only plus export after termination. A person terminated last month keeps their original window — shortening this never shortens theirs." }),
  F({ section: "moderation", key: "deletion_soft_days", tab: "trust", label: "Scheduled deletion delay", kind: "int", min: 7, max: 90, unit: "days",
    bounds: "Whole number, 7 to 90",
    help: "Never instant. A person's own erasure request is still capped inside GDPR's month in code, whatever this says." }),
  F({ section: "moderation", key: "cooling_off_days", tab: "trust", label: "Cooling-off window", kind: "int", min: 14, max: 30, unit: "days",
    bounds: "Whole number, 14 to 30 — 14 is the legal floor",
    help: "14 is statutory, so this can only grow. Requests already received keep their window." }),
  F({ section: "moderation", key: "refund_deadline_days", tab: "trust", label: "Refund due after withdrawal", kind: "int", min: 1, max: 14, unit: "days",
    bounds: "Whole number, 1 to 14 — 14 is the legal deadline",
    help: "14 is the statutory deadline, so this can only shrink." }),
];

export const fieldPath = (f: SettingField) => `${f.section}.${f.key}`;
export const fieldFor = (section: string, key: string) =>
  SETTING_FIELDS.find((f) => f.section === section && f.key === key);

export function configValue(c: AppConfig, section: string, key: string): SettingValue {
  return ((c as unknown as Record<string, Raw>)[section]?.[key] ?? null) as SettingValue;
}
export function withValue(c: AppConfig, section: string, key: string, v: SettingValue): AppConfig {
  const out = cloneConfig(c);
  (out as unknown as Record<string, Raw>)[section][key] = v;
  return out;
}
export const sameValue = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** How a value reads in a diff, an audit row or a history compare. */
export function formatValue(f: SettingField | undefined, v: SettingValue): string {
  if (v == null || v === "") return "Not set yet";
  if (typeof v === "boolean") return v ? "On" : "Off";
  if (Array.isArray(v)) {
    if (!v.length) return "—";
    if (f?.kind === "countries") return (v as string[]).join(" + ");
    return `${(v as number[]).join(", ")}${f?.unit ? ` ${f.unit}` : ""}`;
  }
  if (typeof v === "number") {
    if (f?.key === "invite_expiry_days" && v === 0) return "0 — invites don't expire";
    if (f?.key === "suspension_default_days" && v === 0) return "0 — open-ended";
    if (f?.key === "vaccine_overdue_followup_days" && v === 0) return "0 — off";
    return f?.unit ? `${v} ${f.unit}` : String(v);
  }
  const choice = f?.choices?.find(([x]) => x === v);
  return choice ? choice[1] : String(v);
}

export interface SettingChange {
  field: SettingField; path: string; before: SettingValue; after: SettingValue;
}
/** Every contract key where two configs differ, in screen order. */
export function diffConfigs(before: AppConfig, after: AppConfig): SettingChange[] {
  return SETTING_FIELDS.flatMap((field) => {
    const a = configValue(before, field.section, field.key);
    const b = configValue(after, field.section, field.key);
    return sameValue(a, b) ? [] : [{ field, path: fieldPath(field), before: a, after: b }];
  });
}

/** The warnings worth reading before a publish, derived from the actual
 *  changes rather than printed every time until nobody reads them. */
export function changeWarnings(changes: SettingChange[], next: AppConfig): string[] {
  const out: string[] = [];
  const has = (p: string) => changes.find((c) => c.path === p);
  if (has("app.maintenance_mode")?.after === true)
    out.push(`Maintenance goes on for everyone, with this message: “${next.app.maintenance_message ?? "—"}”. Scheduled reminders still fire and saved clinic numbers still show, but nobody can use the app until you turn it off.`);
  if (has("app.maintenance_mode")?.after === false)
    out.push("Maintenance comes off. Owners get the app back on their next launch.");
  const force = has("app.force_update_below");
  if (force && force.after != null)
    out.push(`Builds below ${String(force.after)} will stop at an update screen. Check Operations → app versions first if you haven't — that tail includes people with doses due tonight.`);
  if (has("paywall.premium_store_live")?.after === true)
    out.push("Premium gets marked as on sale, which starts enforcing the household limit immediately. Only do this when Apple and Google can really take money, because people the limit refuses need somewhere to pay.");
  if (has("paywall.premium_store_live")?.after === false)
    out.push("Premium stops counting as on sale, so the household limit stops being enforced. Nobody loses anything they bought.");
  for (const [path, what] of [["paywall.free_pet_limit", "pet"], ["paywall.free_other_people_limit", "household"]] as const) {
    const c = has(path);
    if (c && typeof c.after === "number" && typeof c.before === "number" && c.after < c.before)
      out.push(`The free ${what} limit goes down. Nothing is deleted, hidden or locked — people over the new limit keep every pet, person and record, and the database only refuses the next new one.`);
  }
  const countries = has("app.launch_countries");
  if (countries) {
    const removed = (countries.before as string[]).filter((x) => !(countries.after as string[]).includes(x));
    if (removed.length)
      out.push(`${removed.join(" and ")} leaves the launch list, so new owners there can't start. Existing accounts and records aren't touched.`);
  }
  if (has("links.public_base_url") && has("links.public_base_url")!.after == null)
    out.push("The public link address gets cleared, so the app will say finder and sitter links aren't live yet instead of sharing an address.");
  else if (has("links.public_base_url"))
    out.push("Finder and sitter links will point at the new address. Make sure those pages really answer there before you publish — a QR tag that 404s is a lost dog who doesn't get home.");
  if (has("contact.support_email") && has("contact.support_email")!.after == null)
    out.push("Support email gets cleared. Enforcement email will hold in the outbox until an address exists again, because it needs somewhere for replies to go.");
  const goodwill = has("moderation.goodwill_refund_days");
  if (goodwill && goodwill.after !== 30)
    out.push(`The goodwill window becomes ${String(goodwill.after)} days while the refund policy still promises 30 in writing. Change the policy in Legal Documents too, or the panel and the promise disagree.`);
  if (changes.some((c) => c.field.section === "moderation"))
    out.push("Trust and safety deadlines don't move backwards. Every suspension, appeal, export window, refund and deletion already running keeps the deadline it was promised; these numbers shape new decisions only.");
  return out;
}

/* ------------------------------------------------------------ validation */

export interface ValidationOptions {
  /** Demo contact values are pawcare.example on purpose and demo never
   *  publishes anywhere real. Bounds stay identical; only the placeholder
   *  refusal is demo-exempt, and the screen says so. */
  demo?: boolean;
}

/** validate_app_config(), mirrored. Returns a message per offending path,
 *  so the screen can put it beside the box instead of at the top. */
export function validateConfig(c: AppConfig, opts: ValidationOptions = {}): Record<string, string> {
  const e: Record<string, string> = {};
  const put = (section: string, key: string, msg: string) => { e[`${section}.${key}`] ??= msg; };

  if (!opts.demo) {
    for (const f of SETTING_FIELDS) {
      const v = configValue(c, f.section, f.key);
      if (typeof v === "string" && /pawcare\.example/i.test(v))
        put(f.section, f.key, "This still carries pawcare.example. Put the real value in, or clear the field — the app says “not set yet” honestly, but it won't show a placeholder as a real address.");
    }
  }

  const email = (section: string, key: string) => {
    const v = configValue(c, section, key);
    if (v != null && (typeof v !== "string" || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)))
      put(section, key, `${section}.${key} must be a real email address, or empty until one exists.`);
  };
  const text = (section: string, key: string, max: number, required = false) => {
    const v = configValue(c, section, key);
    if (v == null) { if (required) put(section, key, `${section}.${key} needs words owners can read.`); return; }
    if (typeof v !== "string" || (required && v.trim().length === 0) || v.length > max)
      put(section, key, `${section}.${key} must be text of at most ${max} characters${required ? ", and it can't be blank" : ""}.`);
  };
  const https = (section: string, key: string, tail = "or empty") => {
    const v = configValue(c, section, key);
    if (v != null && (typeof v !== "string" || !/^https:\/\/[^/\s]+/.test(v)))
      put(section, key, `${section}.${key} must be an https:// address, ${tail}.`);
  };
  const int = (section: string, key: string, min: number, max: number, why?: string) => {
    const v = configValue(c, section, key);
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max)
      put(section, key, `${section}.${key} must be a whole number between ${min} and ${max}${why ? ` — ${why}` : ""}.`);
  };
  const lead = (key: string, min: number, max: number) => {
    const v = configValue(c, "reminders", key);
    if (!Array.isArray(v) || v.length < 1 || v.length > 4) {
      put("reminders", key, `reminders.${key} must be a list of 1 to 4 lead times.`); return;
    }
    if ((v as unknown[]).some((x) => typeof x !== "number" || !Number.isInteger(x) || x < min || x > max)) {
      put("reminders", key, `reminders.${key} entries must be whole numbers between ${min} and ${max}.`); return;
    }
    const list = v as number[];
    if (list.some((x, i) => i > 0 && x >= list[i - 1]))
      put("reminders", key, `reminders.${key} must run largest first with no repeats (like 14, 3, 0).`);
  };
  const bool = (section: string, key: string) => {
    if (typeof configValue(c, section, key) !== "boolean")
      put(section, key, `${section}.${key} must be on or off.`);
  };

  email("contact", "support_email"); email("contact", "privacy_email");
  text("contact", "support_hours", 200); text("contact", "company_name", 200);
  text("contact", "company_address", 500); text("legal", "eu_representative", 500);
  https("contact", "website");
  for (const k of ["privacy_url", "terms_url", "refund_url"])
    https("legal", k, "or empty until a web copy exists");

  bool("app", "maintenance_mode");
  text("app", "maintenance_message", 500);
  if (c.app.maintenance_mode && !(c.app.maintenance_message ?? "").trim())
    put("app", "maintenance_message", "Maintenance mode needs a message owners can read.");
  for (const k of ["min_supported_version", "force_update_below"]) {
    const v = configValue(c, "app", k);
    if (k === "min_supported_version" && (v == null || v === ""))
      put("app", k, "app.min_supported_version can't be empty.");
    else if (v != null && (typeof v !== "string" || !/^[0-9]+(\.[0-9]+){0,2}$/.test(v)))
      put("app", k, `app.${k} doesn't look like a version (try 1.2.0).`);
  }
  const countries = c.app.launch_countries;
  if (!Array.isArray(countries) || !countries.length || countries.some((x) => !allCountryCodes().includes(x)))
    put("app", "launch_countries", "app.launch_countries must be a non-empty list of codes in the countries registry — marketing a country is a choice, inventing one is not.");

  int("paywall", "free_pet_limit", 1, 10, "lowering it never touches existing pets, it only stops new ones");
  int("paywall", "free_other_people_limit", 0, 20);
  for (const k of ["premium_store_live", "show_lifetime", "annual_best_value"]) bool("paywall", k);
  text("paywall", "headline", 120, true); text("paywall", "sub_copy", 300, true);
  if (c.paywall.reminders_free !== true || c.paywall.records_never_locked !== true)
    e["paywall.headline"] ??= "Reminders stay free and existing records are never locked.";

  const base = c.links.public_base_url;
  if (base != null && (!/^https:\/\/[^/\s]+/.test(base) || /\/$/.test(base)))
    put("links", "public_base_url", "links.public_base_url must be an https:// address with no trailing slash, or empty until the finder and sitter pages exist.");
  const invite = c.links.invite_expiry_days;
  if (!Number.isInteger(invite) || (invite !== 0 && (invite < 1 || invite > 90)))
    put("links", "invite_expiry_days", "links.invite_expiry_days must be 0 (invites don't expire) or 1 to 90.");
  int("links", "sitter_default_days", 1, 90); int("links", "sitter_max_days", 7, 365);
  if (Number.isInteger(c.links.sitter_default_days) && Number.isInteger(c.links.sitter_max_days)
      && c.links.sitter_default_days > c.links.sitter_max_days)
    put("links", "sitter_default_days", "links.sitter_default_days can't exceed links.sitter_max_days.");

  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(c.reminders.morning_time ?? ""))
    put("reminders", "morning_time", "reminders.morning_time must look like 09:00.");
  lead("vaccine_lead_days", 0, 60); lead("appointment_lead_hours", 1, 168);
  lead("insurance_renewal_lead_days", 0, 90); lead("refill_lead_days", 0, 30);
  int("reminders", "vaccine_overdue_followup_days", 0, 30, "0 turns the gentle overdue nudge off");
  int("reminders", "trip_window_close_warn_hours", 1, 168);

  if (!["label", "hold"].includes(c.moderation.finder_message_mode))
    put("moderation", "finder_message_mode", "moderation.finder_message_mode must be label or hold.");
  if (!["transfer_first", "owner_wins"].includes(c.moderation.owner_delete_dispute))
    put("moderation", "owner_delete_dispute", "moderation.owner_delete_dispute must be transfer_first or owner_wins.");
  int("moderation", "goodwill_refund_days", 0, 180);
  const susp = c.moderation.suspension_default_days;
  if (!Number.isInteger(susp) || susp < 0 || susp > 90)
    put("moderation", "suspension_default_days", "moderation.suspension_default_days must be 0 (open-ended) or 1 to 90 — longer than 90 days is a termination decision, not a bigger suspension.");
  int("moderation", "suspension_review_days", 1, 30);
  int("moderation", "fraud_record_months", 1, 24);
  int("moderation", "appeal_window_months", 6, 12, "six months is the approved promise, so this can only grow");
  int("moderation", "appeal_decision_working_days", 1, 15);
  int("moderation", "export_window_days", 30, 180);
  int("moderation", "deletion_soft_days", 7, 90, "a person's own erasure request is still capped inside GDPR's month in code");
  int("moderation", "cooling_off_days", 14, 30, "14 is statutory, so this can only grow");
  int("moderation", "refund_deadline_days", 1, 14, "14 is the statutory deadline, so this can only shrink");
  return e;
}

/** admin_save_settings()'s door checks, for demo mode: a patch, a note,
 *  known sections and keys, then the whole merged config validated. */
export function applySettingsPatch(published: AppConfig, patch: SettingsPatch,
  note: string, opts: ValidationOptions = {}): AppConfig {
  if (!patch || !Object.keys(patch).length)
    throw new Error("Settings patch must be a non-empty object of sections");
  if (!note.trim())
    throw new Error("A settings change needs a note — history should say why");
  let out = cloneConfig(published);
  for (const [section, keys] of Object.entries(patch)) {
    const allowed = ALLOWED_SETTINGS[section as ConfigSection];
    if (!allowed)
      throw new Error(`Unknown settings section ${section} — sections are contact, legal, app, paywall, links, reminders and moderation`);
    for (const [key, value] of Object.entries(keys ?? {})) {
      if (!allowed.includes(key))
        throw new Error(`Unknown setting ${section}.${key} — if nothing reads it, the panel doesn't get a box for it`);
      out = withValue(out, section, key, value as SettingValue);
    }
  }
  const errors = validateConfig(out, opts);
  const first = Object.values(errors)[0];
  if (first) throw new Error(first.replace(/\.$/, ""));
  return out;
}

/* -------------------------------------------------------- kill switches */

/** Three switches, because three triggers read them. admin_set_feature_flag()
 *  refuses any other key, and so does this list — there's no "new flag" box. */
export const KILL_SWITCHES: { key: string; label: string; description: string; off: string; keeps: string }[] = [
  { key: "sitter_links", label: "Sitter handover links",
    description: "Creating new sitter handover links. Existing links keep working.",
    off: "Nobody in the rollout can create a new sitter link; the database refuses the insert, not just the button.",
    keeps: "Links already running keep serving, so a sitter mid-holiday doesn't lose the care sheet." },
  { key: "qr_tags", label: "QR lost-pet tags",
    description: "Creating a new QR tag profile. Existing tags keep serving.",
    off: "No new QR profiles can be created.",
    keeps: "Every tag already on a collar keeps answering. A tag that stops working because a switch moved is a lost dog who doesn't get home." },
  { key: "travel_planning", label: "Travel planning",
    description: "Creating new trips. Existing trips and tasks stay readable.",
    off: "No new trips can be started.",
    keeps: "Trips already planned stay readable with their tasks and windows intact." },
];

export function checkKillSwitch(key: string, rollout: number, countries: string[]): void {
  if (!KILL_SWITCHES.some((k) => k.key === key))
    throw new Error(`Unknown feature flag ${key} — sitter_links, qr_tags and travel_planning are the switches code actually reads`);
  if (!Number.isInteger(rollout) || rollout < 0 || rollout > 100)
    throw new Error("Rollout must be between 0 and 100 percent");
  if (countries.some((c) => !allCountryCodes().includes(c)))
    throw new Error("Country scope must be codes in the countries registry, or everywhere. Add the country on the Countries screen first.");
}

/* ----------------------------------------------------------- rate limits */

/** The eight surfaces public-links really checks. `otp` exists as a row in
 *  the database and nothing reads it, so it isn't here and it never goes
 *  in a save payload — SQL refuses it with an explanation. */
export const RATE_SURFACES: Record<string, string> = {
  qr_view: "QR tag page views",
  qr_report: "Finder messages on a QR tag",
  qr_page_report: "“Report this page” on a QR tag",
  sitter_view: "Sitter sheet views",
  sitter_report: "Sitter reports back to the owner",
  sitter_photo: "Sitter photo uploads",
  sitter_page_report: "“Report this page” on a sitter link",
  waitlist: "Waitlist signups",
};
export interface RateLimitRule { surface: string; maxRequests: number; windowSeconds: number; enabled: boolean }

export function checkRateLimits(rules: RateLimitRule[]): void {
  if (!rules.length) throw new Error("Rate limits must be a non-empty list of rules");
  for (const r of rules) {
    if (r.surface === "otp")
      throw new Error("The otp surface isn't ours to tune — Supabase Auth owns email-code rate limits, and no PawCare code checks this row. Leave it out of the save");
    if (!(r.surface in RATE_SURFACES))
      throw new Error(`Unknown rate-limit surface ${r.surface} — surfaces come from the gateway, not the panel`);
    if (!Number.isInteger(r.maxRequests) || !Number.isInteger(r.windowSeconds)
        || r.maxRequests < 1 || r.maxRequests > 10000
        || r.windowSeconds < 60 || r.windowSeconds > 86400)
      throw new Error(`Rate limit for ${r.surface} must allow 1 to 10000 requests in a window of 60 seconds to a day`);
  }
}
export const windowLabel = (seconds: number) =>
  seconds % 86400 === 0 ? `${seconds / 86400} day${seconds === 86400 ? "" : "s"}`
  : seconds % 3600 === 0 ? `${seconds / 3600} hour${seconds === 3600 ? "" : "s"}`
  : seconds % 60 === 0 ? `${seconds / 60} minutes` : `${seconds} seconds`;

/* ---------------------------------------------------------- announcements */

export const ANNOUNCEMENT_SEVERITIES = [
  ["info", "Info — a dismissible banner"],
  ["warning", "Warning — louder, still dismissible"],
  ["critical", "Critical — stays up for the session"],
] as const;

/** get_active_announcements() only serves published rows inside their
 *  window. There's no job that promotes `scheduled`, so the window is the
 *  schedule and the screen says so instead of offering a status that
 *  would never show. */
export function announcementState(a: Announcement, now = new Date()): { key: string; label: string; tone: string } {
  if (a.status === "draft") return { key: "draft", label: "Draft", tone: "neutral" };
  if (a.status === "archived") return { key: "archived", label: "Archived", tone: "neutral" };
  if (a.status === "scheduled") return { key: "scheduled", label: "Scheduled in the database — never served", tone: "amber" };
  const starts = Date.parse(a.starts + "T00:00:00Z");
  const ends = a.ends ? Date.parse(a.ends + "T23:59:59Z") : Infinity;
  if (now.getTime() < starts) return { key: "upcoming", label: "Published, window not open yet", tone: "lilac" };
  if (now.getTime() > ends) return { key: "ended", label: "Published, window closed", tone: "neutral" };
  return { key: "live", label: "In its window", tone: "green" };
}

export function checkAnnouncement(a: Omit<Announcement, "id"> & { id?: string }): void {
  if (!a.title.trim() || !a.body.trim()) throw new Error("An announcement needs a title and a body.");
  if (!["info", "warning", "critical"].includes(a.severity))
    throw new Error("Severity must be info, warning or critical.");
  if (a.countries.some((c) => !allCountryCodes().includes(c)))
    throw new Error("Countries must be codes in the countries registry, or everywhere.");
  if (!a.starts) throw new Error("Pick the day the window opens.");
  if (a.ends && a.ends < a.starts)
    throw new Error("The end date is before the start — announcements don't run backwards.");
  for (const [v, name] of [[a.minAppVersion, "Minimum app version"], [a.maxAppVersion, "Maximum app version"]] as const)
    if (v && !/^[0-9]+(\.[0-9]+){0,2}$/.test(v))
      throw new Error(`${name} doesn't look like a version (try 1.2.0).`);
  if (a.linkUrl && !/^https:\/\/[^/\s]+/.test(a.linkUrl))
    throw new Error("The link must be an https:// address, or empty.");
}
