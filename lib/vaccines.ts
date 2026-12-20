// The vet-date-first vaccination flow, admin side.
//
// The owner-facing rule is simple: the date the vet wrote on the card wins,
// a country schedule is a fallback, general guidance is a last resort, and
// a record with no reminder date at all is the flow failing its main job.
// This module holds the admin half of that promise — the catalogue fields
// an editor may touch (with the source they were checked against), and the
// aggregate stats that say whether owners are really getting reminder
// dates. Aggregates only: nothing here can read or edit one owner's medical
// record, and the catalogue is reference content, not a pet's history.

export type VaccineKind = "vaccine" | "deworming" | "flea_tick" | "other";
export type VaccineSpecies = "dog" | "cat";

export const VACCINE_KIND_LABEL: Record<VaccineKind, string> = {
  vaccine: "Vaccine",
  deworming: "Worming",
  flea_tick: "Flea & tick",
  other: "Other",
};

/** Every editable vaccine_catalogue column, source included (0014). */
export interface VaccineCatalogueFields {
  species: VaccineSpecies;
  localName: string;
  plainName: string;
  vaccineKind: VaccineKind;
  /** Suggestion only — the vet's date wins. Null means we don't suggest one. */
  typicalIntervalMonths: number | null;
  travelOnly: boolean;
  sortOrder: number;
  sourceName: string | null;
  sourceUrl: string | null;
  checkedOn: string | null; // ISO date
}

export interface VaccineCatalogueInput extends VaccineCatalogueFields {
  id?: string;
  country: string;
  /**
   * The explicit acknowledgement RLS demands in practice: content.write
   * may only leave a row in draft or in_review, so editing an approved or
   * published row has to demote it in the same write. The repository
   * refuses the save without this flag rather than quietly unpublishing.
   */
  demoteToDraft?: boolean;
}

/** A source checked longer ago than this is stale, same as country rules. */
export const REFERENCE_STALE_DAYS = 180;

export function isStaleCheckedOn(checkedOn: string | null | undefined, now = Date.now()): boolean {
  if (!checkedOn) return false; // never checked is its own problem, not "stale"
  const t = Date.parse(checkedOn.length <= 10 ? checkedOn + "T00:00:00Z" : checkedOn);
  return Number.isFinite(t) && now - t > REFERENCE_STALE_DAYS * 86400000;
}

const clean = (v: string | null | undefined) => {
  const t = (v ?? "").trim();
  return t ? t : null;
};

/**
 * One validation path for the form, the demo repository and the live write,
 * so demo mode can't teach a rule the database doesn't hold. Returns the
 * normalised input (trimmed, country upper-cased) or throws a message
 * written for the person filling the form in.
 */
export function validateVaccineCatalogue(input: VaccineCatalogueInput, todayIso: string): VaccineCatalogueInput {
  const country = input.country.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(country)) throw new Error("Country needs a two-letter code, like GB or IE.");
  if (input.species !== "dog" && input.species !== "cat") throw new Error("Pick dog or cat.");
  const localName = input.localName.trim();
  const plainName = input.plainName.trim();
  if (!localName) throw new Error("The booklet name is required — it's what owners see in the picker.");
  if (!plainName) throw new Error("The plain-English name is required, so the booklet code isn't left unexplained.");
  if (!(input.vaccineKind in VACCINE_KIND_LABEL)) throw new Error("Pick what kind of record this is.");
  const interval = input.typicalIntervalMonths;
  if (interval != null && (!Number.isInteger(interval) || interval < 1 || interval > 120))
    throw new Error("The typical interval is whole months between 1 and 120, or blank if we shouldn't suggest one.");
  if (!Number.isInteger(input.sortOrder) || input.sortOrder < 0 || input.sortOrder > 999)
    throw new Error("Sort order is a whole number from 0 to 999.");
  const sourceName = clean(input.sourceName);
  const sourceUrl = clean(input.sourceUrl);
  const checkedOn = clean(input.checkedOn);
  if (sourceUrl) {
    let url: URL;
    try { url = new URL(sourceUrl); } catch { throw new Error("That source link isn't a full web address — paste the whole https://… link."); }
    if (url.protocol !== "https:" && url.protocol !== "http:")
      throw new Error("The source link has to be a web page (https://…), not another kind of link.");
    if (!sourceName) throw new Error("Name the source as well as linking it — “WSAVA guidelines” tells the next editor what they are looking at.");
  }
  if (checkedOn) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checkedOn) || Number.isNaN(Date.parse(checkedOn)))
      throw new Error("The checked date isn't a real date.");
    if (checkedOn > todayIso) throw new Error("A source can't have been checked in the future.");
    if (!sourceUrl) throw new Error("A checked date needs the source it was checked against — add the source link, or clear the date.");
  }
  return { ...input, country, localName, plainName, sourceName, sourceUrl, checkedOn };
}

// ---------------------------------------------------------------------------
// Where reminder dates come from (admin_vaccine_source_stats, 0014).
// Four tiers plus the failure case, in the order the app prefers them.

export type VaccineDateSource =
  | "vet_card" | "country_schedule" | "general_guidance" | "owner_record" | "no_date";

export const VACCINE_DATE_SOURCES: VaccineDateSource[] = [
  "vet_card", "country_schedule", "general_guidance", "owner_record", "no_date",
];

export const VACCINE_SOURCE_LABEL: Record<VaccineDateSource, string> = {
  vet_card: "Vet's card",
  country_schedule: "Country schedule",
  general_guidance: "General guidance",
  owner_record: "Owner's own date",
  no_date: "No reminder date",
};

export const VACCINE_SOURCE_BLURB: Record<VaccineDateSource, string> = {
  vet_card: "The date the vet actually wrote. This is the one we want.",
  country_schedule: "Worked out from the published schedule for the pet's country.",
  general_guidance: "A generic interval, because no country row could answer.",
  owner_record: "A date the owner typed without a card behind it.",
  no_date: "Nothing to remind from. The flow's main job didn't happen.",
};

export type VaccineSourceCounts = Record<VaccineDateSource, number>;

export interface VaccineCountryStats {
  country: string;
  total: number;
  bySource: VaccineSourceCounts;
  cardAttached: number;
  catalogue: number;
  freeText: number;
}

export interface VaccineStatsBucket {
  total: number;
  bySource: VaccineSourceCounts;
  /** Records with the card photo or document attached. */
  cardAttached: number;
  /** Picked from the catalogue, versus typed freehand. */
  catalogue: number;
  freeText: number;
  byCountry: VaccineCountryStats[];
  /** All record kinds, for context: the tiers above count vaccines only. */
  byKind: Record<string, number>;
}

export interface VaccineSourceStats {
  /** False when 0014 isn't live yet — the card says so instead of breaking. */
  available: boolean;
  unavailableReason?: string;
  /** Records created inside the selected global date range. */
  created: VaccineStatsBucket;
  /** Every record that exists now, whatever the range says. */
  current: VaccineStatsBucket;
  /** Every vaccine row that exists, and how many a booster superseded. */
  currentTotal: number;
  currentSuperseded: number;
}

export const emptySourceCounts = (): VaccineSourceCounts => ({
  vet_card: 0, country_schedule: 0, general_guidance: 0, owner_record: 0, no_date: 0,
});
export const emptyStatsBucket = (): VaccineStatsBucket => ({
  total: 0, bySource: emptySourceCounts(), cardAttached: 0, catalogue: 0, freeText: 0, byCountry: [], byKind: {},
});

/** Older rows carry vet/suggested/owner; the new tiers keep the same meaning. */
export function normaliseDateSource(raw: unknown, hasDate: boolean): VaccineDateSource {
  if (!hasDate) return "no_date";
  switch (String(raw ?? "").trim().toLowerCase()) {
    case "vet_card": case "vet": case "card": case "booklet": case "vaccination_card": return "vet_card";
    case "country_schedule": case "schedule": case "catalogue": case "country": return "country_schedule";
    case "general_guidance": case "suggested": case "guidance": case "general": case "typical": return "general_guidance";
    case "owner_record": case "owner": case "manual": return "owner_record";
    case "no_date": case "none": case "": return "owner_record"; // a date exists; the owner put it there
    default: return "owner_record";
  }
}

/** One pet's vaccine row, read-only, as break-glass already returns it. */
export interface PetVaccineRecord {
  name: string;
  kind: string;
  dateGiven: string | null;
  nextDue: string | null;
  source: VaccineDateSource;
  cardAttached: boolean;
  fromCatalogue: boolean;
  superseded: boolean;
  coversText?: string | null;
  sourceUrl?: string | null;
}

// ---------------------------------------------------------------------------
// Reading admin_vaccine_source_stats, exact shape confirmed in
// pawcare/docs/vaccine-card-first-contract.md (0014): flat created_* and
// current_* keys, five zero-filled tiers (the failure case is no_next_date
// there, no_date here), country arrays with flat tier counts, and *_by_kind
// context. Two facts the mapper has to keep straight, because the card's
// percentages depend on them: the tiers count kind='vaccine' rows only, and
// current_* describes ACTIVE rows — current_total includes the superseded
// history and is never a denominator. Shares the panel shows are recomputed
// from counts, so SQL's 4-place rounding can't make the card disagree with
// itself; a zero denominator stays an empty state, never 0%.

type Json = Record<string, unknown>;
const asObj = (v: unknown): Json =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {};
const int = (v: unknown) => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? Math.round(n) : 0;
};

/** Five tiers from a by_source object or a country row's flat columns. */
function sourceCounts(o: Json): VaccineSourceCounts {
  return {
    vet_card: int(o.vet_card),
    country_schedule: int(o.country_schedule),
    general_guidance: int(o.general_guidance),
    owner_record: int(o.owner_record),
    no_date: int(o.no_next_date ?? o.no_date),
  };
}

function countryRows(raw: unknown): VaccineCountryStats[] {
  if (!Array.isArray(raw)) return [];
  // Ordering is the database's problem on purpose (sorted by code); keep it.
  return raw.map((r) => {
    const o = asObj(r);
    return {
      country: String(o.country_code ?? ""),
      total: int(o.total),
      bySource: sourceCounts(o),
      cardAttached: int(o.with_card),
      catalogue: int(o.catalogue),
      freeText: int(o.free_text),
    };
  }).filter((c) => c.country);
}

function kindCounts(raw: unknown): Record<string, number> {
  return Object.fromEntries(
    Object.entries(asObj(raw)).map(([k, v]) => [k, int(v)]),
  );
}

export function vaccineStatsFromJson(raw: unknown): VaccineSourceStats {
  const o = Array.isArray(raw) ? asObj(raw[0]) : asObj(raw);
  return {
    available: true,
    created: {
      total: int(o.created_in_range),
      bySource: sourceCounts(asObj(o.created_by_source)),
      cardAttached: int(o.created_with_card),
      catalogue: int(o.created_catalogue),
      freeText: int(o.created_free_text),
      byCountry: countryRows(o.created_by_country),
      byKind: kindCounts(o.created_by_kind),
    },
    current: {
      total: int(o.current_active),
      bySource: sourceCounts(asObj(o.current_by_source)),
      cardAttached: int(o.current_with_card),
      catalogue: int(o.current_catalogue),
      freeText: int(o.current_free_text),
      byCountry: countryRows(o.current_by_country),
      byKind: kindCounts(o.current_active_by_kind),
    },
    currentTotal: int(o.current_total),
    currentSuperseded: int(o.current_superseded),
  };
}

/** True when the RPC simply isn't deployed yet, as opposed to refused. */
export function isMissingStatsFunction(message: string): boolean {
  return /admin_vaccine_source_stats/i.test(message) &&
    /could not find|does not exist|not found|schema cache|PGRST202|404/i.test(message);
}
