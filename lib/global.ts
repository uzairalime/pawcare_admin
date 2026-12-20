// Global admin: the country registry, pack versions, legal profiles and
// the payments offering. This file is the shared vocabulary; the demo and
// live adapters live beside it, separate from lib/repository.ts so the
// settings build and this one never edit the same lines.
//
// The contract is docs/global-admin-payments-contract.md in the pawcare
// repo. Two rules run through everything here: country is data (a code is
// valid because it’s in the registry, never because it’s GB or IE), and
// money is the stores' (every figure carries its ISO currency, totals
// exist per currency or not at all, and no code here converts anything).
import type { DateRange } from "./types";

export type Tier = "universal" | "basics" | "full";
export type Pitch = "hidden" | "soft" | "full";
export type PackStatus = "draft" | "in_review" | "approved" | "published" | "retired";

export const TIER_LABEL: Record<Tier, string> = {
  universal: "Universal",
  basics: "Localised basics",
  full: "Full guidance",
};
export const TIER_MEANING: Record<Tier, string> = {
  universal: "The full core: the owner’s own record, free-text vaccines, vet-set dates, generic first year. We haven’t verified local rules and the app says so.",
  basics: "Local booklet names and intervals, reviewed chip or rabies rules, right formatting. Travel may still be generic.",
  full: "Reviewed first-year schedule, dated travel countdown for a known scheme, local legal copy, deliberate store pricing.",
};
/** Schemes the travel engines know. An unknown scheme must resolve to the
 *  generic checklist in the app, never to a guess. */
export const TRAVEL_SCHEMES = ["generic", "gb_ahc", "eu_passport"] as const;
export const TRAVEL_LABEL: Record<string,string> = { generic: "Generic checklist", gb_ahc: "GB Animal Health Certificate", eu_passport: "EU pet passport" };

export interface Country {
  code: string; nameEn: string; tier: Tier;
  defaultLocale: string;
  /** Null where the registry doesn’t know. Null means ask, never GBP. */
  defaultCurrency: string | null;
  defaultUnits: "metric" | "imperial";
  regions: { code: string; name: string }[];
  travelScheme: string;
  /** travel_only only where a published rule backs it. */
  rabiesHome: "travel_only" | "vet_date";
  legalProfileKey: string;
  publicationStatus: "draft" | "published" | "retired";
  /** One deliberate switch in 0015, not one per store. Listing somewhere
   *  and selling there still get separated in the stores themselves. */
  storeAvailable: boolean;
  supportPromised: boolean;
  officialTravelSourceUrl: string | null;
  /** 0016's premium_pitch / premium_sellable / store_hold_reason. The live
   *  adapter detects the columns, so a project without 0016 derives pitch
   *  from tier + storeAvailable and the screen says so. */
  pitch: Pitch; sellable: boolean; holdReason: string | null;
  notes: string; updatedAt: string;
}

export interface PackVersion {
  id: string; country: string; version: number; status: PackStatus;
  summary: string; reviewer: string | null;
  tierAtPublish: Tier;
  createdAt: string; publishedAt: string | null;
}

/** One clinical row as the pack preview needs it, whichever table it’s from. */
export interface PackRow {
  id: string; kind: "country_rule" | "vaccine"; country: string; locale: string;
  title: string; detail: string; status: string; source: string;
  checkedOn: string | null; region: string | null; species: string | null;
}

export interface CountrySignals {
  country: string;
  signups: number;            // in the global date range
  activeHouseholds: number;   // current
  activePets: number;         // current
  premiumHouseholds: number;
  /** Null = not collected yet. Zero is a measurement; this isn’t one. */
  notVerifiedHits: number | null;
  /** vaccines/travel/first_year/country_rules, when the RPC answered. */
  hitsBySurface?: Record<string, number>;
  localRulesTickets: number | null;
  weeksSustained: number | null;
  /** SQL's own verdict (threshold crossed in the range asked for). The
   *  screen shows it beside its explanation; it never builds a pack. */
  packSuggested?: boolean;
}
export interface PromotionThreshold {
  activeHouseholds: number; minWeeksSustained: number; notVerifiedHits: number;
  /** Where the numbers came from, so the panel doesn’t present a bundled
   *  default as a tuned decision. */
  source: "config" | "default";
}
export const PROMOTION_DEFAULT: PromotionThreshold = {
  activeHouseholds: 300, minWeeksSustained: 4, notVerifiedHits: 100, source: "default",
};

export interface LegalProfile {
  key: string; name: string;
  coolingOffDays: number | null;   // null: no statutory sentence to render
  refundDeadlineDays: number | null;
  privacyRequestDays: number;
  incidentReportHours: number | null;
  regulatorName: string; regulatorUrl: string;
  consumerAuthority: string;
  supportEmail: string | null;
  withdrawalLabel: string | null;
  termsKey: string; privacyKey: string; refundKey: string;
  notes: string;
}

export interface OfferingProduct {
  productId: string; label: string; kind: "monthly" | "annual" | "lifetime";
  offered: boolean; highlighted: boolean;
  /** Synced store rows, read-only. Empty until RevenueCat exists — the
   *  panel shows targets as targets and never a price it made up. */
  synced: { store: string; storefront: string; amount: number | null;
    currency: string | null; trialDays: number | null; offered: boolean; syncedAt: string }[];
  targetNote: string;
}
export interface Offering {
  products: OfferingProduct[];
  leadWithTrial: boolean;
  revenuecatConnected: boolean;
  /** False when the backend table isn’t there yet: the screen explains
   *  instead of offering a save that goes nowhere. */
  writable: boolean;
}

export interface MoneyByCurrency {
  currency: string;
  subscribers: number;          // production rows carrying this currency
  refundedAmount: number; refunds: number;
  sandboxRows: number;
}
export interface ReconFlag {
  flag: string; severity: string; detail: string;
  country: string | null; currency: string | null; at: string | null;
}
export interface PaymentsData {
  offering: Offering;
  money: MoneyByCurrency[];
  flags: ReconFlag[];
  subscribersByCountry: { country: string; store: string; currency: string; count: number; sandbox: number }[];
  webhook: { processed: number; failed: number; ignored: number; lastAt: string | null };
  notes: string[];              // honest gaps, named per missing piece
}

export interface GlobalData {
  countries: Country[];
  packs: PackVersion[];
  rows: PackRow[];
  legalProfiles: LegalProfile[];
  /** Which proposed tables the live project doesn’t have yet. Demo: []. */
  missing: string[];
  /** False only on a project without 0016's pitch/sellable columns. */
  paymentsFlagsWritable: boolean;
}

export interface GlobalRepository {
  readonly mode: "demo" | "supabase";
  global(): Promise<GlobalData>;
  signals(range: DateRange): Promise<{ rows: CountrySignals[]; threshold: PromotionThreshold; note: string | null }>;
  payments(range: DateRange): Promise<PaymentsData>;
  saveCountry(c: Country, reason: string): Promise<void>;
  savePackDraft(input: { country: string; summary: string; reviewer: string | null;
    tierAtPublish: Tier; versionId?: string }): Promise<PackVersion>;
  /** admin_transition_country_pack(): the one door, same reviews and audit
   *  log as the rest of reference data. Publish and rollback both ride it. */
  transitionPack(id: string, to: PackStatus, reason: string, reviewer?: string | null): Promise<void>;
  rollbackPack(country: string, toVersion: number, reason: string, reviewer?: string | null): Promise<void>;
  saveLegalProfile(p: LegalProfile, reason: string): Promise<void>;
  saveOffering(o: { products: { productId: string; offered: boolean; highlighted: boolean }[];
    leadWithTrial: boolean }, reason: string): Promise<void>;
  setProductOffered(store: string, productId: string, storefront: string, offered: boolean): Promise<void>;
}

// --- Names, flags and money, all derived rather than maintained ----------

const display = typeof Intl !== "undefined" && "DisplayNames" in Intl
  ? new Intl.DisplayNames(["en"], { type: "region" }) : null;
/** "NL" → "Netherlands". Unknown codes come back as themselves, because a
 *  registry row with a typo should look wrong, not crash the screen. */
export function countryName(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return code;
  try { return display?.of(code) ?? code; } catch { return code; }
}
export function flag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
export const countryLabel = (code: string) =>
  code ? `${flag(code)} ${countryName(code)} (${code})`.trim() : "Country not set";

/** Format money in its own currency. Intl knows JPY has no decimals and
 *  KWD has three; toFixed(2) didn’t, which is how the old panel would have
 *  printed ¥4,999.00. No currency means no figure — never a bare number
 *  that reads as pounds. */
export function fmtMoney(amount: number | null | undefined, currency: string | null | undefined): string {
  if (amount == null) return "—";
  if (!currency || !/^[A-Z]{3}$/.test(currency)) return `${amount} (currency unknown)`;
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(amount);
  } catch { return `${currency} ${amount}`; }
}

/** Every ISO code Intl recognises, for the add-country picker. The registry
 *  decides what’s valid for PawCare; this only stops typos at the door. */
export function allCountryCodes(): string[] {
  const out: string[] = [];
  for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
    const code = String.fromCharCode(a, b);
    // Intl also recognises retired and non-country codes (SU, DD, EU, ZZ…).
    if ("AN BU CS DD EU FX HV QO SU TP UK UN YU ZR ZZ AC CP DG EA IC TA".split(" ").includes(code)) continue;
    try { const n = display?.of(code); if (n && n !== code) out.push(code); } catch { /* not a region */ }
  }
  return out;
}

// --- Validation, shared by demo and live so demo never teaches a lie ------

export function validateCountry(c: Country, registry: Country[], isNew: boolean): void {
  if (!/^[A-Z]{2}$/.test(c.code)) throw new Error("A country code is two capital letters, like NL.");
  if (isNew && registry.some((x) => x.code === c.code))
    throw new Error(`${countryName(c.code)} is already in the registry — edit that row instead of adding a second one.`);
  if (c.defaultCurrency != null && !/^[A-Z]{3}$/.test(c.defaultCurrency))
    throw new Error("Default currency needs its ISO code, like EUR or AUD — or leave it empty, which means ask. Symbols aren’t currencies.");
  if (!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(c.defaultLocale))
    throw new Error("Default locale looks like en-GB or ur-PK. It’s formatting only; the UI language is a separate thing.");
  if (c.sellable && !c.storeAvailable)
    throw new Error("Premium can’t be sellable where the app isn’t store-available. Listing somewhere is the deliberate first switch.");
  if (c.tier === "full" && c.travelScheme === "generic")
    throw new Error("Full guidance promises a dated travel countdown, and that needs a travel scheme. Pick the scheme, or keep the country at localised basics.");
  if (c.pitch === "full" && c.tier === "universal")
    throw new Error("The full pitch names travel countdowns and local booklet names, and a universal country has neither. Use the soft pitch, which sells the household and the record.");
  if (c.officialTravelSourceUrl && !c.officialTravelSourceUrl.startsWith("https://"))
    throw new Error("The official travel source needs a real https link, or nothing. A placeholder link on a border checklist is worse than no link.");
}

/** The check that replaces the two-country allowlist, for anything in the
 *  panel that takes country codes: exists in the registry, or it doesn’t
 *  save. */
export function checkRegistryCodes(codes: string[], registry: Country[]): void {
  const known = new Set(registry.map((c) => c.code));
  const bad = codes.filter((c) => !known.has(c));
  if (bad.length)
    throw new Error(`${bad.join(", ")} ${bad.length === 1 ? "isn’t" : "aren’t"} in the country registry yet. Add ${bad.length === 1 ? "it" : "them"} on the Countries screen first — a country is data now, not a release.`);
}

export function validatePackPublish(pack: PackVersion, rows: PackRow[], country?: Country): void {
  if (!pack.summary.trim())
    throw new Error("Publishing needs a summary of what changed. The next person rolling this back at midnight will thank you.");
  if (pack.tierAtPublish !== "universal" && !pack.reviewer?.trim())
    throw new Error("A pack above universal needs its vet reviewer named. Unreviewed guidance with confidence is worse than the honest generic core.");
  const mine = rows.filter((r) => r.country === pack.country);
  if (pack.tierAtPublish === "full" && !mine.some((r) => r.kind === "vaccine" && ["approved", "published"].includes(r.status)))
    throw new Error(`Full guidance needs a reviewed vaccine catalogue for ${countryName(pack.country)}, and there isn’t one yet. Ireland sits exactly here today.`);
  if (pack.tierAtPublish === "full" && country?.travelScheme === "generic")
    throw new Error("Full guidance needs a travel scheme. Travel stays pack-or-nothing, because wrong guidance there means a pet refused at a border.");
}

export function validateLegalProfile(p: LegalProfile): void {
  if (!/^[a-z][a-z0-9_]*$/.test(p.key)) throw new Error("A profile key is lowercase with underscores, like eu_standard.");
  if (!p.name.trim()) throw new Error("The profile needs a name people will recognise in a dropdown.");
  for (const [label, v, lo, hi] of [
    ["Cooling-off", p.coolingOffDays, 1, 60],
    ["Refund deadline", p.refundDeadlineDays, 1, 60],
    ["Privacy request", p.privacyRequestDays, 1, 90],
    ["Incident report hours", p.incidentReportHours, 1, 720],
  ] as const) {
    if (v != null && (!Number.isInteger(v) || v < lo || v > hi))
      throw new Error(`${label} is a whole number of days between ${lo} and ${hi}, or empty when the law doesn’t set one.`);
  }
  if (p.refundDeadlineDays != null && p.coolingOffDays == null)
    throw new Error("A refund deadline without a cooling-off window doesn’t mean anything in SQL either. Set both, or neither and let the goodwill promise carry it.");
}

/** What a country is missing before its pack can say more. Named gaps, in
 *  the preview, because "3 rows published" doesn’t tell you the rabies rule
 *  isn’t one of them. */
export function packGaps(country: Country, rows: PackRow[], locale: string): string[] {
  const mine = rows.filter((r) => r.country === country.code && (r.kind === "vaccine" || r.locale === locale)); // catalogue has no locale: the booklet language is the point
  const live = mine.filter((r) => r.status === "published");
  const gaps: string[] = [];
  if (!live.some((r) => r.kind === "vaccine"))
    gaps.push(`No reviewed vaccine catalogue in ${locale} — owners type what the booklet says, which is honest, but it isn’t a pack.`);
  if (!live.some((r) => /rabies/i.test(r.title + r.detail)))
    gaps.push("No published rabies rule. The app judges rabies from the vet’s date here, and never suppresses it as travel-only without a pack saying so.");
  if (!live.some((r) => /microchip|chip/i.test(r.title + r.detail)))
    gaps.push("No published microchip rule, so the chip is stored without a legal deadline.");
  if (country.travelScheme === "generic")
    gaps.push("No travel scheme — the checklist asks the vet to confirm papers and gives no dated countdown. Travel is pack-or-nothing.");
  const pending = mine.filter((r) => r.status !== "published");
  if (pending.length)
    gaps.push(`${pending.length} row${pending.length === 1 ? "" : "s"} still in draft or review. Publishing the pack won’t publish unapproved clinical rows.`);
  return gaps;
}

export function promotionVerdict(s: CountrySignals, t: PromotionThreshold, tier: Tier):
  { ready: boolean; text: string } {
  if (tier === "full") return { ready: false, text: "Already full guidance — the job here is maintenance, not promotion." };
  const households = s.activeHouseholds >= t.activeHouseholds;
  const sustained = s.weeksSustained == null ? null : s.weeksSustained >= t.minWeeksSustained;
  const hits = s.notVerifiedHits == null ? null : s.notVerifiedHits >= t.notVerifiedHits;
  if (households && sustained !== false)
    return { ready: true, text: `Past the threshold${sustained == null ? " on households (sustained weeks aren’t collected yet)" : ""}. A pack here would plausibly pay for its own maintenance — if a named vet reviewer exists.` };
  if (hits && s.activeHouseholds >= t.activeHouseholds / 2)
    return { ready: true, text: "Owners keep hitting “not verified yet”. Worth scoping a pack even before households cross the line." };
  return { ready: false, text: `${s.activeHouseholds.toLocaleString()} of ${t.activeHouseholds.toLocaleString()} active households. The generic core carries this country fine for now.` };
}

export const PRODUCT_IDS = [
  { productId: "pawcare_premium_monthly", label: "Premium monthly", kind: "monthly" as const,
    targetNote: "Target £4.99 / €4.99 in the launch storefronts. A target, not a price — the stores set the real one per storefront." },
  { productId: "pawcare_premium_annual", label: "Premium annual", kind: "annual" as const,
    targetNote: "Target £29.99 / €29.99. Set each storefront deliberately rather than letting auto-conversion pick it." },
  { productId: "pawcare_premium_lifetime", label: "Premium lifetime", kind: "lifetime" as const,
    targetNote: "No target picked yet. One-time non-consumable; decide the price before creating it, because the id is immutable." },
];
