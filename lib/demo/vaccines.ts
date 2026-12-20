// Demo vaccine catalogue and reminder-date stats.
//
// The catalogue mirrors the real seed on purpose — eleven published GB rows
// and no Irish rows at all — because Ireland being empty is a state the
// panel has to show honestly, and inventing Irish booklet names or sources
// for a nicer demo would teach exactly the wrong habit. A couple of GB rows
// carry sample sources so the checked, stale and re-check paths are visible;
// the rest keep the "no source yet" pill the live rows have today.
//
// The stats come from a fixed set of sample records spread over the last
// year, so moving the global date bar genuinely recomputes them, the
// vet-card share improves as the flow would hope, and Ireland never gets a
// country-schedule date it couldn't have in real life.
import { addDays, today } from "../range";
import type { DateRange, ReferenceItem } from "../types";
import {
  emptySourceCounts, isStaleCheckedOn, validateVaccineCatalogue,
  type PetVaccineRecord, type VaccineCatalogueFields, type VaccineCatalogueInput,
  type VaccineDateSource, type VaccineSourceStats, type VaccineStatsBucket,
} from "../vaccines";

type Seed = {
  species: "dog" | "cat"; local: string; plain: string;
  kind: VaccineCatalogueFields["vaccineKind"]; interval: number | null;
  travel?: boolean; sort: number;
  status?: ReferenceItem["status"];
  source?: { name: string; url: string; checkedDaysAgo: number };
  reviewer?: string;
};

const WSAVA = { name: "WSAVA vaccination guidelines", url: "https://wsava.org/global-guidelines/vaccination-guidelines/" };

const SEED: Seed[] = [
  { species: "dog", local: "DHPPi", plain: "Distemper, hepatitis, parvovirus, parainfluenza", kind: "vaccine", interval: 36, sort: 1,
    source: { ...WSAVA, checkedDaysAgo: 40 }, reviewer: "Dr Ana Patel BVSc" },
  { species: "dog", local: "L4", plain: "Leptospirosis", kind: "vaccine", interval: 12, sort: 2,
    source: { ...WSAVA, checkedDaysAgo: 212 }, reviewer: "Dr Ana Patel BVSc" },
  { species: "dog", local: "Kennel cough", plain: "Bordetella, usually up the nose", kind: "vaccine", interval: 12, sort: 3 },
  { species: "dog", local: "Rabies", plain: "Rabies, for travel", kind: "vaccine", interval: 36, travel: true, sort: 4,
    source: { name: "GOV.UK pet travel guidance", url: "https://www.gov.uk/bring-pet-to-great-britain", checkedDaysAgo: 25 }, reviewer: "Dr Ana Patel BVSc" },
  { species: "dog", local: "Worming", plain: "Worm treatment", kind: "deworming", interval: 3, sort: 5 },
  { species: "dog", local: "Flea & tick", plain: "Flea and tick prevention", kind: "flea_tick", interval: 1, sort: 6 },
  { species: "cat", local: "RCP", plain: "Cat flu and panleukopenia", kind: "vaccine", interval: 12, sort: 1,
    source: { ...WSAVA, checkedDaysAgo: 40 }, reviewer: "Dr Ana Patel BVSc" },
  { species: "cat", local: "FeLV", plain: "Feline leukaemia", kind: "vaccine", interval: 12, sort: 2 },
  { species: "cat", local: "Rabies", plain: "Rabies, for travel", kind: "vaccine", interval: 36, travel: true, sort: 3 },
  { species: "cat", local: "Worming", plain: "Worm treatment", kind: "deworming", interval: 3, sort: 4 },
  { species: "cat", local: "Flea & tick", plain: "Flea and tick prevention", kind: "flea_tick", interval: 1, sort: 5 },
  // Unpublished work in progress, so the editor and review steps have
  // something safe to practise on. British, both of them.
  { species: "cat", local: "Chlamydia", plain: "Chlamydia felis", kind: "vaccine", interval: 12, sort: 6, status: "draft" },
  { species: "dog", local: "Lyme disease", plain: "Borreliosis, for high-risk dogs", kind: "vaccine", interval: 12, sort: 7, status: "in_review",
    source: { ...WSAVA, checkedDaysAgo: 12 } },
];

export function demoVaccineCatalogue(): ReferenceItem[] {
  return SEED.map((s, i) => {
    const checkedOn = s.source ? addDays(today(), -s.source.checkedDaysAgo) : null;
    const vaccine: VaccineCatalogueFields = {
      species: s.species, localName: s.local, plainName: s.plain, vaccineKind: s.kind,
      typicalIntervalMonths: s.interval, travelOnly: s.travel ?? false, sortOrder: s.sort,
      sourceName: s.source?.name ?? null, sourceUrl: s.source?.url ?? null, checkedOn,
    };
    return {
      id: `vc-${i + 1}`, kind: "vaccine" as const, title: s.local, country: "GB",
      status: s.status ?? "published" as const,
      source: s.source?.name ?? "", sourceUrl: s.source?.url ?? null,
      checkedOn: checkedOn ?? "", reviewer: s.reviewer ?? null,
      clinical: true, stale: isStaleCheckedOn(checkedOn), vaccine,
      history: s.source
        ? [{ at: checkedOn!, by: "Uzair (demo)", action: `Re-checked against ${s.source.url}` }]
        : [{ at: addDays(today(), -60), by: "seed", action: "Seeded with the schema — no source checked yet" }],
    };
  });
}

/**
 * The same rules the database holds, so demo mode can't teach a workflow
 * that live mode refuses: a new row lands in draft, an approved or
 * published row won't be edited in place, and (country, species, booklet
 * name) stays unique. Returns the row that was saved.
 */
export function saveDemoVaccine(items: ReferenceItem[], raw: VaccineCatalogueInput, newId: string): ReferenceItem {
  const input = validateVaccineCatalogue(raw, today());
  const existing = input.id ? items.find((x) => x.id === input.id) : undefined;
  if (input.id && (!existing || existing.kind !== "vaccine"))
    throw new Error("That catalogue row doesn't exist any more — refresh the page and try again.");
  const clash = items.find((x) => x.kind === "vaccine" && x.id !== input.id
    && x.country === input.country && x.vaccine?.species === input.species
    && x.vaccine?.localName.toLowerCase() === input.localName.toLowerCase());
  if (clash)
    throw new Error(`There's already a ${input.country} ${input.species} row called “${clash.vaccine!.localName}”. Edit that one instead of making a second.`);
  if (existing && (existing.status === "published" || existing.status === "approved") && !input.demoteToDraft)
    throw new Error(existing.status === "published"
      ? "A published row can't be edited in place — the database only lets an editor leave a row in draft or in review. Confirm the demotion, or re-check the source instead."
      : "An approved row can't be edited in place. Confirm dropping the approval first.");

  const { id: _id, country, demoteToDraft: _demote, ...vaccine } = input;
  const demoted = Boolean(existing && (existing.status === "published" || existing.status === "approved"));
  const row: ReferenceItem = existing ?? {
    id: newId, kind: "vaccine", title: "", country, status: "draft", source: "",
    sourceUrl: null, checkedOn: "", reviewer: null, clinical: true, stale: false, history: [],
  };
  Object.assign(row, {
    title: input.localName, country, vaccine,
    status: demoted ? "draft" : row.status,
    source: input.sourceName ?? "", sourceUrl: input.sourceUrl,
    checkedOn: input.checkedOn ?? "", stale: isStaleCheckedOn(input.checkedOn),
    // A demoted row needs a fresh vet review of what's actually in it now,
    // so the old reviewer's name doesn't ride along as if they'd seen this.
    reviewer: demoted ? null : row.reviewer,
  });
  row.history.unshift({
    at: today(), by: "Uzair (demo)",
    action: !existing ? "Created as a draft"
      : demoted ? "Edited and put back to draft — needs a named vet again before it can be published"
      : "Edited",
  });
  if (!existing) items.push(row);
  return row;
}

// ---------------------------------------------------------------------------
// Sample records behind the analytics card. Deterministic, dated, and
// shaped like the real distribution we expect rather than a flattering one:
// most dates come off the card, a stubborn slice has no date at all, and
// Ireland gets no country-schedule tier because it has no checked rows.

interface SampleRecord {
  createdAt: string; country: string; kind: string;
  source: VaccineDateSource; cardAttached: boolean; catalogue: boolean; superseded: boolean;
}

function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let sample: SampleRecord[] | null = null;
function sampleRecords(): SampleRecord[] {
  if (sample) return sample;
  const r = rng(20261220);
  const rows: SampleRecord[] = [];
  for (let i = 0; i < 620; i++) {
    // Recent-heavy, like a growing app, with enough history for yearly ranges.
    const age = Math.floor(Math.pow(r(), 1.5) * 365);
    const country = r() < 0.3 ? "IE" : "GB";
    const kind = r() < 0.72 ? "vaccine" : r() < 0.55 ? "deworming" : r() < 0.8 ? "flea_tick" : "other";
    // The card-first flow gets better at its job over time, without ever
    // becoming perfect.
    const maturity = 1 - age / 365;
    const roll = r();
    const vetCard = 0.34 + maturity * 0.2;
    const schedule = country === "GB" ? 0.13 : 0;
    const guidance = country === "IE" ? 0.17 : 0.07;
    const noDate = 0.2 - maturity * 0.08;
    const source: VaccineDateSource =
      roll < vetCard ? "vet_card"
      : roll < vetCard + schedule ? "country_schedule"
      : roll < vetCard + schedule + guidance ? "general_guidance"
      : roll < 1 - noDate ? "owner_record"
      : "no_date";
    rows.push({
      createdAt: addDays(today(), -age), country, kind, source,
      cardAttached: source === "vet_card" ? r() < 0.78 : source === "no_date" ? r() < 0.35 : r() < 0.18,
      // Ireland has no catalogue to pick from, so Irish names are freehand.
      catalogue: country === "GB" ? r() < 0.74 : false,
      superseded: age > 150 && r() < 0.16,
    });
  }
  sample = rows;
  return rows;
}

function bucket(rows: SampleRecord[], kindRows: SampleRecord[]): VaccineStatsBucket {
  const vaccines = rows.filter((x) => x.kind === "vaccine");
  const bySource = emptySourceCounts();
  for (const x of vaccines) bySource[x.source]++;
  const countries = [...new Set(vaccines.map((x) => x.country))].sort();
  return {
    total: vaccines.length, bySource,
    cardAttached: vaccines.filter((x) => x.cardAttached).length,
    catalogue: vaccines.filter((x) => x.catalogue).length,
    freeText: vaccines.filter((x) => !x.catalogue).length,
    byCountry: countries.map((country) => {
      const own = vaccines.filter((x) => x.country === country);
      const counts = emptySourceCounts();
      for (const x of own) counts[x.source]++;
      return {
        country, total: own.length, bySource: counts,
        cardAttached: own.filter((x) => x.cardAttached).length,
        catalogue: own.filter((x) => x.catalogue).length,
        freeText: own.filter((x) => !x.catalogue).length,
      };
    }),
    byKind: Object.fromEntries(
      ["vaccine", "deworming", "flea_tick", "other"].map((k) => [k, kindRows.filter((x) => x.kind === k).length]),
    ),
  };
}

export function demoVaccineSourceStats(range: DateRange): VaccineSourceStats {
  const all = sampleRecords();
  const created = all.filter((x) => x.createdAt >= range.start && x.createdAt < range.end);
  const active = all.filter((x) => !x.superseded);
  return {
    available: true,
    created: bucket(created, created),
    current: bucket(active, active),
    currentTotal: all.filter((x) => x.kind === "vaccine").length,
    currentSuperseded: all.filter((x) => x.kind === "vaccine" && x.superseded).length,
  };
}

/** Break-glass sample: one card date, one suggestion, one honest gap. */
export function demoPetVaccines(species: "dog" | "cat"): PetVaccineRecord[] {
  const core = species === "dog"
    ? { name: "DHPPi", covers: "Distemper, hepatitis, parvovirus, parainfluenza" }
    : { name: "RCP", covers: "Cat flu and panleukopenia" };
  return [
    { name: core.name, kind: "vaccine", coversText: core.covers,
      dateGiven: addDays(today(), -300), nextDue: addDays(today(), 65),
      source: "vet_card", cardAttached: true, fromCatalogue: true, superseded: false, sourceUrl: null },
    { name: species === "dog" ? "L4" : "FeLV", kind: "vaccine",
      coversText: species === "dog" ? "Leptospirosis" : "Feline leukaemia",
      dateGiven: addDays(today(), -300), nextDue: addDays(today(), 65),
      source: "general_guidance", cardAttached: true, fromCatalogue: true, superseded: false, sourceUrl: null },
    { name: "Worming (from the rescue paperwork)", kind: "deworming", coversText: null,
      dateGiven: addDays(today(), -95), nextDue: null,
      source: "no_date", cardAttached: false, fromCatalogue: false, superseded: false, sourceUrl: null },
  ];
}
