"use client";
// Help Articles, labelled for what they are: rows the app doesn't fetch yet.
//
// This page used to hold contact and legal config, copy keys, announcements,
// feature flags and maintenance as well. Settings moved to App Settings on
// admin_save_settings(), legal text became versioned documents, and copy
// keys are gone entirely — paywall copy lives in the published config, and a
// second copy system is how drift starts. What's left is the one thing that
// still isn't live, so it says so at the top instead of presenting an editor
// as if owners were reading it.
import Link from "next/link";
import { qk, useQuery } from "@/lib/cache";
import { repo } from "@/lib/repository";
import { Card, Empty, Grid, Loading, Notice, Page, Pill, Table, fmtDate, toneFor } from "@/components/ui";

export default function ContentPage() {
  const { data, error } = useQuery(qk("content"), () => repo().content());
  if (!data) return <Page title="Help Articles"><Loading error={error} /></Page>;

  return <Page title="Help Articles"
    sub="Written and reviewed here, not yet read by anyone. The date range doesn't apply — this is what exists now.">
    <Notice tone="amber">
      <b>Not in the app yet.</b> <code>help_articles</code> is complete in the database and the
      app fetches none of it, so &ldquo;published&rdquo; below means published in the table, not
      visible to an owner. Wiring the app&apos;s help screen to these rows is the preferred fix
      in the settings contract; until that build lands, this page is a list rather than an
      editor pretending otherwise.
    </Notice>

    <Card title={`Articles (${data.helpArticles.length})`} accent="#1FA8A0">
      <p className="muted small" style={{ marginTop: 0 }}>
        Anything clinical or legal — the travel window, for instance — sits in review until
        someone qualified has read it, the same rule Reference Data follows. English ships
        first for the UK and Ireland; German stays visibly absent rather than machine-filled,
        because care copy in the wrong words is worse than care copy that admits it&apos;s coming.
      </p>
      {data.helpArticles.length ? <Table head={["Article", "Language", "Status in the table", "Last updated"]}>
        {data.helpArticles.map((a) => <tr key={a.id}>
          <td><b>{a.title}</b></td>
          <td><Pill tone={a.locale === "de" ? "lilac" : "teal"}>{a.locale}</Pill></td>
          <td><Pill tone={toneFor(a.status)}>{a.status.replaceAll("_", " ")}</Pill>
            {a.status === "published" && <div className="muted small">still not fetched by the app</div>}</td>
          <td>{fmtDate(a.updated)}</td>
        </tr>)}
      </Table> : <Empty text="No help articles in the database yet. When the app's help screen is wired up, this is where they'll be checked." />}
    </Card>
    <div style={{ height: 16 }} />
    <Grid cols={2}>
      <Card title="Where the rest went" accent="#F07D1A">
        <ul className="small" style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 8 }}>
          <li><Link href="/app-settings" style={{ fontWeight: 700, color: "#B85E08" }}>App Settings</Link> —
            contact, maintenance and versions, free limits and paywall copy, links, reminder lead
            times, trust and safety, announcements, and the three kill switches a trigger reads.</li>
          <li><Link href="/legal" style={{ fontWeight: 700, color: "#B85E08" }}>Legal Documents</Link> —
            terms, privacy and refund as versioned Markdown with acceptances, instead of version
            labels and placeholder URLs.</li>
          <li><b>Copy keys are gone.</b> Nothing fetched them, and paywall copy now lives in the
            published config. One copy system, or the two drift.</li>
        </ul>
      </Card>
      <Card title="What would make help real" accent="#8B7CF6">
        <p className="small" style={{ marginTop: 0 }}>
          An app help screen reading published rows for the owner&apos;s locale, cached for
          offline, with the support address from App Settings at the bottom. The table already
          carries slug, locale, category, order and status, so the database side is done.
        </p>
        <p className="muted small" style={{ marginBottom: 0 }}>
          Whether that goes in now is your call — it&apos;s listed among the decisions waiting on
          you in the settings contract, and this panel won&apos;t grow an editor before the answer
          is yes.
        </p>
      </Card>
    </Grid>
  </Page>;
}
