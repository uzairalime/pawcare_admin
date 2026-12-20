"use client";
// Countries: the registry from migration 0015, the pack versions beside the
// review tables, the signals that say which pack to build next, and the
// legal profiles. A country with no pack isn’t broken here — it’s universal,
// and the preview says exactly what its owners get and what’s missing.
import { useMemo, useState } from "react";
import { invalidate, qk, useQuery } from "@/lib/cache";
import {
  TIER_LABEL, TIER_MEANING, TRAVEL_LABEL, TRAVEL_SCHEMES, countryLabel, countryName,
  packGaps, promotionVerdict, type Country, type GlobalData, type LegalProfile,
  type PackVersion, type Tier,
} from "@/lib/global";
import { globalRepo } from "@/lib/global-repo";
import { useRange } from "@/lib/range";
import { Field, TierPill, useRegistry } from "@/components/global-ui";
import {
  Card, Empty, Grid, Loading, Modal, Notice, Page, Pill, ReasonButton, Table, Tabs,
  Toggle, fmtDate, toast, toneFor,
} from "@/components/ui";

type Tab = "registry" | "packs" | "signals" | "legal";
const refresh = () => { invalidate("global"); invalidate("global-signals"); };

export default function CountriesPage() {
  const [tab, setTab] = useState<Tab>("registry");
  const [selected, setSelected] = useState("GB");
  const { data, error } = useRegistry();
  if (!data) return <Page title="Countries" sub="Country is published data now, not a release.">
    <Loading error={error} /></Page>;
  const storeOn = data.countries.filter((c) => c.storeAvailable);
  return (
    <Page title="Countries"
      sub="One global app whose engine is the owner’s own record. The registry says what each country gets; a pack is what makes a place feel finished, not what makes everywhere else feel broken.">
      {data.missing.length > 0 && <Notice tone="amber">
        <b>Waiting on the backend:</b> {data.missing.join(" · ")}. Everything else on this
        screen reads the real tables, and controls that need a missing piece say so
        instead of saving into the air.</Notice>}
      <div className="stat-list" style={{ marginBottom: 16 }}>
        <div><span>Countries in the registry</span><b>{data.countries.length}</b></div>
        <div><span>Full guidance</span><b>{data.countries.filter((c) => c.tier === "full").length}</b></div>
        <div><span>Localised basics</span><b>{data.countries.filter((c) => c.tier === "basics").length}</b></div>
        <div><span>Store-available (the deliberate switch)</span><b>{storeOn.map((c) => c.code).join(" · ") || "none"}</b></div>
        <div><span>Published packs</span><b>{data.packs.filter((p) => p.status === "published").length}</b></div>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: "registry", label: "Registry" },
        { key: "packs", label: "Packs & preview" },
        { key: "signals", label: "Promotion signals" },
        { key: "legal", label: "Legal profiles" },
      ]} />
      {tab === "registry" && <Registry data={data} onOpen={(code) => { setSelected(code); setTab("packs"); }} />}
      {tab === "packs" && <Packs data={data} selected={selected} setSelected={setSelected} />}
      {tab === "signals" && <Signals data={data} onOpen={(code) => { setSelected(code); setTab("packs"); }} />}
      {tab === "legal" && <Legal data={data} />}
    </Page>
  );
}

// --- Registry ---------------------------------------------------------------

function Registry({ data, onOpen }: { data: GlobalData; onOpen: (code: string) => void }) {
  const [q, setQ] = useState("");
  const [tier, setTier] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<Country | null>(null);
  const rows = useMemo(() => data.countries.filter((c) => {
    const hay = `${c.code} ${c.nameEn} ${c.notes}`.toLowerCase();
    const interesting = c.tier !== "universal" || c.storeAvailable || c.holdReason || c.notes;
    return (!q || hay.includes(q.toLowerCase())) && (!tier || c.tier === tier)
      && (showAll || q || tier || interesting);
  }), [data, q, tier, showAll]);

  return <>
    <Notice tone="teal"><b>Presence claims nothing clinical.</b> Every ISO code is in the
      registry so the picker can offer it; tier, store availability and promised support
      are separate switches, and only the store one puts PawCare in front of strangers.
      Guidance is computed from published rows, so promoting a tier without content
      changes a label and nothing an owner is told.</Notice>
    <div className="filters">
      <input type="search" placeholder="Search country, code or note…" value={q}
        onChange={(e) => setQ(e.target.value)} aria-label="Search countries" />
      <select value={tier} onChange={(e) => setTier(e.target.value)} aria-label="Tier">
        <option value="">All tiers</option>
        {(Object.keys(TIER_LABEL) as Tier[]).map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
      </select>
      <button className="btn small" onClick={() => setShowAll(!showAll)}>
        {showAll ? "Show the ones that matter" : `Show all ${data.countries.length}`}</button>
      <span className="muted small">{rows.length} shown. Adding a country isn’t a thing any
        more — the codes all exist; you edit the row and build its pack.</span>
    </div>
    <Card>
      {rows.length === 0 ? <Empty text="No country matches that. The registry holds every ISO code, so check the spelling rather than the coverage." /> :
      <Table head={["Country", "Tier", "Store", "Support", "Travel", "Rabies at home", "Legal", "Pack", ""]}>
        {rows.map((c) => {
          const pack = data.packs.find((p) => p.country === c.code && p.status === "published");
          return <tr key={c.code}>
            <td><b>{countryLabel(c.code)}</b>
              <br /><span className="muted small">{c.defaultLocale} · {c.defaultCurrency ?? "currency: ask"} · {c.defaultUnits}
                {c.publicationStatus !== "published" ? ` · ${c.publicationStatus}` : ""}</span>
              {c.holdReason && <><br /><span className="small">⛔ {c.holdReason}</span></>}
              {c.notes && <><br /><span className="muted small">{c.notes}</span></>}</td>
            <td><TierPill tier={c.tier} /></td>
            <td>{c.storeAvailable ? <Pill tone="green">Available</Pill> : <span className="muted small">Not listed</span>}
              {c.sellable && c.storeAvailable && <><br /><span className="muted small">Premium {c.pitch} pitch</span></>}</td>
            <td>{c.supportPromised ? "Promised" : <span className="muted small">Best effort</span>}</td>
            <td className="small">{TRAVEL_LABEL[c.travelScheme] ?? c.travelScheme}</td>
            <td className="small">{c.rabiesHome === "travel_only" ? "Travel-only (published rule)" : "Vet’s date decides"}</td>
            <td className="small">{data.legalProfiles.find((l) => l.key === c.legalProfileKey)?.name ?? c.legalProfileKey}</td>
            <td className="small">{pack ? <>v{pack.version} · {fmtDate(pack.publishedAt)}</> : <span className="muted">Generic core</span>}</td>
            <td><div className="row" style={{ flexWrap: "nowrap" }}>
              <button className="btn small" onClick={() => onOpen(c.code)}>Pack</button>
              <button className="btn small" onClick={() => setEditing(structuredClone(c))}>Edit</button>
            </div></td>
          </tr>;
        })}
      </Table>}
    </Card>
    {editing && <CountryEditor country={editing} data={data} onClose={() => setEditing(null)} />}
  </>;
}

function CountryEditor({ country, data, onClose }: {
  country: Country; data: GlobalData; onClose: () => void;
}) {
  const [c, setC] = useState(country);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Country>) => setC((x) => ({ ...x, ...p }));
  return (
    <Modal title={`${countryLabel(c.code)} — registry row`} onClose={onClose} wide>
      <Grid cols={2}>
        <Field label="Tier" hint={TIER_MEANING[c.tier]}>
          <select value={c.tier} onChange={(e) => set({ tier: e.target.value as Tier })}>
            {(Object.keys(TIER_LABEL) as Tier[]).map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
          </select></Field>
        <Field label="Legal profile" hint="Consumer numbers and regulator copy. Rights don’t vary — GDPR-grade for everyone.">
          <select value={c.legalProfileKey} onChange={(e) => set({ legalProfileKey: e.target.value })}>
            {data.legalProfiles.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
          </select></Field>
        <Field label="Travel scheme" hint="A scheme label only. Dated countdowns still need published rules for this origin — travel is pack-or-nothing.">
          <select value={c.travelScheme} onChange={(e) => set({ travelScheme: e.target.value })}>
            {TRAVEL_SCHEMES.map((t) => <option key={t} value={t}>{TRAVEL_LABEL[t]}</option>)}
          </select></Field>
        <Field label="Rabies at home" hint="Travel-only needs a published rule behind it. In much of the world rabies is a legal requirement at home, and suppressing it on a name match is the unsafe bug this replaces.">
          <select value={c.rabiesHome} onChange={(e) => set({ rabiesHome: e.target.value as Country["rabiesHome"] })}>
            <option value="vet_date">Vet’s date decides</option>
            <option value="travel_only">Travel-only</option>
          </select></Field>
        <Field label="Formatting locale" hint="Formatting, not UI language. The UI is English until a translation ships.">
          <input value={c.defaultLocale} onChange={(e) => set({ defaultLocale: e.target.value })} /></Field>
        <Field label="Default currency (ISO, or empty)" hint="Empty means ask the owner. It never means pounds.">
          <input value={c.defaultCurrency ?? ""} placeholder="EUR"
            onChange={(e) => set({ defaultCurrency: e.target.value.toUpperCase() || null })} /></Field>
        <Field label="Units">
          <select value={c.defaultUnits} onChange={(e) => set({ defaultUnits: e.target.value as Country["defaultUnits"] })}>
            <option value="metric">Metric</option><option value="imperial">Imperial</option>
          </select></Field>
        <Field label="Registry status" hint="Draft or retired hides the code from the picker.">
          <select value={c.publicationStatus} onChange={(e) => set({ publicationStatus: e.target.value as Country["publicationStatus"] })}>
            <option value="published">Published</option><option value="draft">Draft</option><option value="retired">Retired</option>
          </select></Field>
        <Field label="Official travel source" hint="For the generic checklist’s “check the official source” link. A real URL or nothing.">
          <input value={c.officialTravelSourceUrl ?? ""} placeholder="https://…"
            onChange={(e) => set({ officialTravelSourceUrl: e.target.value || null })} /></Field>
        <Field label="Regions" hint="Only when a rule names one, like England’s cat-chip deadline.">
          <input value={c.regions.map((r) => `${r.code}:${r.name}`).join(", ")} placeholder="ENG:England, SCT:Scotland"
            onChange={(e) => set({ regions: e.target.value.split(",").map((x) => x.trim()).filter(Boolean)
              .map((x) => { const [code, ...rest] = x.split(":"); return { code: code.trim(), name: rest.join(":").trim() || code.trim() }; }) })} /></Field>
      </Grid>
      <div className="row" style={{ gap: 22, margin: "10px 0" }}>
        <span><Toggle on={c.storeAvailable} onChange={(v) => set({ storeAvailable: v, sellable: v && c.sellable })} />
          {" "}<b>Store-available</b> <span className="muted small">the deliberate switch — availability is cheap, attention isn’t, and ratings are cumulative</span></span>
        <span><Toggle on={c.supportPromised} onChange={(v) => set({ supportPromised: v })} />
          {" "}<b>Support promised</b> <span className="muted small">don’t promise response times where this is off</span></span>
      </div>
      <Notice tone={data.paymentsFlagsWritable ? "teal" : "amber"}>
        <b>Premium here:</b> pitch <b>{c.pitch}</b>, {c.sellable ? "sellable" : "not on sale"}.
        {data.paymentsFlagsWritable
          ? " The full pitch names travel countdowns and booklet names, so it belongs to pack countries; soft sells the household and the record."
          : " 0015 has no pitch or sellable columns yet, so this derives from tier and store availability and can’t be edited here. The columns are named in docs/global-admin-payments-contract.md."}
        {data.paymentsFlagsWritable && <span className="row" style={{ marginTop: 8 }}>
          {(["hidden", "soft", "full"] as const).map((p) =>
            <button key={p} className={`btn small${c.pitch === p ? " primary" : ""}`} onClick={() => set({ pitch: p })}>{p} pitch</button>)}
          <Toggle on={c.sellable} onChange={(v) => set({ sellable: v })} label="Premium sellable" />
        </span>}
      </Notice>
      {data.paymentsFlagsWritable && <Field label="Hold-back reason"
        hint="Brazil’s withholding, Korea’s duties — on the row, or nobody knows when it’s safe to lift.">
        <textarea rows={2} value={c.holdReason ?? ""} onChange={(e) => set({ holdReason: e.target.value || null })} /></Field>}
      {err && <Notice tone="red">{err}</Notice>}
      <div className="row">
        <button className="btn primary" disabled={busy} onClick={async () => {
          setBusy(true); setErr("");
          try { await globalRepo().saveCountry(c, "Registry edit"); refresh();
            toast("Registry saved", `${countryName(c.code)} is ${TIER_LABEL[c.tier].toLowerCase()}${c.storeAvailable ? ", store-available" : ", not listed"}. The audit trigger has the before and after.`);
            onClose(); }
          catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
        }}>{busy ? "Saving…" : "Save registry row"}</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

// --- Packs ------------------------------------------------------------------

function Packs({ data, selected, setSelected }: {
  data: GlobalData; selected: string; setSelected: (c: string) => void;
}) {
  const [locale, setLocale] = useState("en");
  const [drafting, setDrafting] = useState<PackVersion | "new" | null>(null);
  const [reviewer, setReviewer] = useState("");
  const [err, setErr] = useState("");
  const country = data.countries.find((c) => c.code === selected) ?? data.countries[0];
  if (!country) return <Empty text="The registry is empty here, which means 0015 hasn’t been applied. Packs need a country to belong to." />;
  const packs = data.packs.filter((p) => p.country === country.code)
    .sort((a, b) => b.version - a.version);
  const locales = [...new Set(["en", ...data.rows.filter((r) => r.country === country.code && r.kind === "country_rule").map((r) => r.locale)])];
  const rows = data.rows.filter((r) => r.country === country.code && (r.kind === "vaccine" || r.locale === locale));
  const gaps = packGaps(country, data.rows, locale);
  const act = async (fn: () => Promise<void>, ok: string) => {
    setErr("");
    try { await fn(); refresh(); toast("Pack updated", ok); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };

  return <>
    <div className="filters">
      <select value={country.code} onChange={(e) => { setSelected(e.target.value); setLocale("en"); }} aria-label="Country">
        {[...data.countries.filter((c) => c.tier !== "universal" || c.storeAvailable || data.packs.some((p) => p.country === c.code)),
          ...data.countries.filter((c) => c.tier === "universal" && !c.storeAvailable && !data.packs.some((p) => p.country === c.code))]
          .map((c) => <option key={c.code} value={c.code}>{countryLabel(c.code)}</option>)}
      </select>
      <select value={locale} onChange={(e) => setLocale(e.target.value)} aria-label="Rules locale">
        {locales.map((l) => <option key={l} value={l}>Rules in {l}</option>)}
      </select>
      <button className="btn small primary" onClick={() => setDrafting("new")}>New pack version</button>
      <TierPill tier={country.tier} />
      <span className="muted small">{TIER_MEANING[country.tier]}</span>
    </div>
    {err && <Notice tone="red">{err}</Notice>}
    <Grid cols={2}>
      <Card title={`${countryName(country.code)} pack versions`}>
        <p className="muted small">Publishing retires this country’s previous pack and touches
          nobody else’s. Rolling back re-approves and republishes a retired version, with the
          same paper trail — there’s no silent undo.</p>
        <Field label="Reviewing vet (for approve / publish / rollback)"
          hint="A pack that claims local guidance needs the vet named. The seeded GB and IE packs have nobody here yet, and the panel won’t invent one.">
          <input value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="Dr … BVSc" /></Field>
        {packs.length === 0
          ? <Empty text={`No pack for ${countryName(country.code)} yet. Owners there get the full core and honest empty states — that’s a state, not a failure.`} />
          : packs.map((p) => <div className="alert-row" key={p.id}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="row"><b>Version {p.version}</b>
                <Pill tone={toneFor(p.status)}>{p.status.replace("_", " ")}</Pill>
                <TierPill tier={p.tierAtPublish} />
                <span className="muted small">{p.publishedAt ? `published ${fmtDate(p.publishedAt)}` : `created ${fmtDate(p.createdAt)}`}</span></div>
              <p className="small" style={{ margin: "4px 0" }}>{p.summary}</p>
              <p className="muted small" style={{ margin: 0 }}>
                {p.reviewer ? `Reviewed by ${p.reviewer}` : "No named vet reviewer yet"}</p>
              <div className="row" style={{ marginTop: 8 }}>
                {["draft", "in_review"].includes(p.status) &&
                  <button className="btn small" onClick={() => setDrafting(p)}>Edit draft</button>}
                {p.status === "draft" && <button className="btn small" onClick={() => act(
                  () => globalRepo().transitionPack(p.id, "in_review", "Sent for review"),
                  "In review. Owners still can’t see it — the app reads published rows only.")}>Send for review</button>}
                {p.status === "in_review" && <button className="btn small" onClick={() => act(
                  () => globalRepo().transitionPack(p.id, "approved", "Approved", reviewer),
                  "Approved. Publishing is its own door, with gates.")}>Approve</button>}
                {p.status === "approved" && <ReasonButton label="Publish this country" title={`Publish ${countryName(country.code)} v${p.version}?`}
                  onConfirm={async (reason) => { await act(
                    () => globalRepo().transitionPack(p.id, "published", reason, reviewer),
                    `${countryName(country.code)} v${p.version} is live. No other country’s pack moved.`); }} />}
                {p.status === "retired" && <ReasonButton label="Roll back to this" danger
                  title={`Roll ${countryName(country.code)} back to v${p.version}?`}
                  onConfirm={async (reason) => { await act(
                    () => globalRepo().rollbackPack(country.code, p.version, reason, reviewer),
                    `${countryName(country.code)} is back on v${p.version}, through approval and publish, not around them.`); }} />}
                {p.status === "published" && <span className="muted small">Live now</span>}
              </div>
            </div>
          </div>)}
      </Card>
      <Card title={`Preview — what ${countryName(country.code)} owners actually get`}>
        {gaps.map((g) => <Notice key={g} tone="amber">{g}</Notice>)}
        {rows.length === 0
          ? <Empty text="No rules and no catalogue. The app shows the generic first year, free-text vaccines with the vet’s date, and a travel checklist that asks the vet to confirm papers." />
          : <Table head={["Row", "Kind", "Status", "Checked"]}>
            {rows.map((r) => <tr key={r.id}>
              <td><b>{r.title}</b>{r.region && <Pill tone="lilac">{r.region}</Pill>}
                <br /><span className="muted small">{r.detail}</span>
                <br /><span className="muted small">{r.source}</span></td>
              <td className="small">{r.kind === "vaccine" ? "Booklet name" : `Rule · ${r.locale}`}{r.species ? ` · ${r.species}` : ""}</td>
              <td><Pill tone={toneFor(r.status)}>{r.status.replace("_", " ")}</Pill></td>
              <td className="small">{fmtDate(r.checkedOn)}</td>
            </tr>)}
          </Table>}
        <p className="muted small">Clinical rows keep their own source, checked date and review
          status in Reference Data. The pack is the unit of publication; it never publishes an
          unapproved row by riding along.</p>
      </Card>
    </Grid>
    {drafting && <PackEditor country={country} pack={drafting === "new" ? null : drafting}
      onClose={() => setDrafting(null)} />}
  </>;
}

function PackEditor({ country, pack, onClose }: {
  country: Country; pack: PackVersion | null; onClose: () => void;
}) {
  const [summary, setSummary] = useState(pack?.summary ?? "");
  const [reviewer, setReviewer] = useState(pack?.reviewer ?? "");
  const [tier, setTier] = useState<Tier>(pack?.tierAtPublish ?? country.tier);
  const [err, setErr] = useState("");
  return (
    <Modal title={pack ? `Edit ${countryName(country.code)} v${pack.version}` : `New pack version — ${countryName(country.code)}`} onClose={onClose}>
      <Field label="Summary" hint="What it covers and, just as importantly, what it doesn’t. The seeded Irish pack is the model.">
        <textarea rows={4} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
      <Field label="Tier at publish" hint={TIER_MEANING[tier]}>
        <select value={tier} onChange={(e) => setTier(e.target.value as Tier)}>
          {(Object.keys(TIER_LABEL) as Tier[]).map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
        </select></Field>
      <Field label="Reviewing vet" hint="Needed before approval if the pack claims local guidance. Leave empty rather than naming someone who hasn’t looked.">
        <input value={reviewer} onChange={(e) => setReviewer(e.target.value)} /></Field>
      {err && <Notice tone="red">{err}</Notice>}
      <div className="row">
        <button className="btn primary" onClick={async () => {
          setErr("");
          try {
            const saved = await globalRepo().savePackDraft({ country: country.code, summary,
              reviewer: reviewer.trim() || null, tierAtPublish: tier, versionId: pack?.id });
            refresh(); toast("Draft saved", `${countryName(country.code)} v${saved.version} is a draft. Owners see nothing until it’s approved and published.`);
            onClose();
          } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
        }}>Save draft</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

// --- Signals ----------------------------------------------------------------

function Signals({ data, onOpen }: { data: GlobalData; onOpen: (code: string) => void }) {
  const { range } = useRange();
  const { data: sig, error } = useQuery(qk("global-signals", { ...range }), () => globalRepo().signals(range));
  if (!sig) return <Loading error={error} />;
  const t = sig.threshold;
  const notYet = <span className="muted small">not collected yet</span>;
  return <>
    <Notice tone="teal"><b>Promotion by numbers, not guesswork.</b> A pack gets built when a
      country sustains enough active households that the pack would plausibly pay for its own
      maintenance — currently {t.activeHouseholds} households for {t.minWeeksSustained} weeks,
      or {t.notVerifiedHits} “not verified yet” hits ({t.source === "config" ? "from config" : "bundled default; it belongs in config so you can tune it"}).
      Crossing the line raises a suggestion here. It never builds a pack, because each one needs
      a named vet reviewer and someone watching for changes.</Notice>
    {sig.note && <Notice tone="amber">{sig.note}</Notice>}
    <Card>
      {sig.rows.length === 0 ? <Empty text="No accounts with a country yet. Signup now captures the device’s country and timezone, so this fills itself in." /> :
      <Table head={["Country", "Signups (range)", "Active households", "Active pets", "Premium", "Conversion", "“Not verified” hits", "Local-rules tickets", "Verdict", ""]}>
        {sig.rows.map((s) => {
          const country = data.countries.find((c) => c.code === s.country);
          const v = country ? promotionVerdict(s, t, country.tier) : null;
          return <tr key={s.country}>
            <td><b>{s.country === "—" ? "Country not set" : countryLabel(s.country)}</b>
              {country && <><br /><TierPill tier={country.tier} /></>}</td>
            <td>{s.signups.toLocaleString()}</td><td>{s.activeHouseholds.toLocaleString()}</td>
            <td>{s.activePets.toLocaleString()}</td><td>{s.premiumHouseholds.toLocaleString()}</td>
            <td>{s.activeHouseholds ? `${((s.premiumHouseholds / s.activeHouseholds) * 100).toFixed(1)}%` : "—"}</td>
            <td>{s.notVerifiedHits == null ? notYet : <>{s.notVerifiedHits.toLocaleString()}
              {s.hitsBySurface && Object.keys(s.hitsBySurface).length > 0 &&
                <><br /><span className="muted small">{Object.entries(s.hitsBySurface)
                  .map(([k, v]) => `${k.replaceAll("_", " ")} ${v}`).join(" · ")}</span></>}</>}</td>
            <td>{s.localRulesTickets == null ? notYet : s.localRulesTickets}</td>
            <td className="small" style={{ maxWidth: 320 }}>
              {v ? <>{(s.packSuggested || v.ready) && <Pill tone="amber">Pack worth scoping</Pill>} {v.text}
                {s.weeksSustained != null && <> {s.weeksSustained} active week{s.weeksSustained === 1 ? "" : "s"} in range.</>}</>
                : "Not in the registry — that shouldn’t happen now that country is a foreign key."}</td>
            <td>{country && <button className="btn small" onClick={() => onOpen(s.country)}>Pack</button>}</td>
          </tr>;
        })}
      </Table>}
    </Card>
  </>;
}

// --- Legal profiles -----------------------------------------------------------

function Legal({ data }: { data: GlobalData }) {
  const [editing, setEditing] = useState<LegalProfile | "new" | null>(null);
  return <>
    <Notice tone="teal"><b>The strictest common denominator carries most of this.</b> Export,
      deletion, consent and records-never-hostage are built once and offered everywhere; a
      profile only carries the numbers and names that genuinely differ. An empty cooling-off
      isn’t zero — it means the law doesn’t give that sentence there, so the app shows our
      goodwill promise instead.</Notice>
    <div className="filters">
      <button className="btn small primary" onClick={() => setEditing("new")}>New legal profile</button>
      <span className="muted small">Launch tasks no setting can do: an EU Article 27 representative
        and a UK one, EU trader status with a business address, and checking the withdrawal label
        against Irish wording. The store checklist has the steps.</span>
    </div>
    <Grid cols={2}>
      {data.legalProfiles.map((l) => {
        const users = data.countries.filter((c) => c.legalProfileKey === l.key);
        return <Card key={l.key} title={l.name}>
          <div className="kv">
            <><span>Key</span><b className="mono">{l.key}</b></>
            <><span>Countries</span><b>{users.length <= 6 ? users.map((c) => c.code).join(" · ") || "none" : `${users.length} countries`}</b></>
            <><span>Cooling-off</span><b>{l.coolingOffDays ? `${l.coolingOffDays} days` : "No statutory window here"}</b></>
            <><span>Refund deadline</span><b>{l.refundDeadlineDays ? `${l.refundDeadlineDays} days` : "Goodwill promise"}</b></>
            <><span>Privacy requests</span><b>{l.privacyRequestDays} days</b></>
            <><span>Incident report</span><b>{l.incidentReportHours ? `${l.incidentReportHours} hours` : "Not set by law here"}</b></>
            <><span>Regulator</span><b>{l.regulatorName || "—"}</b></>
            <><span>Consumer authority</span><b>{l.consumerAuthority || "—"}</b></>
            <><span>Withdrawal label</span><b>{l.withdrawalLabel ?? "—"}</b></>
            <><span>Documents</span><b className="mono">{l.termsKey} · {l.privacyKey} · {l.refundKey}</b></>
          </div>
          {l.notes && <p className="muted small">{l.notes}</p>}
          <button className="btn small" onClick={() => setEditing(structuredClone(l))}>Edit profile</button>
        </Card>;
      })}
    </Grid>
    {data.legalProfiles.length === 0 && <Empty text="No legal profiles here yet — 0015 seeds GB, Ireland, the EU and a universal baseline when it lands." />}
    {editing && <LegalEditor profile={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
  </>;
}

function LegalEditor({ profile, onClose }: { profile: LegalProfile | null; onClose: () => void }) {
  const [p, setP] = useState<LegalProfile>(profile ?? {
    key: "", name: "", coolingOffDays: null, refundDeadlineDays: null, privacyRequestDays: 30,
    incidentReportHours: null, regulatorName: "", regulatorUrl: "", consumerAuthority: "",
    supportEmail: null, withdrawalLabel: null, termsKey: "terms", privacyKey: "privacy",
    refundKey: "refund", notes: "" });
  const [err, setErr] = useState("");
  const set = (x: Partial<LegalProfile>) => setP((v) => ({ ...v, ...x }));
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  return (
    <Modal title={profile ? `Legal profile — ${profile.name}` : "New legal profile"} onClose={onClose} wide>
      <Grid cols={2}>
        <Field label="Key" hint={profile ? "Countries point at this; it doesn’t change." : "Lowercase, like au or ca_qc."}>
          <input value={p.key} disabled={Boolean(profile)} onChange={(e) => set({ key: e.target.value })} /></Field>
        <Field label="Name"><input value={p.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Cooling-off days" hint="Empty when the law doesn’t set one. Never 0.">
          <input type="number" value={p.coolingOffDays ?? ""} onChange={(e) => set({ coolingOffDays: num(e.target.value) })} /></Field>
        <Field label="Refund deadline days">
          <input type="number" value={p.refundDeadlineDays ?? ""} onChange={(e) => set({ refundDeadlineDays: num(e.target.value) })} /></Field>
        <Field label="Privacy request days">
          <input type="number" value={p.privacyRequestDays} onChange={(e) => set({ privacyRequestDays: Number(e.target.value) })} /></Field>
        <Field label="Incident report hours" hint="72 in the EU and UK. An unscoped incident assumes the toughest clock we operate under.">
          <input type="number" value={p.incidentReportHours ?? ""} onChange={(e) => set({ incidentReportHours: num(e.target.value) })} /></Field>
        <Field label="Regulator"><input value={p.regulatorName} onChange={(e) => set({ regulatorName: e.target.value })} /></Field>
        <Field label="Regulator URL"><input value={p.regulatorUrl} onChange={(e) => set({ regulatorUrl: e.target.value })} /></Field>
        <Field label="Consumer authority"><input value={p.consumerAuthority} onChange={(e) => set({ consumerAuthority: e.target.value })} /></Field>
        <Field label="Withdrawal label" hint="“Withdraw from contract here” in the EU since June 2026. Check local wording before launch.">
          <input value={p.withdrawalLabel ?? ""} onChange={(e) => set({ withdrawalLabel: e.target.value || null })} /></Field>
        <Field label="Support email override" hint="Empty uses the global contact setting.">
          <input value={p.supportEmail ?? ""} onChange={(e) => set({ supportEmail: e.target.value || null })} /></Field>
        <Field label="Document keys" hint="terms / privacy / refund, or jurisdictional keys like terms_de when they exist.">
          <input value={`${p.termsKey}, ${p.privacyKey}, ${p.refundKey}`} onChange={(e) => {
            const [a = "terms", b = "privacy", c = "refund"] = e.target.value.split(",").map((x) => x.trim());
            set({ termsKey: a, privacyKey: b, refundKey: c }); }} /></Field>
      </Grid>
      <Field label="Notes" hint="The caveats a solicitor should check, kept where the next person will read them.">
        <textarea rows={3} value={p.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
      {err && <Notice tone="red">{err}</Notice>}
      <div className="row">
        <button className="btn primary" onClick={async () => {
          setErr("");
          try { await globalRepo().saveLegalProfile(p, "Legal profile edit"); refresh();
            toast("Legal profile saved", p.coolingOffDays ? `${p.name}: ${p.coolingOffDays}-day cooling-off.` : `${p.name}: no statutory window claimed, the goodwill promise carries it.`);
            onClose(); }
          catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
        }}>Save profile</button>
        <button className="btn" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
