"use client";
// Reference Data: the country rules, vaccines and symptom guides the app is
// allowed to quote. Mobile reads published rows only, clinical content needs
// a named vet, and a missing country should look like a gap rather than
// quietly borrowing another country's rules. Current-state data, so the
// global date range doesn't apply here.
//
// The vaccine catalogue is editable now (0014), with the source each row
// was checked against. Before that migration this screen showed the booklet
// name under "Source" and updated_at under "Checked", which looked like
// provenance and wasn't — an unchecked row now says so in a pill instead.
import { Fragment, useMemo, useState } from "react";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { repo } from "@/lib/repository";
import type { ReferenceItem } from "@/lib/types";
import { REFERENCE_STALE_DAYS, VACCINE_KIND_LABEL, type VaccineCatalogueInput } from "@/lib/vaccines";
import { RecheckSourceModal, VaccineCatalogueEditor, type VaccineEditorTarget } from "@/components/vaccine-catalogue";
import {
  Card, Empty, Loading, Notice, Page, Pill, Table, Tabs, daysUntil, fmtDate, toast,
} from "@/components/ui";

type Status = ReferenceItem["status"];

const KIND_LABEL: Record<ReferenceItem["kind"], string> = {
  country_rule: "Country rule",
  vaccine: "Vaccine",
  symptom_guide: "Symptom guide",
};

const STATUS_LABEL: Record<Status, string> = {
  draft: "Draft",
  in_review: "In review",
  approved: "Approved",
  published: "Published",
};

/** The workflow only moves forwards: draft → in review → approved → published. */
const NEXT: Partial<Record<Status, { to: Status; label: string }>> = {
  draft: { to: "in_review", label: "Send for vet review" },
  in_review: { to: "approved", label: "Approve" },
  approved: { to: "published", label: "Publish" },
};

const statusTone = (s: Status) =>
  s === "published" ? "green" : s === "approved" ? "teal" : s === "in_review" ? "amber" : "neutral";

const hostOf = (url: string) => {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
};

export default function ReferencePage() {
  const [kind, setKind] = useState("all");
  const [status, setStatus] = useState("all");
  const [country, setCountry] = useState("all");
  const [search, setSearch] = useState("");
  const [reviewers, setReviewers] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [editor, setEditor] = useState<VaccineEditorTarget | null>(null);
  const [recheck, setRecheck] = useState<ReferenceItem | null>(null);

  const { data, error } = useQuery(qk("reference"), () => repo().reference());

  // GB and IE are always offerable, even when Ireland has no rows at all —
  // a filter you can't pick is a gap you can't look at.
  const countries = useMemo(
    () => [...new Set(["GB", "IE", ...(data ?? []).map((i) => i.country)])].sort(),
    [data],
  );
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = (data ?? []).filter((i) =>
      (kind === "all" || i.kind === kind) &&
      (status === "all" || i.status === status) &&
      (country === "all" || i.country === country) &&
      (!q || [i.title, i.source, i.vaccine?.plainName ?? "", i.vaccine?.localName ?? ""]
        .some((f) => f.toLowerCase().includes(q))));
    // The catalogue reads best in picker order; everything else keeps its own.
    return kind === "vaccine"
      ? [...filtered].sort((a, b) =>
          a.country.localeCompare(b.country)
          || (a.vaccine?.species ?? "").localeCompare(b.vaccine?.species ?? "")
          || (a.vaccine?.sortOrder ?? 0) - (b.vaccine?.sortOrder ?? 0))
      : filtered;
  }, [data, kind, status, country, search]);

  if (!data) {
    return (
      <Page title="Reference Data" sub="The rules and guides the app is allowed to quote.">
        <Loading error={error} />
      </Page>
    );
  }

  const published = data.filter((i) => i.status === "published");
  const stale = data.filter((i) => i.stale);
  const stalePublished = stale.filter((i) => i.status === "published");
  // Ireland counts only rows that are actually Irish. GB/IE symptom guides
  // don't cover Irish entry rules or the Irish vaccine catalogue.
  const irish = data.filter((i) => i.country === "IE");
  const irishPublished = irish.filter((i) => i.status === "published");
  const catalogue = data.filter((i) => i.kind === "vaccine");
  const irishCatalogue = catalogue.filter((i) => i.country === "IE");
  const unsourced = catalogue.filter((i) => !i.vaccine?.sourceUrl);
  const unsourcedPublished = unsourced.filter((i) => i.status === "published");
  const awaitingVet = data.filter((i) => i.clinical && !i.reviewer && i.status !== "published");
  // SQL asks for the vet by name at approve and again at publish, so the
  // field starts with the vet already on record rather than blank.
  const reviewerFor = (item: ReferenceItem) => reviewers[item.id] ?? item.reviewer ?? "";

  async function transition(item: ReferenceItem, to?: Status) {
    const next = to ? { to } : NEXT[item.status];
    if (!next || busy) return;
    const reviewer = reviewerFor(item).trim();
    setBusy(item.id); setNotice("");
    setErrors((e) => ({ ...e, [item.id]: "" }));
    try {
      // Sent as-is, blank reviewer included: the database is the thing that
      // refuses clinical approval without a named vet, and its wording is
      // what the admin should see.
      await repo().transitionReference(item.id, next.to, reviewer || undefined);
      invalidate("reference");
      toast("Reference updated", `${item.title} → ${STATUS_LABEL[next.to]}.`);
      setNotice(next.to === "published"
        ? `“${item.title}” is published, so the app can quote it from now on.`
        : `“${item.title}” moved to ${STATUS_LABEL[next.to].toLowerCase()}. Owners still can't see it — mobile reads published rows only.`);
    } catch (e) {
      setErrors((prev) => ({ ...prev, [item.id]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  }

  async function saveVaccine(input: VaccineCatalogueInput) {
    const before = input.id ? data!.find((x) => x.id === input.id) : undefined;
    await repo().saveVaccineCatalogue(input);
    invalidate("reference"); invalidate("audit");
    const demoted = before && (before.status === "published" || before.status === "approved");
    toast(
      !before ? "Draft saved" : demoted ? "Saved as a draft" : "Catalogue row saved",
      `${input.country} ${input.localName} — the audit trigger has the before and after.`,
    );
    setNotice(!before
      ? `“${input.localName}” is a ${input.country} draft. Owners can't see it until a named vet approves it and someone publishes it.`
      : demoted
        ? `“${input.localName}” is back in draft${before.status === "published" ? ", so the app has stopped offering it" : ""}. Send it for vet review when it's ready — publishing will ask for the vet by name again.`
        : `“${input.localName}” is saved and still ${STATUS_LABEL[before.status].toLowerCase()}.`);
    if (kind !== "vaccine" && !before) setKind("vaccine");
  }

  const irishCatalogueEmpty = kind === "vaccine" && country === "IE" && irishCatalogue.length === 0;

  return (
    <Page
      title="Reference Data"
      sub="Country rules, vaccines and symptom guides, each with its source and the date someone last checked it. The mobile app reads published rows only."
    >
      <div className="stat-list" style={{ marginBottom: 16 }}>
        <div><span>Published (the app can quote these)</span><b>{published.length}</b></div>
        <div><span>In review</span><b>{data.filter((i) => i.status === "in_review").length}</b></div>
        <div><span>Stale — source unchecked for {REFERENCE_STALE_DAYS}+ days</span><b>{stale.length}</b></div>
        <div><span>Vaccine rows with no source</span><b>{unsourced.length} of {catalogue.length}</b></div>
        <div><span>Irish rows published</span><b>{irishPublished.length} of {irish.length}</b></div>
        <div><span>Clinical, no vet named yet</span><b>{awaitingVet.length}</b></div>
      </div>

      {notice && <Notice tone="teal">{notice}</Notice>}

      {irishPublished.length === 0 && (
        <Notice tone="red">
          <b>Ireland is a visible gap: no Irish row is published.</b>{" "}
          {irish.length
            ? `${irish.length} Irish ${irish.length === 1 ? "row is" : "rows are"} still in ${[...new Set(irish.map((i) => STATUS_LABEL[i.status].toLowerCase()))].join(" / ")}`
            : "There aren't any Irish rows at all yet"}
          , and the UK’s rules aren’t Ireland’s — entry requirements and booklet names
          differ. Until this is filled, an Irish owner shouldn’t be shown British rules
          wearing a green coat, and launch copy shouldn’t promise Irish travel guidance.
        </Notice>
      )}

      {unsourcedPublished.length > 0 && (
        <Notice tone="amber">
          <b>
            {unsourcedPublished.length} published vaccine{" "}
            {unsourcedPublished.length === 1 ? "row has" : "rows have"} no source behind{" "}
            {unsourcedPublished.length === 1 ? "it" : "them"}.
          </b>{" "}
          Their intervals can only ever produce general guidance — the database refuses a
          country-schedule date without a checked source, and it’s right to. Typing a
          source in means editing the row, which unpublishes it until a named vet approves
          it again, so it’s worth doing the checking first and the typing once:{" "}
          {unsourcedPublished.map((i) => `${i.country} ${i.title}`).join("; ")}.
        </Notice>
      )}

      {stale.length > 0 && (
        <Notice>
          <b>{stale.length} {stale.length === 1 ? "row hasn't" : "rows haven't"} been checked against the source in over {REFERENCE_STALE_DAYS} days</b>
          {stalePublished.length > 0
            ? `, and ${stalePublished.length} of ${stale.length === 1 ? "them is" : "them are"} published, so owners are reading it now`
            : ""}
          . Travel rules move without asking, so a stale row is a wrong row waiting to
          happen. Re-checking a source that hasn’t changed only stamps the date — nothing
          leaves the app: {stale.map((i) => `${i.title} (${Math.abs(daysUntil(i.checkedOn))} days)`).join("; ")}.
        </Notice>
      )}

      <Tabs value={kind} onChange={setKind} tabs={[
        { key: "all", label: "Everything" },
        { key: "country_rule", label: "Country & travel rules" },
        { key: "vaccine", label: "Vaccine catalogue" },
        { key: "symptom_guide", label: "Symptom guides" }]} />

      {kind === "vaccine" && irishCatalogue.length === 0 && !irishCatalogueEmpty && (
        <Notice tone="amber">
          <b>The Irish vaccine catalogue is empty.</b> Not draft, not pending — there are
          no Irish rows, because nobody has checked Irish booklet names against a real
          source yet, and copying the British rows across would manufacture a verification
          that didn’t happen. Irish owners type their vaccine names freehand meanwhile, and
          the app can only offer them general guidance.{" "}
          <button className="btn small" style={{ marginLeft: 6 }}
            onClick={() => setEditor({ country: "IE" })}>
            Start the first Irish draft
          </button>
        </Notice>
      )}

      <Card title={`Reference rows (${rows.length} of ${data.length})`} accent="#1FA8A0">
        <div className="filters">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title, plain name or source"
            aria-label="Search reference data"
          />
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
            <option value="all">Every kind</option>
            {Object.entries(KIND_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="all">Every status</option>
            {Object.entries(STATUS_LABEL).map(([s, label]) => <option key={s} value={s}>{label}</option>)}
          </select>
          <select value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country">
            <option value="all">Every country</option>
            {countries.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {(search || kind !== "all" || status !== "all" || country !== "all") && (
            <button className="btn small" onClick={() => { setSearch(""); setKind("all"); setStatus("all"); setCountry("all"); }}>
              Clear filters
            </button>
          )}
          <span style={{ flex: 1 }} />
          <button className="btn primary"
            onClick={() => setEditor({ country: country === "IE" || country === "GB" ? country : "GB" })}>
            Add vaccine row
          </button>
        </div>

        <p className="muted small">
          The workflow runs one way — draft → in review → approved → published — and the
          database refuses a jump. Clinical rows, catalogue included, need a named vet
          reviewer at approve and again at publish; “the team looked at it” isn’t a
          reviewer. Editing an approved or published vaccine row puts it back to draft,
          because the database won’t let an editor change a live clinical row in place.
        </p>

        {irishCatalogueEmpty ? (
          <div className="empty">
            <b>No Irish vaccine rows yet — and that’s the honest state, not a loading error.</b>
            <p className="muted" style={{ maxWidth: 560, margin: "10px auto 14px" }}>
              Nobody has checked Irish booklet names and intervals against a real source,
              so there’s nothing here to copy, borrow or quietly relabel. The British rows
              stay British. When someone has a checked Irish schedule in hand, the first
              draft starts here, with its source attached.
            </p>
            <button className="btn primary" onClick={() => setEditor({ country: "IE" })}>
              Start the first Irish draft
            </button>
          </div>
        ) : rows.length ? (
          <Table head={["Row", "Country", "Source", "Checked", "Reviewer", "Status", "Next step"]}>
            {rows.map((item) => {
              const next = NEXT[item.status];
              const open = expanded === item.id;
              const needsReviewer = item.clinical && (item.status === "in_review" || item.status === "approved");
              const v = item.vaccine;
              const sourceUrl = v?.sourceUrl ?? item.sourceUrl ?? null;
              return (
                <Fragment key={item.id}>
                  <tr>
                    <td style={{ minWidth: 220 }}>
                      <b>{item.title}</b>
                      {v && <div className="muted small">{v.plainName}</div>}
                      <div className="row" style={{ marginTop: 5 }}>
                        <Pill tone="lilac">{KIND_LABEL[item.kind]}</Pill>
                        {item.clinical && <Pill tone="pink">Clinical</Pill>}
                        {v && <Pill tone="teal">{v.species === "dog" ? "Dog" : "Cat"}</Pill>}
                        {v && v.vaccineKind !== "vaccine" && <Pill tone="neutral">{VACCINE_KIND_LABEL[v.vaccineKind]}</Pill>}
                        {v?.travelOnly && <Pill tone="amber">Travel only</Pill>}
                        <button
                          className="btn small"
                          onClick={() => setExpanded(open ? null : item.id)}
                          aria-expanded={open}
                        >
                          {open ? "Hide history" : `History (${item.history.length})`}
                        </button>
                      </div>
                      {v && (
                        <div className="muted small" style={{ marginTop: 5 }}>
                          {v.typicalIntervalMonths == null
                            ? "No suggested interval"
                            : `Suggests ${v.typicalIntervalMonths} months when the card has no date`}
                          {" · "}picker #{v.sortOrder}
                        </div>
                      )}
                    </td>
                    <td><Pill tone={item.country === "IE" ? "amber" : "teal"}>{item.country}</Pill></td>
                    <td style={{ minWidth: 170 }}>
                      {item.kind === "vaccine" && !sourceUrl ? (
                        <>
                          <Pill tone={item.status === "published" ? "red" : "amber"}>No source yet</Pill>
                          <div className="muted small" style={{ marginTop: 5 }}>
                            {v?.sourceName
                              ? `Named as “${v.sourceName}”, but no link to check.`
                              : "Nobody has checked this against a named source."}
                          </div>
                        </>
                      ) : sourceUrl ? (
                        <>
                          <a href={sourceUrl} target="_blank" rel="noreferrer"
                            style={{ textDecoration: "underline", fontWeight: 600 }}>
                            {v?.sourceName || (item.kind === "country_rule" ? hostOf(sourceUrl) : item.source) || hostOf(sourceUrl)}
                          </a>
                          <div className="muted small" style={{ marginTop: 3, wordBreak: "break-all" }}>{hostOf(sourceUrl)}</div>
                        </>
                      ) : (
                        <span className="muted small">{item.source || "No source recorded"}</span>
                      )}
                    </td>
                    <td style={{ minWidth: 140 }}>
                      {item.checkedOn ? (
                        <>
                          {fmtDate(item.checkedOn)}
                          <div className="muted small">{Math.abs(daysUntil(item.checkedOn))} days ago</div>
                          {item.stale && <Pill tone="red">Stale</Pill>}
                        </>
                      ) : <span className="muted small">Never checked</span>}
                      {item.kind !== "symptom_guide" && (
                        <div style={{ marginTop: 6 }}>
                          <button className="btn small" onClick={() => setRecheck(item)}>
                            {sourceUrl ? "Re-check source" : "Mark checked…"}
                          </button>
                        </div>
                      )}
                      {item.kind === "symptom_guide" && (
                        <div className="muted small" style={{ marginTop: 6 }}>
                          A button isn’t a clinical review — vet review moves this date.
                        </div>
                      )}
                    </td>
                    <td>
                      {item.reviewer
                        ? <b>{item.reviewer}</b>
                        : item.clinical
                          ? <span className="muted small">
                              No vet named yet{item.status === "published" ? " — seeded published" : ""}
                            </span>
                          : <span className="muted small">Not clinical</span>}
                    </td>
                    <td><Pill tone={statusTone(item.status)}>{STATUS_LABEL[item.status]}</Pill></td>
                    <td style={{ minWidth: 220 }}>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {v && (
                          <button className="btn small" style={{ alignSelf: "flex-start" }}
                            onClick={() => setEditor({ item })}>
                            {item.status === "published" ? "Edit (unpublishes)"
                              : item.status === "approved" ? "Edit (drops approval)"
                              : "Edit row"}
                          </button>
                        )}
                        {next ? (
                          <>
                            {needsReviewer && (
                              <div>
                                <label htmlFor={`vet-${item.id}`}>
                                  Named vet reviewer — required at this step
                                </label>
                                <input
                                  id={`vet-${item.id}`}
                                  value={reviewerFor(item)}
                                  onChange={(e) => setReviewers((r) => ({ ...r, [item.id]: e.target.value }))}
                                  placeholder="e.g. Dr Ana Patel BVSc"
                                />
                              </div>
                            )}
                            <button
                              className="btn small primary"
                              disabled={busy === item.id}
                              onClick={() => void transition(item)}
                              style={{ alignSelf: "flex-start" }}
                            >
                              {busy === item.id ? "Working…" : next.label}
                            </button>
                            {item.status === "in_review" && <button className="btn small" disabled={busy === item.id} style={{ alignSelf: "flex-start" }} onClick={async () => {
                              setBusy(item.id); setErrors((e) => ({ ...e, [item.id]: "" }));
                              try { const rv = reviewerFor(item).trim() || undefined;
                                await repo().transitionReference(item.id, "approved", rv);
                                await repo().transitionReference(item.id, "published", rv);
                                invalidate("reference"); toast("Approved & published", "The app can quote it from now on."); }
                              catch (e) { invalidate("reference"); setErrors((prev) => ({ ...prev, [item.id]: e instanceof Error ? e.message : String(e) })); }
                              finally { setBusy(null); }
                            }}>Approve &amp; publish</button>}
                          </>
                        ) : (
                          <span className="muted small">
                            Live in the app. Re-check the source before it goes stale —
                            that keeps it published.
                          </span>
                        )}
                        {errors[item.id] && <span className="err">{errors[item.id]}</span>}
                      </div>
                    </td>
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={7} style={{ background: "#FFF9F1" }}>
                        <b>History</b>
                        {item.history.length ? (
                          <div style={{ marginTop: 6 }}>
                            {item.history.map((h, i) => (
                              <div className="alert-row" key={`${h.at}-${i}`} style={{ padding: "8px 0" }}>
                                <span className="sev" style={{ background: "#1FA8A0" }} />
                                <div>
                                  {h.action}
                                  <div className="muted small">{fmtDate(h.at)} · {h.by}</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : <p className="muted small">No history recorded for this row.</p>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </Table>
        ) : <Empty text="No rows match these filters." />}
      </Card>

      {editor && (
        <VaccineCatalogueEditor
          target={editor}
          onClose={() => setEditor(null)}
          onSave={saveVaccine}
        />
      )}
      {recheck && (
        <RecheckSourceModal
          item={recheck}
          onClose={() => setRecheck(null)}
          onConfirm={async () => {
            await repo().markReferenceChecked(recheck.id);
            invalidate("reference"); invalidate("audit");
            toast("Source re-checked", `${recheck.title} — stamped today, status untouched.`);
            setNotice(`“${recheck.title}” is checked as of today${recheck.status === "published" ? " and stayed published the whole time" : ""}.`);
          }}
        />
      )}
    </Page>
  );
}
