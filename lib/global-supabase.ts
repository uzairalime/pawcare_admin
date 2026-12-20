// Live global adapter, against migration 0015 as written: countries,
// country_packs, legal_profiles, admin_transition_country_pack(), plus the
// review tables that were already there. Writes go through RLS policies
// (content.write / config.publish) and the transition RPC, so the audit
// triggers and reference_reviews see everything this screen does.
//
// 0016 landed the pitch/sellable columns, admin_country_signals() and the
// "not verified" events, so the controls this adapter used to disable now
// light up on their own — detection stayed, because a project without
// 0016 should still get honest screens rather than errors. The offering
// table is the one ask still missing, and it still says so.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  PRODUCT_IDS, PROMOTION_DEFAULT, validateCountry, validateLegalProfile, validatePackPublish,
  type Country, type GlobalData, type GlobalRepository, type LegalProfile,
  type PackRow, type PackVersion, type PaymentsData, type Pitch,
} from "./global";
import type { DateRange } from "./types";

type Row = Record<string, unknown>;
const s = (v: unknown, d = "") => (v == null ? d : String(v));
const n = (v: unknown) => Number(v ?? 0);
const day = (v: unknown) => s(v).slice(0, 10);
const missingTable = (m: string) => /does not exist|schema cache|Could not find/i.test(m);

export class SupabaseGlobalRepository implements GlobalRepository {
  readonly mode = "supabase" as const;
  private db: SupabaseClient;
  constructor() {
    this.db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  }
  private async rows(table: string): Promise<{ rows: Row[]; missing: boolean }> {
    const { data, error } = await this.db.from(table).select("*").limit(5000);
    if (error) {
      if (missingTable(error.message)) return { rows: [], missing: true };
      throw new Error(`${table}: ${error.message}`);
    }
    return { rows: (data ?? []) as Row[], missing: false };
  }
  private async rpc<T = Row>(name: string, args: Row = {}): Promise<T> {
    const { data, error } = await this.db.rpc(name, args);
    if (error) throw new Error(error.hint ? `${error.hint} (${name}: ${error.message})` : `${name}: ${error.message}`);
    return data as T;
  }

  async global(): Promise<GlobalData> {
    const [countries, packs, legal, rules, vaccines] = await Promise.all([
      this.rows("countries"), this.rows("country_packs"), this.rows("legal_profiles"),
      this.rows("country_rules"), this.rows("vaccine_catalogue"),
    ]);
    const missing = [
      ...(countries.missing ? ["countries (migration 0015 isn’t applied here yet)"] : []),
      ...(packs.missing ? ["country_packs"] : []),
      ...(legal.missing ? ["legal_profiles"] : []),
    ];
    // Pitch/sellable columns may land later; detect, don’t assume.
    const flagsWritable = countries.rows.length > 0 && "premium_pitch" in countries.rows[0];
    if (!countries.missing && !flagsWritable)
      missing.push("premium_pitch / premium_sellable columns — pitch derives from tier until they exist");
    const derivedPitch = (r: Row): Pitch =>
      !r.store_available ? "soft" : s(r.tier) === "full" ? "full" : "soft";
    return {
      missing, paymentsFlagsWritable: flagsWritable,
      countries: countries.rows.map((r): Country => ({
        code: s(r.code), nameEn: s(r.name_en), tier: s(r.tier, "universal") as Country["tier"],
        defaultLocale: s(r.default_locale, "en"),
        defaultCurrency: r.default_currency ? s(r.default_currency) : null,
        defaultUnits: s(r.default_units, "metric") as Country["defaultUnits"],
        regions: Array.isArray(r.regions) ? (r.regions as Country["regions"]) : [],
        travelScheme: s(r.travel_scheme, "generic"),
        rabiesHome: s(r.rabies_home, "vet_date") as Country["rabiesHome"],
        legalProfileKey: s(r.legal_profile_key, "universal"),
        publicationStatus: s(r.publication_status, "published") as Country["publicationStatus"],
        storeAvailable: Boolean(r.store_available), supportPromised: Boolean(r.support_promised),
        officialTravelSourceUrl: r.official_travel_source_url ? s(r.official_travel_source_url) : null,
        pitch: (r.premium_pitch ? s(r.premium_pitch) : derivedPitch(r)) as Pitch,
        sellable: r.premium_sellable != null ? Boolean(r.premium_sellable) : Boolean(r.store_available),
        holdReason: r.store_hold_reason ? s(r.store_hold_reason) : null,
        notes: s(r.notes), updatedAt: day(r.updated_at),
      })).sort((a, b) => a.nameEn.localeCompare(b.nameEn)),
      packs: packs.rows.map((r): PackVersion => ({
        id: s(r.id), country: s(r.country_code), version: n(r.version),
        status: s(r.review_status, "draft") as PackVersion["status"],
        summary: s(r.summary), reviewer: r.reviewer_name ? s(r.reviewer_name) : null,
        tierAtPublish: s(r.tier_at_publish, "universal") as PackVersion["tierAtPublish"],
        createdAt: day(r.created_at), publishedAt: r.published_at ? day(r.published_at) : null,
      })),
      legalProfiles: legal.rows.map((r): LegalProfile => ({
        key: s(r.key), name: s(r.display_name),
        coolingOffDays: r.cooling_off_days == null ? null : n(r.cooling_off_days),
        refundDeadlineDays: r.refund_deadline_days == null ? null : n(r.refund_deadline_days),
        privacyRequestDays: n(r.privacy_request_days) || 30,
        incidentReportHours: r.incident_report_hours == null ? null : n(r.incident_report_hours),
        regulatorName: s(r.regulator_name), regulatorUrl: s(r.regulator_url),
        consumerAuthority: s(r.consumer_authority_name),
        supportEmail: r.support_email ? s(r.support_email) : null,
        withdrawalLabel: r.withdrawal_label ? s(r.withdrawal_label) : null,
        termsKey: s(r.terms_document_key, "terms"), privacyKey: s(r.privacy_document_key, "privacy"),
        refundKey: s(r.refund_document_key, "refund"), notes: s(r.notes),
      })),
      rows: [
        ...rules.rows.map((r): PackRow => ({
          id: s(r.id), kind: "country_rule", country: s(r.country_code), locale: s(r.locale, "en"),
          title: `${s(r.title)} (${s(r.rule_key)})`, detail: s(r.summary),
          status: s(r.review_status), source: s(r.source_url),
          checkedOn: r.checked_on ? day(r.checked_on) : null,
          region: r.region_code ? s(r.region_code) : null,
          species: r.species ? s(r.species) : null })),
        ...vaccines.rows.map((r): PackRow => ({
          id: s(r.id), kind: "vaccine", country: s(r.country_code), locale: "booklet",
          title: s(r.local_name),
          detail: [s(r.plain_name), r.typical_interval_months ? `typical ${n(r.typical_interval_months)} months` : "",
            r.travel_only ? "travel-only" : ""].filter(Boolean).join(" · "),
          status: s(r.review_status), source: "vaccine_catalogue",
          checkedOn: r.updated_at ? day(r.updated_at) : null, region: null,
          species: r.species ? s(r.species) : null })),
      ],
    };
  }

  async signals(range: DateRange) {
    // 0016's admin_country_signals(): one row per published country, real
    // "not verified" hits (one per person, surface and day), local-rules
    // tickets, sustained weeks, and the pack-promotion threshold from
    // config rather than a bundled guess. A project without 0016 falls
    // back to deriving what the user directory can answer honestly, with
    // the rest null — zero is a measurement, and missing isn't one.
    try {
      const out = await this.rpc<Row>("admin_country_signals",
        { p_start: `${range.start}T00:00:00Z`, p_end: `${range.end}T00:00:00Z` });
      const t = (out.pack_promotion_thresholds ?? {}) as Row;
      const all = (Array.isArray(out.countries) ? out.countries : []) as Row[];
      return {
        // The RPC answers for the whole registry; the screen wants the
        // countries someone actually lives in or asked from.
        rows: all
          .filter((r) => n(r.users_total) > 0 || n(r.pets) > 0
            || n(r.guidance_not_verified_hits) > 0 || n(r.local_rules_tickets) > 0)
          .map((r) => ({ country: s(r.code), signups: n(r.signups),
            activeHouseholds: n(r.active_households), activePets: n(r.pets),
            premiumHouseholds: n(r.premium_users),
            notVerifiedHits: n(r.guidance_not_verified_hits),
            hitsBySurface: (r.guidance_hits_by_surface && typeof r.guidance_hits_by_surface === "object"
              ? r.guidance_hits_by_surface : {}) as Record<string, number>,
            localRulesTickets: n(r.local_rules_tickets),
            weeksSustained: n(r.active_weeks),
            packSuggested: Boolean(r.pack_suggested) }))
          .sort((a, b) => b.activeHouseholds - a.activeHouseholds || b.notVerifiedHits - a.notVerifiedHits),
        threshold: { activeHouseholds: n(t.active_households) || PROMOTION_DEFAULT.activeHouseholds,
          minWeeksSustained: n(t.sustained_weeks) || PROMOTION_DEFAULT.minWeeksSustained,
          notVerifiedHits: n(t.guidance_hits) || PROMOTION_DEFAULT.notVerifiedHits,
          source: "config" as const },
        note: s(out.collection_note) || null,
      };
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (!/does not exist|schema cache|Could not find/i.test(m)) throw e;
    }
    const { rows, missing } = await this.rows("admin_user_directory");
    const by = new Map<string, ReturnType<typeof blank>>();
    const blank = (country: string) => ({ country, signups: 0, activeHouseholds: 0, activePets: 0,
      premiumHouseholds: 0, notVerifiedHits: null, hitsBySurface: undefined,
      localRulesTickets: null, weeksSustained: null, packSuggested: undefined });
    for (const r of rows) {
      const code = s(r.country_code) || "—";
      const x = by.get(code) ?? blank(code);
      if (day(r.joined_at) >= range.start && day(r.joined_at) < range.end) x.signups++;
      if (n(r.active_pets) > 0) x.activeHouseholds++;
      x.activePets += n(r.active_pets);
      if (r.premium) x.premiumHouseholds++;
      by.set(code, x);
    }
    return { rows: [...by.values()].sort((a, b) => b.activeHouseholds - a.activeHouseholds),
      threshold: PROMOTION_DEFAULT,
      note: missing ? "admin_user_directory isn’t readable with this role, so signals can’t be computed."
        : "This project doesn’t have 0016 yet, so these derive from the user directory. “Not verified” hits, local-rules tickets and sustained weeks aren’t collected here — that’s why they don’t read as zero." };
  }

  async payments(range: DateRange): Promise<PaymentsData> {
    const [products, subs, flags, hooks, refunds] = await Promise.all([
      this.rows("store_products"), this.rows("admin_subscribers"),
      this.rows("admin_refund_reconciliation"), this.rows("webhook_events"),
      this.rows("admin_refund_events"),
    ]);
    const notes: string[] = [];
    const connected = Boolean(process.env.NEXT_PUBLIC_REVENUECAT_PROJECT_ID) || products.rows.length > 0;
    if (!connected) notes.push("RevenueCat isn’t connected and no store products have synced. The products below are the locked ids and targets from the contract — nothing here is a store price.");
    notes.push("Revenue, MRR and churn are RevenueCat’s to compute from store truth. Summing synced subscription prices would invent a number, because a trial overwrites the row with 0.");
    if (subs.rows.some((r) => s(r.environment) === "sandbox"))
      notes.push("Sandbox rows exist. Since 0016 they grant nothing and no stat counts them — they’re named here so a person testing can see their rows landed somewhere.");

    const money = new Map<string, PaymentsData["money"][0]>();
    const bucket = (cur: string) => money.get(cur) ??
      money.set(cur, { currency: cur, subscribers: 0, refundedAmount: 0, refunds: 0, sandboxRows: 0 }).get(cur)!;
    const byCountry = new Map<string, PaymentsData["subscribersByCountry"][0]>();
    for (const r of subs.rows) {
      const cur = s(r.price_currency) || "—";
      const b = bucket(cur);
      if (s(r.environment) === "sandbox") b.sandboxRows++; else b.subscribers++;
      const key = `${s(r.country_code)}|${s(r.store)}|${cur}`;
      const x = byCountry.get(key) ?? { country: s(r.country_code) || "—", store: s(r.store), currency: cur, count: 0, sandbox: 0 };
      if (s(r.environment) === "sandbox") x.sandbox++; else x.count++;
      byCountry.set(key, x);
    }
    for (const r of refunds.rows) {
      // admin_refund_events names these refunded_at / price_amount /
      // price_currency. Reading the ledger's names here filtered every
      // refund out of every range, quietly.
      if (day(r.refunded_at) < range.start || day(r.refunded_at) >= range.end) continue;
      if (s(r.environment) === "sandbox") continue;
      const b = bucket(s(r.price_currency) || "—");
      b.refunds++; b.refundedAmount += n(r.price_amount);
    }
    const inRange = hooks.rows.filter((h) => day(h.received_at) >= range.start && day(h.received_at) < range.end);
    return {
      offering: { leadWithTrial: true, revenuecatConnected: connected,
        // No offering table in the schema yet. The screen explains; it
        // doesn’t offer a save that goes nowhere.
        writable: false,
        products: PRODUCT_IDS.map((p) => ({ ...p, offered: true, highlighted: p.kind === "annual",
          synced: products.rows.filter((r) => s(r.product_id) === p.productId).map((r) => ({
            store: s(r.store), storefront: s(r.storefront),
            amount: r.price_amount == null ? null : n(r.price_amount),
            currency: r.price_currency ? s(r.price_currency) : null,
            trialDays: r.trial_days == null ? null : n(r.trial_days),
            offered: Boolean(r.is_offered), syncedAt: day(r.synced_at) })) })) },
      money: [...money.values()], subscribersByCountry: [...byCountry.values()],
      flags: flags.rows.map((r) => {
        const detail = (r.detail && typeof r.detail === "object" ? r.detail : {}) as Row;
        return { flag: s(r.flag), severity: s(r.severity),
          detail: s(detail.explanation) || JSON.stringify(detail),
          country: detail.storefront_country_code ? s(detail.storefront_country_code)
            : r.country_code ? s(r.country_code) : null,
          currency: r.currency ? s(r.currency) : null,
          at: r.event_at ? day(r.event_at) : null };
      }),
      webhook: { processed: inRange.filter((h) => s(h.status) === "processed").length,
        failed: inRange.filter((h) => s(h.status) === "failed").length,
        ignored: inRange.filter((h) => s(h.status) === "ignored").length,
        lastAt: hooks.rows.map((h) => day(h.received_at)).sort().at(-1) ?? null },
      notes,
    };
  }

  async saveCountry(cn: Country, _reason: string) {
    const { countries, paymentsFlagsWritable } = await this.global();
    validateCountry(cn, countries, !countries.some((x) => x.code === cn.code));
    const row: Row = {
      code: cn.code, name_en: cn.nameEn, tier: cn.tier, default_locale: cn.defaultLocale,
      default_currency: cn.defaultCurrency, default_units: cn.defaultUnits, regions: cn.regions,
      travel_scheme: cn.travelScheme, rabies_home: cn.rabiesHome,
      legal_profile_key: cn.legalProfileKey, publication_status: cn.publicationStatus,
      store_available: cn.storeAvailable, support_promised: cn.supportPromised,
      official_travel_source_url: cn.officialTravelSourceUrl,
      ...(paymentsFlagsWritable ? { premium_pitch: cn.pitch, premium_sellable: cn.sellable,
        store_hold_reason: cn.holdReason } : {}),
    };
    const { error } = await this.db.from("countries").upsert(row, { onConflict: "code" });
    if (error) throw new Error(`countries: ${error.message}. Writing the registry needs content.write and a TOTP-verified session.`);
  }

  async savePackDraft(input: { country: string; summary: string; reviewer: string | null;
      tierAtPublish: PackVersion["tierAtPublish"]; versionId?: string }) {
    if (input.summary.trim().length < 10)
      throw new Error("A pack summary needs at least ten characters — SQL checks the same thing. Say what it covers and what it doesn’t.");
    if (input.versionId) {
      const { data, error } = await this.db.from("country_packs")
        .update({ summary: input.summary, reviewer_name: input.reviewer, tier_at_publish: input.tierAtPublish })
        .eq("id", input.versionId).select("*").maybeSingle();
      if (error) throw new Error(`country_packs: ${error.message}`);
      if (!data) throw new Error("That pack couldn’t be edited. The policy only edits drafts and packs in review — make a new version instead.");
      return this.pack(data as Row);
    }
    const { rows } = await this.rows("country_packs");
    const version = Math.max(0, ...rows.filter((r) => s(r.country_code) === input.country).map((r) => n(r.version))) + 1;
    const { data, error } = await this.db.from("country_packs")
      .insert({ country_code: input.country, version, summary: input.summary,
        reviewer_name: input.reviewer, tier_at_publish: input.tierAtPublish, review_status: "draft" })
      .select("*").maybeSingle();
    if (error) throw new Error(`country_packs: ${error.message}`);
    return this.pack(data as Row);
  }
  private pack(r: Row): PackVersion {
    return { id: s(r.id), country: s(r.country_code), version: n(r.version),
      status: s(r.review_status, "draft") as PackVersion["status"], summary: s(r.summary),
      reviewer: r.reviewer_name ? s(r.reviewer_name) : null,
      tierAtPublish: s(r.tier_at_publish, "universal") as PackVersion["tierAtPublish"],
      createdAt: day(r.created_at), publishedAt: r.published_at ? day(r.published_at) : null };
  }

  async transitionPack(id: string, to: PackVersion["status"], reason: string, reviewer?: string | null) {
    if (to === "published") {
      // The one gate SQL doesn't have: full guidance needs a reviewed
      // catalogue and a travel scheme, so a tier label can't outrun data.
      const data = await this.global();
      const pack = data.packs.find((x) => x.id === id);
      if (!pack) throw new Error("Country pack not found");
      validatePackPublish({ ...pack, reviewer: reviewer?.trim() || pack.reviewer },
        data.rows, data.countries.find((c) => c.code === pack.country));
    }
    await this.rpc("admin_transition_country_pack", { p_pack_id: id, p_to_status: to,
      p_reviewer_name: reviewer?.trim() || null, p_notes: reason || null });
  }
  async rollbackPack(country: string, toVersion: number, reason: string, reviewer?: string | null) {
    if (reason.trim().length < 4) throw new Error("A rollback needs its reason. It goes in the audit log beside the pack it replaced.");
    const { rows } = await this.rows("country_packs");
    const old = rows.find((r) => s(r.country_code) === country && n(r.version) === toVersion);
    if (!old) throw new Error("That version doesn’t exist.");
    if (s(old.review_status) === "published") throw new Error("That version is already the published one.");
    if (s(old.review_status) !== "retired")
      throw new Error("You can only roll back to a version owners have actually seen — retired ones.");
    await this.transitionPack(s(old.id), "approved", `Rollback: ${reason}`, reviewer);
    await this.transitionPack(s(old.id), "published", `Rollback: ${reason}`, reviewer);
  }

  async saveLegalProfile(p: LegalProfile, _reason: string) {
    validateLegalProfile(p);
    const { error } = await this.db.from("legal_profiles").upsert({
      key: p.key, display_name: p.name, cooling_off_days: p.coolingOffDays,
      refund_deadline_days: p.refundDeadlineDays, privacy_request_days: p.privacyRequestDays,
      incident_report_hours: p.incidentReportHours, regulator_name: p.regulatorName || null,
      regulator_url: p.regulatorUrl || null, consumer_authority_name: p.consumerAuthority || null,
      support_email: p.supportEmail, withdrawal_label: p.withdrawalLabel,
      terms_document_key: p.termsKey, privacy_document_key: p.privacyKey,
      refund_document_key: p.refundKey, notes: p.notes || null,
    }, { onConflict: "key" });
    if (error) throw new Error(`legal_profiles: ${error.message}. Writing legal profiles needs config.publish.`);
  }

  async saveOffering(): Promise<void> {
    throw new Error("There’s no offering table in the schema yet, so this can’t save anywhere real. The shape is in docs/global-admin-payments-contract.md; until it lands, product order lives in RevenueCat’s offering.");
  }
  async setProductOffered(store: string, productId: string, storefront: string, offered: boolean) {
    // 0016 gave the RPC a storefront, so this flips the row the toggle sits
    // on and nothing else. Null would mean the deliberate everywhere case,
    // and the screen never asks for that by accident.
    await this.rpc("admin_set_product_offered", { p_store: store, p_product_id: productId,
      p_is_offered: offered, p_storefront: storefront || null });
  }
}
