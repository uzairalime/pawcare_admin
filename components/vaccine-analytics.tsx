"use client";
// Where reminder dates come from, from admin_vaccine_source_stats.
//
// The flow has one main job — leave the owner with a date PawCare can
// remind from, ideally the one the vet wrote — so this card leads with
// the failure share rather than burying it in a breakdown. Everything is
// an aggregate count; no pet, owner or medical record is reachable from
// here, and the range is the same global date bar every other module reads.
import { useState } from "react";
import { Card, Empty, Grid, Loading, Notice, Pill, Table, Tabs } from "@/components/ui";
import { qk, useQuery } from "@/lib/cache";
import { useRange } from "@/lib/range";
import { isDemoMode, repo } from "@/lib/repository";
import {
  VACCINE_DATE_SOURCES, VACCINE_SOURCE_BLURB, VACCINE_SOURCE_LABEL,
  type VaccineDateSource, type VaccineStatsBucket,
} from "@/lib/vaccines";

const SOURCE_COLOR: Record<VaccineDateSource, string> = {
  vet_card: "#1E7A4F",
  country_schedule: "#0F766E",
  general_guidance: "#D9930D",
  owner_record: "#7A5AA6",
  no_date: "#B42318",
};
const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
const countryLabel = (c: string) =>
  c === "GB" ? "GB — United Kingdom" : c === "IE" ? "IE — Ireland" : c || "Country not set";

function SourceBars({ bucket }: { bucket: VaccineStatsBucket }) {
  return (
    <div className="hbars">
      {VACCINE_DATE_SOURCES.map((src) => {
        const n = bucket.bySource[src];
        return (
          <div key={src} style={{ marginBottom: 4 }}>
            <div className="hbar" title={VACCINE_SOURCE_BLURB[src]}>
              <span style={src === "no_date" && n > 0 ? { color: "#B42318", fontWeight: 800 } : undefined}>
                {VACCINE_SOURCE_LABEL[src]}
              </span>
              <div className="track">
                <div style={{ width: `${pct(n, bucket.total)}%`, background: SOURCE_COLOR[src] }} />
              </div>
              <b>{n.toLocaleString()} · {pct(n, bucket.total)}%</b>
            </div>
            <div className="muted small" style={{ margin: "2px 0 8px" }}>{VACCINE_SOURCE_BLURB[src]}</div>
          </div>
        );
      })}
    </div>
  );
}

export function VaccineAnalyticsCard() {
  const { range, label } = useRange();
  const [view, setView] = useState<"created" | "current">("created");
  // Its own query, so a stats function that isn't live yet — or a role
  // without analytics.read — costs this card and nothing else on the page.
  const { data, loading, error } = useQuery(
    qk("vaccine-source-stats", { ...range }),
    () => repo().vaccineSourceStats(range),
  );

  if (loading || !data) {
    return (
      <Card title="Vaccine reminder dates — where they come from" accent="#1E7A4F">
        <Loading error={error} />
      </Card>
    );
  }
  if (!data.available) {
    return (
      <Card title="Vaccine reminder dates — where they come from" accent="#1E7A4F">
        <Empty text={data.unavailableReason
          ?? "The vaccine stats function isn't live in the database yet, so there's nothing honest to show here. The rest of Analytics is unaffected."} />
      </Card>
    );
  }

  const bucket = view === "created" ? data.created : data.current;
  const noDate = bucket.bySource.no_date;
  const noDatePct = pct(noDate, bucket.total);
  const vetCardPct = pct(bucket.bySource.vet_card, bucket.total);
  const viewWords = view === "created" ? `created ${label}` : "that drive reminders today";
  const otherKinds = Object.entries(bucket.byKind)
    .filter(([k, n]) => k !== "vaccine" && n > 0)
    .map(([k, n]) => `${n.toLocaleString()} ${k === "deworming" ? "worming" : k === "flea_tick" ? "flea & tick" : k}`)
    .join(" · ");

  return (
    <div>
      <Card title="Vaccine reminder dates — where they come from" accent="#1E7A4F">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
          <p className="muted small" style={{ marginTop: 0, maxWidth: 640 }}>
            The vet&apos;s date wins; a country schedule is the fallback, general guidance
            the last resort. Vaccines only — worming typed from memory shouldn&apos;t dilute
            the vet-card share — and aggregates only, from Postgres: no owner, pet or
            medical record is reachable from this card.
          </p>
          {isDemoMode() && <Pill tone="amber">Demo data — sample records</Pill>}
        </div>

        <Tabs value={view} onChange={setView} tabs={[
          { key: "created", label: `Created in this range (${data.created.total.toLocaleString()})` },
          { key: "current", label: `Current active (${data.current.total.toLocaleString()})` },
        ]} />

        {bucket.total === 0 ? (
          <Empty text={view === "created"
            ? `No vaccine records were created ${label}. Widen the date range at the top, or look at the current active records.`
            : "No active vaccine records exist yet, so there's no breakdown to show."} />
        ) : (
          <>
            {noDate > 0 ? (
              <Notice tone={noDatePct >= 10 ? "red" : "amber"}>
                <b>
                  {noDate.toLocaleString()} of {bucket.total.toLocaleString()} records
                  ({noDatePct}%) {viewWords} have no reminder date at all.
                </b>{" "}
                That&apos;s the flow failing its main job: PawCare has nothing to remind
                from, so the next booster depends on the owner remembering by themselves.
                {bucket.bySource.general_guidance > bucket.bySource.country_schedule && (
                  <> General guidance is also out-answering the country schedules here,
                  which usually means a published catalogue row is missing rather than
                  owners doing anything wrong.</>
                )}
              </Notice>
            ) : (
              <Notice tone="teal">
                <b>Every one of the {bucket.total.toLocaleString()} records {viewWords} has a reminder date.</b>{" "}
                That&apos;s the flow doing its main job; the breakdown below says how good
                those dates are.
              </Notice>
            )}

            <div className="stat-list" style={{ marginBottom: 18 }}>
              <div style={noDate > 0 ? { outline: "2px solid #B42318", outlineOffset: -2 } : undefined}>
                <span>No reminder date</span>
                <b style={noDate > 0 ? { color: "#B42318" } : undefined}>{noDatePct}%</b>
                <div className="muted small">{noDate.toLocaleString()} records with nothing to remind from</div>
              </div>
              <div>
                <span>Date from the vet&apos;s card</span>
                <b>{vetCardPct}%</b>
                <div className="muted small">{bucket.bySource.vet_card.toLocaleString()} records — the tier we want</div>
              </div>
              <div>
                <span>Card attached</span>
                <b>{pct(bucket.cardAttached, bucket.total)}%</b>
                <div className="muted small">
                  {bucket.cardAttached.toLocaleString()} records keep the photo or document
                  the date came from
                </div>
              </div>
              <div>
                <span>Picked from the catalogue</span>
                <b>{pct(bucket.catalogue, bucket.catalogue + bucket.freeText || bucket.total)}%</b>
                <div className="muted small">
                  {bucket.catalogue.toLocaleString()} catalogue · {bucket.freeText.toLocaleString()} typed freehand
                </div>
              </div>
            </div>

            <Grid cols={2}>
              <div>
                <h3 style={{ marginTop: 0 }}>The four tiers, plus the gap</h3>
                <SourceBars bucket={bucket} />
              </div>
              <div>
                <h3 style={{ marginTop: 0 }}>Catalogue versus freehand</h3>
                <p className="muted small">
                  Freehand names aren&apos;t owners misbehaving — the booklet always wins.
                  A rising freehand share usually means the catalogue is missing a name
                  people actually have on their cards, which is a Reference Data job.
                </p>
                <div className="hbars">
                  {[
                    { label: "From the catalogue", n: bucket.catalogue, color: "#0F766E" },
                    { label: "Typed freehand", n: bucket.freeText, color: "#E2620F" },
                  ].map((r) => (
                    <div className="hbar" key={r.label}>
                      <span>{r.label}</span>
                      <div className="track">
                        <div style={{ width: `${pct(r.n, bucket.catalogue + bucket.freeText || bucket.total)}%`, background: r.color }} />
                      </div>
                      <b>{r.n.toLocaleString()} · {pct(r.n, bucket.catalogue + bucket.freeText || bucket.total)}%</b>
                    </div>
                  ))}
                </div>
                <p className="muted small" style={{ marginTop: 14 }}>
                  Created-in-range follows the date bar at the top of the panel
                  ({label}); current ignores it on purpose, because a record with no
                  reminder date stays a problem after the range moves on.
                  {view === "current" && data.currentSuperseded > 0 && (
                    <> Current counts active rows only — {data.currentSuperseded.toLocaleString()} of{" "}
                    {data.currentTotal.toLocaleString()} vaccine rows were superseded by a
                    booster, and that history doesn&apos;t drive reminders.</>
                  )}
                  {otherKinds && <> Beside the vaccines: {otherKinds}.</>}
                </p>
              </div>
            </Grid>

            <h3>By the pet&apos;s country</h3>
            {bucket.byCountry.length === 0 ? (
              <Empty text="The stats function didn't return a country split for this view." />
            ) : (
              <Table head={["Country", "Records", "Vet's card", "Country schedule", "General guidance", "No reminder date", "Card attached"]}>
                {bucket.byCountry.map((c) => {
                  const tiered = VACCINE_DATE_SOURCES.some((s) => c.bySource[s] > 0);
                  const cell = (n: number) => tiered ? `${n.toLocaleString()} · ${pct(n, c.total)}%` : "—";
                  return (
                    <tr key={c.country}>
                      <td><Pill tone={c.country === "IE" ? "amber" : "teal"}>{c.country || "—"}</Pill>{" "}
                        <span className="muted small">{countryLabel(c.country).replace(/^[A-Z]{2} — /, "")}</span></td>
                      <td><b>{c.total.toLocaleString()}</b></td>
                      <td>{cell(c.bySource.vet_card)}</td>
                      <td>{cell(c.bySource.country_schedule)}</td>
                      <td>{cell(c.bySource.general_guidance)}</td>
                      <td style={c.bySource.no_date > 0 ? { color: "#B42318", fontWeight: 800 } : undefined}>
                        {cell(c.bySource.no_date)}
                      </td>
                      <td>{tiered || c.cardAttached ? `${c.cardAttached.toLocaleString()} · ${pct(c.cardAttached, c.total)}%` : "—"}</td>
                    </tr>
                  );
                })}
              </Table>
            )}
            {bucket.byCountry.some((c) => c.country === "IE" && c.bySource.country_schedule === 0 && c.total > 0) && (
              <p className="muted small">
                Ireland has records but no country-schedule dates — and there can&apos;t be
                any until Irish catalogue rows are published with a real checked source,
                because the database refuses that tier without one. Irish owners fall
                through to general guidance or their own typing meanwhile. That gap is
                ours, not theirs.
              </p>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
