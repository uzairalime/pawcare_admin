"use client";
// Reference Data: the country rules, vaccines and symptom guides the app is
// allowed to quote. Mobile reads published rows only, clinical content needs
// a named vet, and a missing country should look like a gap rather than
// quietly borrowing another country’s rules. Current-state data, so the
// global date range doesn’t apply here.
import { Fragment, useMemo, useState } from "react";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { repo } from "@/lib/repository";
import type { ReferenceItem } from "@/lib/types";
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
  approved: { to: "published", label: "Approve & publish" },
};

const statusTone = (s: Status) =>
  s === "published" ? "green" : s === "approved" ? "teal" : s === "in_review" ? "amber" : "neutral";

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

  const { data, error } = useQuery(qk("reference"), () => repo().reference());

  const countries = useMemo(
    () => [...new Set((data ?? []).map((i) => i.country))].sort(),
    [data],
  );
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data ?? []).filter((i) =>
      (kind === "all" || i.kind === kind) &&
      (status === "all" || i.status === status) &&
      (country === "all" || i.country === country) &&
      (!q || i.title.toLowerCase().includes(q) || i.source.toLowerCase().includes(q)));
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
  // don’t cover Irish entry rules or the Irish vaccine catalogue.
  const irish = data.filter((i) => i.country === "IE");
  const irishPublished = irish.filter((i) => i.status === "published");
  const awaitingVet = data.filter((i) => i.clinical && !i.reviewer && i.status !== "published");

  async function transition(item: ReferenceItem) {
    const next = NEXT[item.status];
    if (!next || busy) return;
    const reviewer = (reviewers[item.id] ?? "").trim();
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
        : `“${item.title}” moved to ${STATUS_LABEL[next.to].toLowerCase()}. Owners still can’t see it — mobile reads published rows only.`);
    } catch (e) {
      setErrors((prev) => ({ ...prev, [item.id]: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Page
      title="Reference Data"
      sub="Country rules, vaccines and symptom guides, each with its source and the date someone last checked it. The mobile app reads published rows only."
    >
      <div className="stat-list" style={{ marginBottom: 16 }}>
        <div><span>Published (the app can quote these)</span><b>{published.length}</b></div>
        <div><span>In review</span><b>{data.filter((i) => i.status === "in_review").length}</b></div>
        <div><span>Stale — source unchecked for a while</span><b>{stale.length}</b></div>
        <div><span>Irish rows published</span><b>{irishPublished.length} of {irish.length}</b></div>
        <div><span>Clinical, no vet named yet</span><b>{awaitingVet.length}</b></div>
      </div>

      {notice && <Notice tone="teal">{notice}</Notice>}

      {irishPublished.length === 0 && (
        <Notice tone="red">
          <b>Ireland is a visible gap: no Irish row is published.</b>{" "}
          {irish.length
            ? `${irish.length} Irish ${irish.length === 1 ? "row is" : "rows are"} still in ${[...new Set(irish.map((i) => STATUS_LABEL[i.status].toLowerCase()))].join(" / ")}`
            : "There aren’t any Irish rows at all yet"}
          , and the UK’s rules aren’t Ireland’s — entry requirements and booklet names
          differ. Until this is filled, an Irish owner shouldn’t be shown British rules
          wearing a green coat, and launch copy shouldn’t promise Irish travel guidance.
        </Notice>
      )}

      {stale.length > 0 && (
        <Notice>
          <b>{stale.length} {stale.length === 1 ? "row hasn’t" : "rows haven’t"} been checked against the source in over 90 days</b>
          {stalePublished.length > 0
            ? `, and ${stalePublished.length} of ${stale.length === 1 ? "them is" : "them are"} published, so owners are reading it now`
            : ""}
          . Travel rules move without asking, so a stale row is a wrong row waiting to
          happen: {stale.map((i) => `${i.title} (${Math.abs(daysUntil(i.checkedOn))} days)`).join("; ")}.
        </Notice>
      )}

      <Tabs value={kind} onChange={setKind} tabs={[
        { key: "all", label: "Everything" },
        { key: "country_rule", label: "Country & travel rules" },
        { key: "vaccine", label: "Vaccine catalogue" },
        { key: "symptom_guide", label: "Symptom guides" }]} />
      <Card title={`Reference rows (${rows.length} of ${data.length})`} accent="#1FA8A0">
        <div className="filters">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title or source"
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
        </div>

        <p className="muted small">
          The workflow runs one way — draft → in review → approved → published — and the
          database refuses a jump. Clinical rows need a named vet reviewer before they can
          be approved; “the team looked at it” isn’t a reviewer.
        </p>

        {rows.length ? (
          <Table head={["Row", "Country", "Source", "Checked", "Reviewer", "Status", "Next step"]}>
            {rows.map((item) => {
              const next = NEXT[item.status];
              const open = expanded === item.id;
              const needsReviewer = item.clinical && (item.status === "in_review" || item.status === "approved");
              return (
                <Fragment key={item.id}>
                  <tr>
                    <td style={{ minWidth: 220 }}>
                      <b>{item.title}</b>
                      <div className="row" style={{ marginTop: 5 }}>
                        <Pill tone="lilac">{KIND_LABEL[item.kind]}</Pill>
                        {item.clinical && <Pill tone="pink">Clinical</Pill>}
                        <button
                          className="btn small"
                          onClick={() => setExpanded(open ? null : item.id)}
                          aria-expanded={open}
                        >
                          {open ? "Hide history" : `History (${item.history.length})`}
                        </button>
                      </div>
                    </td>
                    <td><Pill tone={item.country === "IE" ? "amber" : "teal"}>{item.country}</Pill></td>
                    <td>{item.source}</td>
                    <td>
                      {fmtDate(item.checkedOn)}
                      <div className="muted small">{Math.abs(daysUntil(item.checkedOn))} days ago</div>
                      {item.stale && <Pill tone="red">Stale</Pill>}
                      <div style={{ marginTop: 6 }}><button className="btn small" onClick={async () => { await repo().markReferenceChecked(item.id); invalidate("reference"); invalidate("audit"); toast("Marked checked", `${item.title} — checked against ${item.source} today.`); }}>Mark checked</button></div>
                    </td>
                    <td>
                      {item.reviewer
                        ? <b>{item.reviewer}</b>
                        : item.clinical
                          ? <span className="muted small">No vet named yet</span>
                          : <span className="muted small">Not clinical</span>}
                    </td>
                    <td><Pill tone={statusTone(item.status)}>{STATUS_LABEL[item.status]}</Pill></td>
                    <td style={{ minWidth: 220 }}>
                      {next ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                          {needsReviewer && (
                            <div>
                              <label htmlFor={`vet-${item.id}`}>
                                Named vet reviewer{item.reviewer ? " (already on record)" : " — required"}
                              </label>
                              <input
                                id={`vet-${item.id}`}
                                value={reviewers[item.id] ?? ""}
                                onChange={(e) => setReviewers((r) => ({ ...r, [item.id]: e.target.value }))}
                                placeholder={item.reviewer ?? "e.g. Dr Ana Patel BVSc"}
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
                            try { const rv = (reviewers[item.id] ?? "").trim() || undefined;
                              await repo().transitionReference(item.id, "approved", rv);
                              await repo().transitionReference(item.id, "published", rv);
                              invalidate("reference"); toast("Approved & published", "The app can quote it from now on."); }
                            catch (e) { setErrors((prev) => ({ ...prev, [item.id]: e instanceof Error ? e.message : String(e) })); }
                            finally { setBusy(null); }
                          }}>Approve &amp; publish</button>}
                          {errors[item.id] && <span className="err">{errors[item.id]}</span>}
                        </div>
                      ) : (
                        <span className="muted small">Live in the app. Re-check the source before it goes stale.</span>
                      )}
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
    </Page>
  );
}
