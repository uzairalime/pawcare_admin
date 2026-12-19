"use client";
// Messaging, split on purpose. Reminder health is transactional and time-
// critical; campaigns are consent-only marketing that needs an approver. They
// never share a queue, because a launch email can wait an hour and a dose
// reminder can’t.
import { useMemo, useState } from "react";
import { invalidate, qk, useQuery } from "@/lib/cache";
import { useRange } from "@/lib/range";
import { repo } from "@/lib/repository";
import {
  Bars, Card, Empty, Grid, Hbars, Kpis, Loading, Modal, Notice, Page, Pill, Table, Tabs, fmtDate, toast,
} from "@/components/ui";

type Tab = "reminders" | "campaigns";

const GUARDRAILS = [
  {
    title: "Marketing consent only",
    detail: "The audience is built from recorded consent, not from “has an account”. Owning a pet in PawCare isn’t permission to sell to someone.",
  },
  {
    title: "A named approver, every time",
    detail: "Whoever writes a campaign isn’t whoever approves it. No approver on the row means no send, whatever the schedule says.",
  },
  {
    title: "Its own queue and its own sender",
    detail: "Campaigns never share a queue, a rate limit or a reputation with dose reminders. If marketing gets throttled, care still lands on time.",
  },
  {
    title: "No borrowed urgency",
    detail: "Clinical language belongs to reminders. A campaign doesn’t get to say “due today” about a discount, or it’ll train owners to ignore the real thing.",
  },
  {
    title: "Quiet hours and a working unsubscribe",
    detail: "UK and Irish evenings stay quiet, and leaving takes one tap. Someone who unsubscribes from marketing keeps every reminder — the two are separate choices.",
  },
];

export default function MessagingPage() {
  const { range, label } = useRange();
  const [tab, setTab] = useState<Tab>("reminders");
  const [channel, setChannel] = useState("all"); const [newCampaign, setNewCampaign] = useState(false);

  const { data, error } = useQuery(
    qk("messaging", { ...range }),
    () => repo().messaging(range),
  );

  const failures = useMemo(
    () => (data?.failures ?? []).filter((f) => channel === "all" || f.channel === channel),
    [data, channel],
  );

  if (!data) {
    return (
      <Page title="Messaging" sub="Reminders first, campaigns a distant second.">
        <Loading error={error} />
      </Page>
    );
  }

  const failureByCategory = [...new Set(data.failures.map((f) => f.category))]
    .map((category) => ({
      label: category,
      value: data.failures.filter((f) => f.category === category).length,
    }))
    .sort((a, b) => b.value - a.value);
  const doseFailures = data.failures.filter((f) => f.category === "dose").length;
  const unapproved = data.campaigns.filter((c) => !c.approver);

  return (
    <Page
      title="Messaging"
      sub={`For ${label}. Reminders and campaigns live in separate lanes here because they live in separate queues in the system.`}
    >
      <Grid cols={2}>
        <Card title="🔔 Reminders — transactional" accent="#F07D1A">
          <p style={{ margin: 0 }}>
            Dose, vaccine, travel and appointment reminders an owner asked PawCare to send.
            Free on every plan, time-critical, and never held up by anything marketing is
            doing. A failure here is a care problem, not a deliverability statistic.
          </p>
        </Card>
        <Card title="✉ Campaigns — consent only" accent="#8B7CF6">
          <p style={{ margin: 0 }}>
            Occasional marketing to people who said yes, approved by a named second person.
            Campaigns can always wait an hour; that’s exactly why they don’t get to share a
            queue with a dose reminder.
          </p>
        </Card>
      </Grid>

      <Notice tone="red"><b>The hard split:</b> care reminders are transactional and always win. Campaigns run in a separate queue, to marketing consent only, after a named approver — a launch email can wait an hour, a dose reminder can&apos;t. Unsubscribing from marketing never touches a single reminder.</Notice>
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "reminders", label: "Reminder health" },
          { key: "campaigns", label: `Campaigns${unapproved.length ? ` · ${unapproved.length} need an approver` : ""}` },
        ]}
      />

      {tab === "reminders" && (
        <>
          <Kpis items={data.kpis} />
          <Card title="Reminder delivery" accent="#0f766e">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <div className="stat-list" style={{ flex: 1 }}>
                <div><span>Quiet hours</span><b>{data.quietHours.start}–{data.quietHours.end}</b></div>
                <div><span>Stale push tokens</span><b>{data.staleTokens}</b></div>
                <div><span>Channels</span><b style={{ fontSize: 15 }}>Push first · email opt-in</b></div>
              </div>
              <button className="btn" disabled={!data.staleTokens} onClick={async () => { const n = await repo().cleanPushTokens(); invalidate("messaging"); invalidate("users-stats"); invalidate("audit"); toast("Tokens cleaned", `${n} stale tokens removed. Those devices re-register on next launch.`); }}>
                {data.staleTokens ? `Clean ${data.staleTokens} stale tokens` : "No stale tokens"}</button>
            </div>
            <p className="muted small" style={{ marginBottom: 0 }}>Non-urgent reminders wait out quiet hours (22:00–07:00, owner&apos;s timezone); a dose that&apos;s genuinely due still lands. Stale tokens are mostly reinstalls and new phones — cleaning them stops us counting failures that aren&apos;t real.</p>
          </Card>
          <div style={{ height: 16 }} />

          {doseFailures > 0 && (
            <Notice>
              <b>{doseFailures} dose reminder{doseFailures === 1 ? "" : "s"} failed in this range.</b>{" "}
              Most push failures are dead device tokens after a reinstall or a new phone, so
              the fix is usually a fresh token on next launch rather than anything an admin
              can force. What matters is that the owner isn’t left thinking PawCare has them
              covered when it hasn’t — the app should say reminders are off on this device.
            </Notice>
          )}

          <Card title="Reminders delivered" accent="#F07D1A">
            <p className="muted small" style={{ marginTop: 0 }}>
              Hover a bar for the count and its failures. The bucket follows the global
              range, so a year reads by month and a week reads by day.
            </p>
            <Bars data={data.deliveries} color="#F07D1A" height={170} />
          </Card>
          <div style={{ height: 16 }} />

          <Grid cols={2}>
            <Card title={`Delivery failures (${failures.length})`} accent="#EF7FA6">
              <div className="filters">
                <select value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Channel">
                  <option value="all">Push and email</option>
                  <option value="push">Push only</option>
                  <option value="email">Email only</option>
                </select>
              </div>
              {failures.length ? (
                <Table head={["When", "Channel", "Reminder", "Owner", "Error"]}>
                  {failures.map((f, i) => (
                    <tr key={`${f.at}-${f.user}-${i}`}>
                      <td>{fmtDate(f.at)}</td>
                      <td><Pill tone={f.channel === "push" ? "orange" : "teal"}>{f.channel}</Pill></td>
                      <td>
                        {f.category}
                        {f.category === "dose" && <> <Pill tone="red">Care</Pill></>}
                      </td>
                      <td>{f.user}</td>
                      <td className="muted small"><code>{f.error}</code></td>
                    </tr>
                  ))}
                </Table>
              ) : <Empty text="No failures in this range. Every reminder we sent, landed." />}
              {failureByCategory.length > 1 && (
                <>
                  <h3>Failures by reminder kind</h3>
                  <Hbars data={failureByCategory} />
                </>
              )}
            </Card>

            <Card title="Reminder templates" accent="#1FA8A0">
              <p className="muted small" style={{ marginTop: 0 }}>
                Push carries the time-critical ones. Email joins in only where the owner
                opted in, because an inbox isn’t where a dose gets noticed.
              </p>
              {data.templates.length ? (
                <Table head={["Template", "Channel", "What the owner reads", "Updated"]}>
                  {data.templates.map((t) => (
                    <tr key={t.key}>
                      <td><code>{t.key}</code></td>
                      <td>{t.channel}</td>
                      <td>{t.subject}</td>
                      <td>{fmtDate(t.updated)}</td>
                    </tr>
                  ))}
                </Table>
              ) : <Empty text="No reminder templates yet." />}
              <p className="muted small">
                Templates are read-only here. Changing reminder wording goes through the
                same review as other care copy, so it isn’t a quick edit in an admin panel.
              </p>
            </Card>
          </Grid>
        </>
      )}

      {tab === "campaigns" && (
        <>
          <Notice tone="lilac">
            <b>Nothing on this tab can delay a reminder.</b> Campaigns run in their own
            queue, to owners who gave marketing consent, after a named approver has read
            them. There’s no send button here yet, and that’s honest rather than missing:
            the approval workflow has to exist before the button does.
          </Notice>

          <div className="row" style={{ marginBottom: 12 }}><button className="btn primary" onClick={() => setNewCampaign(true)}>New campaign</button><span className="muted small">Starts as a Draft, marketing consent only, approver required before any send.</span></div>
          <Card title="Campaigns" accent="#8B7CF6">
            {data.campaigns.length ? (
              <Table head={["Campaign", "Status", "Audience", "Approver", "Scheduled", ""]}>
                {data.campaigns.map((c) => (
                  <tr key={c.id}>
                    <td><b>{c.name}</b></td>
                    <td>
                      <Pill tone={c.status === "sent" ? "green" : c.status === "scheduled" ? "amber" : "neutral"}>
                        {c.status}
                      </Pill>
                    </td>
                    <td>{c.audience}</td>
                    <td>{c.approver ?? <Pill tone="amber">Needs an approver</Pill>}</td>
                    <td>{c.scheduled ? fmtDate(c.scheduled) : <span className="muted">Not scheduled</span>}</td>
                    <td>
                      <button
                        className="btn small"
                        disabled
                        title={c.approver
                          ? "Scheduling isn’t wired into the admin repository yet"
                          : "A named approver has to read this before it can be scheduled"}
                      >
                        {c.approver ? "Schedule (not wired yet)" : "Waiting on approval"}
                      </button>
                    </td>
                  </tr>
                ))}
              </Table>
            ) : <Empty text="No campaigns yet. PawCare has a launch to announce before it has marketing to send." />}
          </Card>
          <div style={{ height: 16 }} />

          <Card title="The rules a campaign has to pass" accent="#3FA45B">
            {GUARDRAILS.map((g) => (
              <div className="alert-row" key={g.title}>
                <span className="sev" style={{ background: "#3FA45B" }} />
                <div>
                  <b>{g.title}</b>
                  <div className="muted small">{g.detail}</div>
                </div>
              </div>
            ))}
          </Card>
        </>
      )}
      {newCampaign && <CampaignModal onClose={() => setNewCampaign(false)} />}
    </Page>
  );
}
function CampaignModal({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(""); const [audience, setAudience] = useState("Marketing consent only");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  return <Modal title="New campaign" onClose={onClose}>
    <div className="field"><label>Name</label><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Travel season, without the panic" /></div>
    <div className="field"><label>Audience (opt-in only, always)</label>
      <select value={audience} onChange={(e) => setAudience(e.target.value)}>
        <option>Marketing consent only</option><option>Marketing consent · UK</option><option>Marketing consent · Ireland</option>
        <option>Waitlist + consent</option><option>Marketing consent · Premium</option>
      </select></div>
    <p className="muted small">It starts as a <b>Draft</b>. There&apos;s no audience here that includes people who didn&apos;t say yes, and a named approver has to read it before it can be scheduled.</p>
    {err && <p className="err">{err}</p>}
    <div className="row">
      <button className="btn primary" disabled={busy || name.trim().length < 3} onClick={async () => {
        setBusy(true); try { await repo().createCampaign(name.trim(), audience); invalidate("messaging"); invalidate("audit"); toast("Campaign drafted", "Draft saved — it needs an approver before anything sends."); onClose(); }
        catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
      }}>{busy ? "Saving…" : "Save draft"}</button>
      <button className="btn" onClick={onClose}>Cancel</button>
    </div>
  </Modal>;
}
