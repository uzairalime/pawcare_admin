// Demo global data, shaped like migration 0015: every ISO code in the
// registry, GB the only full pack, Ireland missing its catalogue on
// purpose, store availability on for GB/IE alone. Counts are invented,
// because demo mode exists to exercise the screens; validation is the
// shared validation, so demo can’t teach a save live would refuse.
import {
  PRODUCT_IDS, PROMOTION_DEFAULT, allCountryCodes, countryName, validateCountry,
  validateLegalProfile, validatePackPublish, type Country, type GlobalData,
  type GlobalRepository, type LegalProfile, type PackRow, type PackVersion, type PaymentsData,
} from "./global";
import { addDays, today } from "./range";
import type { DateRange } from "./types";

const OVERRIDES: Record<string, Partial<Country>> = {
  GB: { tier: "full", defaultLocale: "en-GB", defaultCurrency: "GBP", travelScheme: "gb_ahc",
    rabiesHome: "travel_only", legalProfileKey: "gb", storeAvailable: true, supportPromised: true,
    pitch: "full", sellable: true,
    regions: [{ code: "ENG", name: "England" }, { code: "SCT", name: "Scotland" },
      { code: "WLS", name: "Wales" }, { code: "NIR", name: "Northern Ireland" }],
    notes: "The marketed launch. England’s cat-chip deadline is a region row, not a code branch." },
  IE: { tier: "basics", defaultLocale: "en-IE", defaultCurrency: "EUR", travelScheme: "eu_passport",
    rabiesHome: "travel_only", legalProfileKey: "ie", storeAvailable: true, supportPromised: true,
    pitch: "soft", sellable: true,
    notes: "No reviewed vaccine catalogue yet, deliberately. The pitch stays soft until Irish booklet names are checked." },
  NL: { defaultLocale: "nl-NL", defaultCurrency: "EUR", travelScheme: "eu_passport", legalProfileKey: "eu",
    notes: "Wave 0 candidate: English core listed without marketing. Early Dutch users tell us whether the core retains without a pack." },
  SE: { defaultLocale: "sv-SE", defaultCurrency: "SEK", travelScheme: "eu_passport", legalProfileKey: "eu" },
  DK: { defaultLocale: "da-DK", defaultCurrency: "DKK", travelScheme: "eu_passport", legalProfileKey: "eu" },
  NO: { defaultLocale: "nb-NO", defaultCurrency: "NOK" },
  FI: { defaultLocale: "fi-FI", defaultCurrency: "EUR", travelScheme: "eu_passport", legalProfileKey: "eu" },
  AU: { defaultLocale: "en-AU", defaultCurrency: "AUD",
    notes: "Wave 1. No domestic rabies, English, high spend. Import quarantine is the trap — the first pack covers domestic travel and NZ and says so." },
  NZ: { defaultLocale: "en-NZ", defaultCurrency: "NZD", notes: "Wave 1. NZ law is unverified in the research; don’t borrow Australia’s answers." },
  CA: { defaultLocale: "en-CA", defaultCurrency: "CAD", notes: "Wave 2. Quebec adds Law 25 plus French." },
  US: { defaultLocale: "en-US", defaultCurrency: "USD", defaultUnits: "imperial", pitch: "hidden",
    notes: "Waits for its lite pack. Apple’s rating summary is cumulative, so 1-stars about rabies rules would still sit in the average at pack launch." },
  DE: { defaultLocale: "de-DE", defaultCurrency: "EUR", travelScheme: "eu_passport", legalProfileKey: "eu",
    notes: "Wave 3. German isn’t a translation job: Impressum, AGB, Widerrufsbelehrung, two buttons, SHPPiL on the card." },
  AT: { defaultLocale: "de-AT", defaultCurrency: "EUR", travelScheme: "eu_passport", legalProfileKey: "eu" },
  FR: { defaultLocale: "fr-FR", defaultCurrency: "EUR", travelScheme: "eu_passport", legalProfileKey: "eu" },
  PK: { defaultLocale: "ur-PK", defaultCurrency: "PKR",
    notes: "Home. The core works; there’s no verified pack and the app shouldn’t pretend otherwise." },
  BR: { defaultLocale: "pt-BR", defaultCurrency: "BRL", pitch: "hidden",
    holdReason: "Google withholds 25% of the customer price by default (15% IRRF + 10% CIDE), before commission. Revenue has to justify treaty paperwork first." },
  KR: { defaultLocale: "ko-KR", defaultCurrency: "KRW", pitch: "hidden",
    holdReason: "PIPA, alternative-payment duties and Korean consumer law, for a market we can’t support in Korean yet." },
  CN: { defaultLocale: "zh-CN", defaultCurrency: "CNY", pitch: "hidden",
    holdReason: "Mainland distribution needs local licences and a partner. Not a switch we can flip." },
  RU: { defaultLocale: "ru-RU", defaultCurrency: "RUB", pitch: "hidden",
    holdReason: "Store payments and payouts aren’t reliable there, and data-localisation law applies." },
  VN: { defaultLocale: "vi-VN", defaultCurrency: "VND", pitch: "hidden",
    holdReason: "Local licensing and data-protection duties out of proportion to likely revenue." },
};

const seedCountries = (): Country[] => allCountryCodes().map((code) => ({
  code, nameEn: countryName(code), tier: "universal" as const, defaultLocale: "en",
  defaultCurrency: null, defaultUnits: ["US", "LR", "MM"].includes(code) ? "imperial" as const : "metric" as const,
  regions: [], travelScheme: "generic", rabiesHome: "vet_date" as const,
  legalProfileKey: "universal", publicationStatus: "published" as const,
  storeAvailable: false, supportPromised: false, officialTravelSourceUrl: null,
  pitch: "soft" as const, sellable: false, holdReason: null, notes: "", updatedAt: today(),
  ...OVERRIDES[code],
})).sort((a, b) => a.nameEn.localeCompare(b.nameEn));

function seedRows(): PackRow[] {
  const r = (p: Partial<PackRow> & { id: string; title: string }): PackRow => ({
    kind: "country_rule", country: "GB", locale: "en", detail: "", status: "published",
    source: "gov.uk", checkedOn: addDays(today(), -25), region: null, species: null, ...p });
  return [
    r({ id: "gb-ahc", title: "Animal Health Certificate (ahc_window)", detail: "Issued within 10 days of entry; chip before rabies." }),
    r({ id: "gb-tape", title: "Tapeworm treatment before entry", detail: "24–120 hours before arrival, dogs." }),
    r({ id: "gb-chip-eng", title: "Cats microchipped by 20 weeks", detail: "England only.", region: "ENG", species: "cat" }),
    r({ id: "gb-rabies", title: "Rabies is travel-only at home", detail: "No domestic requirement; never “overdue” at home." }),
    r({ id: "gb-dhppi", kind: "vaccine", title: "DHPPi", detail: "Distemper, hepatitis, parvo, parainfluenza · typical 12 months", source: "WSAVA / NOAH", species: "dog" }),
    r({ id: "gb-l4", kind: "vaccine", title: "L4", detail: "Leptospirosis · typical 12 months", source: "NOAH", species: "dog" }),
    r({ id: "gb-rcp", kind: "vaccine", title: "RCP", detail: "Panleukopenia, calicivirus, herpesvirus", source: "WSAVA", species: "cat" }),
    r({ id: "gb-kc", kind: "vaccine", title: "Kennel cough", detail: "Bordetella, intranasal", status: "in_review", source: "NOAH", species: "dog" }),
    r({ id: "ie-passport", country: "IE", title: "EU pet passport (eu_passport)", detail: "Section V carries valid-from and valid-until per the manufacturer.", source: "gov.ie" }),
    r({ id: "ie-tape", country: "IE", title: "Tapeworm entry treatment", detail: "Before entry from most countries.", source: "gov.ie", species: "dog" }),
    // Deliberately no Irish catalogue: that’s the real state, and the
    // preview’s job is to make the gap impossible to miss.
    r({ id: "de-shppil", country: "DE", kind: "vaccine", title: "SHPPiL",
      detail: "Staupe, Hepatitis, Parvovirose, Parainfluenza, Leptospirose", status: "draft",
      source: "Demo draft — not reviewed", species: "dog" }),
    r({ id: "de-rule-de", country: "DE", locale: "de", title: "Tollwut (Demo-Entwurf)",
      detail: "Deutscher Entwurf, nicht geprüft.", status: "draft", source: "Demo" }),
  ];
}

const lp = (p: Partial<LegalProfile> & { key: string; name: string }): LegalProfile => ({
  coolingOffDays: null, refundDeadlineDays: null, privacyRequestDays: 30, incidentReportHours: null,
  regulatorName: "your national data protection authority", regulatorUrl: "", consumerAuthority: "",
  supportEmail: null, withdrawalLabel: null, termsKey: "terms", privacyKey: "privacy",
  refundKey: "refund", notes: "", ...p });
const seedLegal = (): LegalProfile[] => [
  lp({ key: "gb", name: "United Kingdom", coolingOffDays: 14, refundDeadlineDays: 14, incidentReportHours: 72,
    regulatorName: "Information Commissioner’s Office (ICO)", regulatorUrl: "https://ico.org.uk",
    consumerAuthority: "Competition and Markets Authority (CMA)", withdrawalLabel: "Cancel and get a refund",
    notes: "UK subscription-law commencement date still needs checking before copy asserts one." }),
  lp({ key: "ie", name: "Ireland (EU)", coolingOffDays: 14, refundDeadlineDays: 14, incidentReportHours: 72,
    regulatorName: "Data Protection Commission", regulatorUrl: "https://www.dataprotection.ie",
    consumerAuthority: "Competition and Consumer Protection Commission",
    withdrawalLabel: "Withdraw from contract here",
    notes: "EU withdrawal-function label needs checking against Irish wording." }),
  lp({ key: "eu", name: "European Union", coolingOffDays: 14, refundDeadlineDays: 14, incidentReportHours: 72,
    withdrawalLabel: "Withdraw from contract here",
    notes: "Regulator stays generic until a country pack names its own. Germany has two buttons, not one." }),
  lp({ key: "universal", name: "Everywhere else",
    notes: "GDPR-grade rights by PawCare choice, not by local law. No statutory cooling-off is claimed; the goodwill promise applies." }),
];

export class DemoGlobalRepository implements GlobalRepository {
  readonly mode = "demo" as const;
  private countries = seedCountries();
  private rows = seedRows();
  private legal = seedLegal();
  private packs: PackVersion[] = [
    { id: "gb-1", country: "GB", version: 1, status: "published", tierAtPublish: "full", reviewer: null,
      summary: "Published microchip, rabies-at-home, Animal Health Certificate and tapeworm rules with sources, plus the GB booklet vaccine list. Catalogue intervals have not had a named vet review yet.",
      createdAt: addDays(today(), -30), publishedAt: addDays(today(), -25) },
    { id: "ie-1", country: "IE", version: 1, status: "published", tierAtPublish: "basics", reviewer: null,
      summary: "Published EU pet passport and tapeworm-entry rules. No reviewed vaccine catalogue yet, deliberately.",
      createdAt: addDays(today(), -28), publishedAt: addDays(today(), -25) },
    { id: "de-1", country: "DE", version: 1, status: "draft", tierAtPublish: "basics", reviewer: null,
      summary: "Wave 3 sketch (demo). SHPPiL drafted, nothing reviewed, no German legal copy.",
      createdAt: addDays(today(), -6), publishedAt: null },
  ];
  private offering = { leadWithTrial: true,
    products: PRODUCT_IDS.map((p) => ({ productId: p.productId, offered: true, highlighted: p.kind === "annual" })) };
  private syncedOffered = new Map<string, boolean>();

  async global(): Promise<GlobalData> {
    return structuredClone({ countries: this.countries, packs: this.packs, rows: this.rows,
      legalProfiles: this.legal, missing: [], paymentsFlagsWritable: true });
  }

  async signals(_range: DateRange) {
    const s = (country: string, signups: number, h: number, pets: number, prem: number,
      hits: number, tickets: number, weeks: number) => ({ country, signups, activeHouseholds: h,
      activePets: pets, premiumHouseholds: prem, notVerifiedHits: hits, localRulesTickets: tickets,
      weeksSustained: weeks });
    return { threshold: PROMOTION_DEFAULT,
      note: "Demo counts, including “not verified” hits so the column can be judged. Live, that event isn’t collected yet and the screen says so instead of printing zero.",
      rows: [
        s("GB", 412, 1840, 2610, 168, 0, 3, 12), s("IE", 96, 420, 590, 31, 214, 9, 10),
        s("NL", 88, 338, 461, 0, 187, 6, 5), s("SE", 41, 152, 201, 0, 74, 2, 3),
        s("DK", 22, 84, 109, 0, 38, 1, 2), s("NO", 18, 67, 88, 0, 29, 0, 2),
        s("FI", 12, 44, 61, 0, 17, 0, 1), s("AU", 30, 96, 140, 0, 61, 4, 2),
        s("PK", 9, 31, 38, 0, 12, 0, 1), s("DE", 14, 52, 70, 0, 44, 2, 1),
      ] };
  }

  async payments(_range: DateRange): Promise<PaymentsData> {
    const synced = (productId: string) => {
      if (productId.endsWith("lifetime")) return [];
      const monthly = productId.endsWith("monthly");
      const rows = [
        ["app_store", "GBR", monthly ? 4.99 : 29.99, "GBP", 7],
        ["app_store", "IRL", monthly ? 4.99 : 29.99, "EUR", 7],
        ["play_store", "GB", monthly ? 4.99 : 29.99, "GBP", 7],
        ["play_store", "IE", monthly ? 4.99 : 29.99, "EUR", 7],
      ] as const;
      return rows.map(([store, storefront, amount, currency, trialDays]) => ({
        store, storefront, amount, currency, trialDays,
        offered: this.syncedOffered.get(`${store}|${productId}|${storefront}`) ?? true,
        syncedAt: addDays(today(), -2) }));
    };
    return {
      offering: { leadWithTrial: this.offering.leadWithTrial, revenuecatConnected: true, writable: true,
        products: PRODUCT_IDS.map((p) => ({ ...p,
          ...(this.offering.products.find((x) => x.productId === p.productId) ?? { offered: true, highlighted: false }),
          synced: synced(p.productId) })) },
      money: [
        { currency: "GBP", subscribers: 168, refundedAmount: 89.97, refunds: 3, sandboxRows: 4 },
        { currency: "EUR", subscribers: 31, refundedAmount: 29.99, refunds: 1, sandboxRows: 0 },
      ],
      flags: [
        { flag: "access_active_after_latest_refund", severity: "high", country: "GB", currency: "GBP",
          at: addDays(today(), -2), detail: "Demo: has_premium still answers true after a latest-period refund. If an active grant explains it, this is fine; otherwise entitlement outlived the money." },
        { flag: "storefront_country_mismatch", severity: "low", country: "NL", currency: "GBP",
          at: addDays(today(), -5), detail: "Demo: profile says Netherlands, the store account bought in GBP. Mostly expats — a signal to show, not an error to fix." },
      ],
      subscribersByCountry: [
        { country: "GB", store: "app_store", currency: "GBP", count: 121, sandbox: 3 },
        { country: "GB", store: "play_store", currency: "GBP", count: 47, sandbox: 1 },
        { country: "IE", store: "app_store", currency: "EUR", count: 24, sandbox: 0 },
        { country: "IE", store: "play_store", currency: "EUR", count: 7, sandbox: 0 },
      ],
      webhook: { processed: 214, failed: 1, ignored: 6, lastAt: today() },
      notes: ["Demo data. Revenue, MRR and churn stay RevenueCat’s to compute from store truth — this screen shows subscribers and refunds per currency, and never adds pounds to euros."],
    };
  }

  async saveCountry(cn: Country, _reason: string) {
    const i = this.countries.findIndex((x) => x.code === cn.code);
    validateCountry(cn, this.countries, i < 0);
    const row = { ...structuredClone(cn), updatedAt: today() };
    if (i < 0) this.countries.push(row); else this.countries[i] = row;
  }

  async savePackDraft(input: { country: string; summary: string; reviewer: string | null;
      tierAtPublish: PackVersion["tierAtPublish"]; versionId?: string }) {
    if (input.summary.trim().length < 10)
      throw new Error("A pack summary needs at least ten characters — SQL checks the same thing. Say what it covers and what it doesn’t.");
    if (input.versionId) {
      const p = this.packs.find((x) => x.id === input.versionId);
      if (!p) throw new Error("That pack version doesn’t exist any more. Refresh and try again.");
      if (!["draft", "in_review"].includes(p.status))
        throw new Error("The live policy only edits drafts and packs in review. Anything owners have seen changes by making a new version.");
      Object.assign(p, { summary: input.summary, reviewer: input.reviewer, tierAtPublish: input.tierAtPublish });
      return structuredClone(p);
    }
    const version = Math.max(0, ...this.packs.filter((p) => p.country === input.country).map((p) => p.version)) + 1;
    const pack: PackVersion = { id: `${input.country.toLowerCase()}-${version}-${Date.now()}`,
      country: input.country, version, status: "draft", summary: input.summary,
      reviewer: input.reviewer, tierAtPublish: input.tierAtPublish,
      createdAt: today(), publishedAt: null };
    this.packs.push(pack);
    return structuredClone(pack);
  }

  /** Mirrors admin_transition_country_pack(), including its gates. */
  async transitionPack(id: string, to: PackVersion["status"], _reason: string, reviewer?: string | null) {
    const p = this.packs.find((x) => x.id === id);
    if (!p) throw new Error("Country pack not found");
    if (to === "published" && !["approved", "published"].includes(p.status))
      throw new Error(`Publish needs an approved pack first (currently ${p.status})`);
    const named = (reviewer?.trim() || p.reviewer?.trim() || "");
    if (["approved", "published"].includes(to) && p.tierAtPublish !== "universal" && named.length < 3)
      throw new Error("A pack that claims local guidance needs the reviewing vet named");
    if (to === "published") {
      validatePackPublish({ ...p, reviewer: named || null }, this.rows,
        this.countries.find((c) => c.code === p.country));
      // One country only. Everyone else’s published pack doesn’t move.
      for (const x of this.packs)
        if (x.country === p.country && x.status === "published" && x.id !== p.id) x.status = "retired";
      p.publishedAt = today();
      const cn = this.countries.find((x) => x.code === p.country);
      if (cn) cn.tier = p.tierAtPublish;
    }
    if (named) p.reviewer = named;
    p.status = to;
  }

  /** Rollback is re-approving and republishing a retired version, with the
   *  same paper trail — exactly what 0015 describes. */
  async rollbackPack(country: string, toVersion: number, reason: string, reviewer?: string | null) {
    if (reason.trim().length < 4) throw new Error("A rollback needs its reason. It goes in the audit log beside the pack it replaced.");
    const old = this.packs.find((p) => p.country === country && p.version === toVersion);
    if (!old) throw new Error("That version doesn’t exist.");
    if (old.status === "published") throw new Error("That version is already the published one.");
    if (old.status !== "retired") throw new Error("You can only roll back to a version owners have actually seen — retired ones.");
    await this.transitionPack(old.id, "approved", `Rollback: ${reason}`, reviewer);
    await this.transitionPack(old.id, "published", `Rollback: ${reason}`, reviewer);
  }

  async saveLegalProfile(p: LegalProfile, _reason: string) {
    validateLegalProfile(p);
    const i = this.legal.findIndex((x) => x.key === p.key);
    if (i < 0) this.legal.push(structuredClone(p)); else this.legal[i] = structuredClone(p);
  }

  async saveOffering(o: { products: { productId: string; offered: boolean; highlighted: boolean }[];
      leadWithTrial: boolean }, _reason: string) {
    if (!o.products.some((p) => p.offered))
      throw new Error("An offering with nothing offered is a paywall with no products. Turn Premium off per country instead — that’s the honest switch.");
    if (o.products.filter((p) => p.highlighted && p.offered).length > 1)
      throw new Error("Highlight one plan. Two “best value” badges is how a paywall starts lying.");
    this.offering = structuredClone(o);
  }

  async setProductOffered(store: string, productId: string, storefront: string, offered: boolean) {
    this.syncedOffered.set(`${store}|${productId}|${storefront}`, offered);
  }
}
