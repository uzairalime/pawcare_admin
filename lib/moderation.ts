// Shared words for the moderation rule set, so the user screen, the safety
// queue and the config editor can't drift apart. The previews here are not
// marketing copy: they restate what 0007's policies actually do. Reads
// never check can_write(), which is why "records and export stay" is true
// in every state, and the QR page only stops when links are restricted.
import type {
  AccountStatus, ModerationConfig, ReasonCode, RestrictionScope,
  SafetyCaseType, SafetyOutcome,
} from "./types";

/** The bounds clean_user_facing_facts() enforces in SQL (0012). The floor
 *  is the email templates' own, so thinner facts would queue mail that
 *  can't send; the form and demo mode read these rather than restating
 *  numbers that could drift from the database. */
export const FACTS_MIN = 20;
export const FACTS_MAX = 2000;
/** The same refusal SQL makes, for demo mode. Empty is absent, and absent
 *  is honest — the template's generic floor still sends. */
export function checkUserFacingFacts(facts?: string): string | undefined {
  const v = facts?.trim();
  if (!v) return undefined;
  if (v.length < FACTS_MIN)
    throw new Error(`Those facts are too thin to send (${v.length} characters) — say what observably happened, with dates or counts, or leave the box empty and the reason code's wording will carry it`);
  if (v.length > FACTS_MAX)
    throw new Error(`Those facts run to ${v.length} characters and the email takes ${FACTS_MAX} — shorten them yourself rather than letting us cut them mid-sentence`);
  return v;
}

export const MODERATION_DEFAULTS: ModerationConfig = {
  goodwillRefundDays: 30, suspensionDefaultDays: 30, suspensionReviewDays: 7,
  finderMessageMode: "label", fraudRecordMonths: 12,
  ownerDeleteDispute: "transfer_first", appealWindowMonths: 6,
  appealDecisionWorkingDays: 5, exportWindowDays: 90, deletionSoftDays: 30,
  coolingOffDays: 14, refundDeadlineDays: 14, fromDatabase: false,
};

/** Flat config-editor keys, in editor order. The Supabase repository maps
 *  each one into config.moderation; demo mode stores them as they are. */
export const MODERATION_CONFIG_FIELDS: {
  flat: string; key: string; label: string; help: string;
  choices?: [string, string][]; allowZero?: boolean;
}[] = [
  { flat: "moderation_suspension_default_days", key: "suspension_default_days",
    label: "Default suspension (days)", allowZero: true,
    help: "A suspension with no end given takes this and lifts itself. 0 means open-ended by default." },
  { flat: "moderation_suspension_review_days", key: "suspension_review_days",
    label: "Short review suspension (days)",
    help: "The one-tap review period offered on the user screen while someone looks properly." },
  { flat: "moderation_goodwill_refund_days", key: "goodwill_refund_days",
    label: "Goodwill refund window (days)",
    help: "We help within this many days of purchase, no questions. The stores still move the money." },
  { flat: "moderation_finder_message_mode", key: "finder_message_mode",
    label: "Suspicious finder messages",
    help: "Labelling delivers the message at once with an anti-scam warning. Holding it waits for the owner to release it, and a genuine “I've found your dog” can't usually wait.",
    choices: [["label", "label — deliver now, with a warning"], ["hold", "hold — wait for owner release"]] },
  { flat: "moderation_owner_delete_dispute", key: "owner_delete_dispute",
    label: "When an owner wants everything deleted",
    help: "Transfer first runs the family offer whenever family exists, so a partner doesn't lose the vaccination history.",
    choices: [["transfer_first", "transfer_first — offer the pet to family first"], ["owner_wins", "owner_wins — the owner's choice stands"]] },
  { flat: "moderation_fraud_record_months", key: "fraud_record_months",
    label: "Hashed fraud record (months)",
    help: "Hash, reason and expiry only, and only where the reason justifies it. Never for someone who simply asked to leave." },
  { flat: "moderation_appeal_window_months", key: "appeal_window_months",
    label: "Time to appeal (months)", help: "From the decision, not from when they noticed it." },
  { flat: "moderation_appeal_decision_working_days", key: "appeal_decision_working_days",
    label: "Our appeal promise (working days)",
    help: "The queue goes red past this. Bank holidays aren't modelled, which errs on the side of deciding sooner." },
  { flat: "moderation_export_window_days", key: "export_window_days",
    label: "Export after termination (days)",
    help: "Read-only plus export for this long, then the deletion machinery takes over." },
  { flat: "moderation_deletion_soft_days", key: "deletion_soft_days",
    label: "Scheduled deletion delay (days)",
    help: "Never instant. For a person's own erasure request the code caps this inside GDPR's month, whatever this says." },
  { flat: "moderation_cooling_off_days", key: "cooling_off_days",
    label: "Cooling-off window (days)", help: "Statutory, not a preference. Change it only if the law does." },
  { flat: "moderation_refund_deadline_days", key: "refund_deadline_days",
    label: "Refund due after withdrawal (days)", help: "Also statutory. A valid withdrawal carries this deadline from the moment it arrives." },
];

export function moderationFromFlat(values: Record<string, string>, fromDatabase = true): ModerationConfig {
  const num = (flat: string, fallback: number) => {
    const v = Number(values[flat]); return values[flat] !== undefined && values[flat] !== "" && Number.isFinite(v) ? v : fallback;
  };
  const d = MODERATION_DEFAULTS;
  return {
    goodwillRefundDays: num("moderation_goodwill_refund_days", d.goodwillRefundDays),
    suspensionDefaultDays: num("moderation_suspension_default_days", d.suspensionDefaultDays),
    suspensionReviewDays: num("moderation_suspension_review_days", d.suspensionReviewDays),
    finderMessageMode: values.moderation_finder_message_mode === "hold" ? "hold" : "label",
    fraudRecordMonths: num("moderation_fraud_record_months", d.fraudRecordMonths),
    ownerDeleteDispute: values.moderation_owner_delete_dispute === "owner_wins" ? "owner_wins" : "transfer_first",
    appealWindowMonths: num("moderation_appeal_window_months", d.appealWindowMonths),
    appealDecisionWorkingDays: num("moderation_appeal_decision_working_days", d.appealDecisionWorkingDays),
    exportWindowDays: num("moderation_export_window_days", d.exportWindowDays),
    deletionSoftDays: num("moderation_deletion_soft_days", d.deletionSoftDays),
    coolingOffDays: num("moderation_cooling_off_days", d.coolingOffDays),
    refundDeadlineDays: num("moderation_refund_deadline_days", d.refundDeadlineDays),
    fromDatabase,
  };
}
export function moderationFromJson(x: Record<string, unknown>): ModerationConfig {
  const flat: Record<string, string> = {};
  for (const f of MODERATION_CONFIG_FIELDS) if (x[f.key] != null) flat[f.flat] = String(x[f.key]);
  return moderationFromFlat(flat, true);
}

export const STATUS_LABEL: Record<AccountStatus, string> = {
  active: "Active", secured: "Secured", restricted: "Restricted",
  suspended: "Suspended", terminated: "Terminated",
};
export const STATUS_TONE: Record<AccountStatus, string> = {
  active: "green", secured: "lilac", restricted: "amber", suspended: "red", terminated: "red",
};
export const STATUS_BLURB: Record<AccountStatus, string> = {
  active: "Normal. Everything works.",
  secured: "Suspected compromise, not a punishment. Sessions are revoked and an email code clears it.",
  restricted: "Public links and/or invites paused. Care records carry on as normal.",
  suspended: "Read-only plus export. Writes, invites, sharing and new links stop.",
  terminated: "Read-only plus export for the export window, then scheduled deletion.",
};

export const REASONS: { code: ReasonCode; label: string }[] = [
  { code: "suspected_compromise", label: "Suspected compromise" },
  { code: "link_abuse", label: "Link abuse" },
  { code: "finder_scam", label: "Finder scam" },
  { code: "payment_fraud", label: "Payment fraud" },
  { code: "chargeback", label: "Chargeback" },
  { code: "security_attack", label: "Security attack" },
  { code: "illegal_content", label: "Illegal content" },
  { code: "terms_breach", label: "Terms breach" },
  { code: "household_dispute", label: "Household dispute" },
  { code: "user_request", label: "The person asked" },
  { code: "mistake_reversed", label: "Our mistake, reversed" },
];
export const reasonLabel = (c: string | null | undefined) =>
  REASONS.find((r) => r.code === c)?.label ?? (c ? c.replaceAll("_", " ") : "—");

export const SCOPE_LABEL: Record<RestrictionScope, string> = {
  links: "Public links only", invites: "Invites only", both: "Links and invites",
};

/**
 * What the person keeps and loses, per 0007. The QR line matters most:
 * suspension, securing and the terminated export window all keep the
 * lost-pet page live, because a dog shouldn't pay for its owner's dispute.
 */
export function statePreview(
  status: AccountStatus, scope: RestrictionScope | null, cfg: ModerationConfig,
): { keeps: string[]; loses: string[] } {
  const records = "Every pet record, photo and document, readable in full";
  const family = "Family keep full care access to shared pets — nobody else is frozen";
  const rights = "Appeals, safety reports, refund and data requests";
  switch (status) {
    case "active":
      return { keeps: [records, "Full export", "Writes, links, invites and the QR page", family], loses: [] };
    case "secured":
      return {
        keeps: [records, "Full export", "The QR lost-pet page stays live", family,
          "A fresh email code clears this by itself — no appeal, no ticket"],
        loses: ["Existing sessions (revoked through the Auth API)", "Writes and sharing until they re-verify",
          "Existing sitter links stop serving while it's secured"],
      };
    case "restricted": {
      const links = scope === "links" || scope === "both";
      const invites = scope === "invites" || scope === "both";
      return {
        keeps: [records, "Full export", "Normal care writes — doses, logs, vaccines, photos",
          ...(links ? [] : ["The QR page and sitter links"]),
          ...(invites ? [] : ["Household invites"]),
          family, rights],
        loses: [
          ...(links ? ["The QR page stops serving, and sitter links with it", "New public links"] : []),
          ...(invites ? ["Sending household invites"] : []),
        ],
      };
    }
    case "suspended":
      return {
        keeps: [records, "Full export, any time", "The QR lost-pet page stays live",
          "An existing sitter link survives — care in progress doesn't stop", family, rights],
        loses: ["All care writes", "Invites, sharing and new links",
          "Existing sessions — every device is signed out, though an access token issued earlier can still read until it expires"],
      };
    case "terminated":
      return {
        keeps: [records, `Full export for ${cfg.exportWindowDays} days`,
          "The QR page stays live through the export window", family,
          `An appeal for ${cfg.appealWindowMonths} months, decided within ${cfg.appealDecisionWorkingDays} working days`],
        loses: ["All writes, invites and sharing", "Existing sitter links stop serving",
          "Existing sessions — every device is signed out, though an access token issued earlier can still read until it expires",
          "The account itself, when the window closes — family get the transfer offer first"],
      };
  }
}

export const CASE_TYPE_LABEL: Record<SafetyCaseType, string> = {
  link_message: "Link / message", account: "Account",
  household: "Household", system_signal: "System signal",
};
export const CASE_TYPE_BLURB: Record<SafetyCaseType, string> = {
  link_message: "A finder message, a QR page or a sitter link. The attached account is usually the person being targeted, so this type never offers deletion.",
  account: "The account itself is the subject — compromise, fraud, terms.",
  household: "People who share a pet, and access that may need to change.",
  system_signal: "An anomaly the system noticed. Not an accusation, and it never touches an account on its own.",
};
export const OUTCOMES: { code: SafetyOutcome; label: string }[] = [
  { code: "link_paused", label: "Link paused" },
  { code: "sender_blocked", label: "Sender blocked" },
  { code: "member_removed", label: "Household member removed" },
  { code: "account_restricted", label: "Account restricted" },
  { code: "account_suspended", label: "Account suspended" },
  { code: "account_terminated", label: "Account terminated" },
  { code: "content_removed", label: "Content removed" },
  { code: "referred_authorities", label: "Referred to the authorities" },
  { code: "duplicate", label: "Duplicate of another case" },
  { code: "other", label: "Something else (the note says what)" },
];
export const outcomeLabel = (c: string | null | undefined) =>
  c === "no_violation" ? "Looked — it's fine" : OUTCOMES.find((o) => o.code === c)?.label ?? (c ?? "—");

export const storeLabel = (s: string | null | undefined) =>
  s === "app_store" ? "Apple" : s === "play_store" ? "Google" : s === "manual" ? "Manual" : (s ?? "—");
export const money = (amount: number | null, currency: string | null) =>
  amount == null ? "—" : `${currency ?? ""} ${amount.toFixed(2)}`.trim();
export const REFUND_KIND_LABEL: Record<string, string> = {
  cooling_off: "Cooling-off withdrawal", goodwill: "Goodwill", duplicate: "Duplicate charge",
  unintended_renewal: "Unintended renewal", fault: "Something didn't work", other: "Other",
};
export const FLAG_LABEL: Record<string, string> = {
  refund_without_revoke: "Refund without a revoke",
  access_active_after_latest_refund: "Access still live after a latest-period refund",
  family_still_entitled_after_payer_refund: "Household member on the refunded transaction",
  request_past_deadline: "Request past its legal deadline",
  chargeback_without_case: "Chargeback with no safety case",
};

export const MODERATION_FLAT_DEFAULTS: Record<string, string> = {
  moderation_suspension_default_days: "30", moderation_suspension_review_days: "7",
  moderation_goodwill_refund_days: "30", moderation_finder_message_mode: "label",
  moderation_owner_delete_dispute: "transfer_first", moderation_fraud_record_months: "12",
  moderation_appeal_window_months: "6", moderation_appeal_decision_working_days: "5",
  moderation_export_window_days: "90", moderation_deletion_soft_days: "30",
  moderation_cooling_off_days: "14", moderation_refund_deadline_days: "14",
};
