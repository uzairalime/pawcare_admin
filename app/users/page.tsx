"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Card, Empty, Loading, Notice, Page, Pill, Table, Tabs, downloadCsv, fmtDate, toast, toneFor } from "@/components/ui";
import { StatusPill } from "@/components/moderation";
import { qk, useQuery } from "@/lib/cache";
import { repo } from "@/lib/repository";
import type { AdminUserRow } from "@/lib/types";

const AVATAR_COLORS = ["#F07D1A", "#8B7CF6", "#1FA8A0", "#EF7FA6", "#3FA45B", "#E8B33C", "#5B8DEF"];
function avatarColor(name: string): string {
  let h = 0; for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";
const countryLabel = (c: string) => (c === "GB" ? "🇬🇧 GB" : c === "IE" ? "🇮🇪 IE" : c);

type Tab = "users" | "households" | "devices";

function Person({ u }: { u: AdminUserRow }) {
  return (
    <div className="row" style={{ flexWrap: "nowrap", gap: 10 }}>
      <span className="avatar" style={{ background: avatarColor(u.name) }}>{initials(u.name)}</span>
      <span style={{ minWidth: 0 }}>
        <Link href={`/users/${u.id}`}>{u.name}</Link>
        <br /><span className="muted small">{u.email}</span>
      </span>
    </div>
  );
}

export default function UsersPage() {
  const [tab, setTab] = useState<Tab>("users");
  const [q, setQ] = useState("");
  const [country, setCountry] = useState("");
  const [plan, setPlan] = useState("");
  const [status, setStatus] = useState("");

  const filters = { q: q.trim() || undefined, country: country || undefined, plan: plan || undefined, status: status || undefined };
  const { data, loading, error } = useQuery(
    qk("users", { q: filters.q ?? "", country, plan, status }),
    () => repo().users(filters),
  );

  const { data: stats } = useQuery(qk("users-stats"), () => repo().usersStats());
  const households = useMemo(() => (data ?? []).filter((u) => u.householdSize > 1), [data]);
  const deviceTotals = useMemo(() => {
    const rows = data ?? [];
    return {
      devices: rows.reduce((n, u) => n + u.devices, 0),
      multi: rows.filter((u) => u.devices > 1).length,
      none: rows.filter((u) => u.devices === 0).length,
      accounts: rows.length,
    };
  }, [data]);

  return (
    <Page title="Users"
      sub="The owner directory — account and plan metadata only. Pet medical data never appears in a list like this; it sits behind break-glass on the individual pet, with a reason and an audit trail.">
      <Notice tone="teal"><b>Privacy by design.</b> This directory is account metadata only — admins have no standing access to pets or medical records at all. The one way in is break-glass on an individual pet: a reason, 30 minutes, read-only, audited, and the owner is notified. Push tokens never appear anywhere in this panel.</Notice>
      {stats && <div className="kpis">
        <div className="kpi"><span className="kpi-label">Households</span><strong>{stats.households}</strong><span className="kpi-note">Accounts sharing pets with family</span></div>
        <div className="kpi"><span className="kpi-label">Shared pets</span><strong>{stats.sharedPets}</strong><span className="kpi-note">Pets with more than one carer</span></div>
        <div className="kpi"><span className="kpi-label">Active devices</span><strong>{stats.iosDevices + stats.androidDevices}</strong><span className="kpi-note">{stats.iosDevices} iOS · {stats.androidDevices} Android</span></div>
        <div className="kpi"><span className="kpi-label">Stale push tokens</span><strong>{stats.stalePushTokens}</strong><span className="kpi-note">Clean them in Messaging</span></div>
      </div>}
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: "users", label: "Users" },
        { key: "households", label: `Households${data ? ` (${households.length})` : ""}` },
        { key: "devices", label: "Devices" },
      ]} />

      <div className="filters">
        <input type="search" placeholder="Search name or email…" value={q}
          onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
        <select value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country">
          <option value="">UK &amp; Ireland</option>
          <option value="GB">🇬🇧 United Kingdom (GB)</option>
          <option value="IE">🇮🇪 Ireland (IE)</option>
        </select>
        <select value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="Plan">
          <option value="">All plans</option>
          <option value="free">Free</option>
          <option value="premium">Premium</option>
          <option value="lifetime">Lifetime</option>
          <option value="trial">Trial</option>
          <option value="comp">Comped</option>
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="secured">Secured</option>
          <option value="restricted">Restricted</option>
          <option value="suspended">Suspended</option>
          <option value="terminated">Terminated</option>
        </select>
        {(q || country || plan || status) && (
          <button className="btn small" onClick={() => { setQ(""); setCountry(""); setPlan(""); setStatus(""); }}>
            Clear filters
          </button>
        )}
        <button className="btn small" disabled={!data?.length} onClick={async () => {
          // Audit first: if the audit write fails, no file appears.
          await repo().logExport(`users directory (${data!.length} rows, current filters)`);
          downloadCsv("pawcare-users.csv", ["name","email","country","pets","plan","status","signed_up","last_active"],
            data!.map((u) => [u.name, u.email, u.country, u.pets, u.plan, u.status, u.signedUp, u.lastActive]));
          toast("Export ready", `${data!.length} rows — the export is in the audit log under your name.`);
        }}>Export CSV</button>
      </div>

      {loading || !data ? <Loading error={error} /> : tab === "users" ? (
        <Card>
          <p className="muted small" style={{ margin: "0 0 10px" }}>
            {data.length.toLocaleString()} {data.length === 1 ? "account" : "accounts"}
            {(q || country || plan || status) ? " match these filters" : ""}. Loaded once and
            cached per filter set — switching tabs or coming back doesn’t refetch.
          </p>
          {data.length === 0 ? <Empty text="No accounts match. Try clearing a filter — the directory itself isn’t empty." /> : (
            <Table head={["Owner", "Country", "Pets", "Plan", "Status", "Signed up", "Last active", "Tags"]}>
              {data.map((u) => (
                <tr key={u.id}>
                  <td><Person u={u} /></td>
                  <td>{countryLabel(u.country)}</td>
                  <td>{u.pets}</td>
                  <td><Pill tone={toneFor(u.plan)}>{u.plan}</Pill></td>
                  <td><StatusPill status={u.status} scope={u.restrictionScope} until={u.statusUntil} /></td>
                  <td>{fmtDate(u.signedUp)}</td>
                  <td>{fmtDate(u.lastActive)}</td>
                  <td>{u.tags.length
                    ? <span className="row" style={{ gap: 4 }}>{u.tags.map((t) => <Pill key={t} tone="lilac">{t}</Pill>)}</span>
                    : <span className="muted">—</span>}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      ) : tab === "households" ? (
        <>
          <Notice tone="lilac">
            Derived from the directory, so treat it as metadata rather than a households table:
            these are the accounts in your current filter set that share their pets with at
            least one other person. Open an owner to see who they actually share with.
          </Notice>
          <Card>
            {households.length === 0
              ? <Empty text="Nobody in this filter set shares a household yet." />
              : <Table head={["Account holder", "Country", "People", "Pets shared", "Plan", "Last active"]}>
                  {households.map((u) => (
                    <tr key={u.id}>
                      <td><Person u={u} /></td>
                      <td>{countryLabel(u.country)}</td>
                      <td><b>{u.householdSize}</b> <span className="muted small">({u.householdSize - 1} invited)</span></td>
                      <td>{u.pets}</td>
                      <td><Pill tone={toneFor(u.plan)}>{u.plan}</Pill></td>
                      <td>{fmtDate(u.lastActive)}</td>
                    </tr>
                  ))}
                </Table>}
          </Card>
        </>
      ) : (
        <>
          <Notice tone="lilac">
            Device counts come from the directory metadata for your current filters. Push tokens
            aren’t shown anywhere in this panel, ever — there’s no admin view that exposes them.
            Per-device detail (platform, model, app version, push health) lives on each owner.
          </Notice>
          <Card>
            <div className="stat-list" style={{ marginBottom: 16 }}>
              <div><span>Accounts in view</span><b>{deviceTotals.accounts.toLocaleString()}</b></div>
              <div><span>Registered devices</span><b>{deviceTotals.devices.toLocaleString()}</b></div>
              <div><span>With 2+ devices</span><b>{deviceTotals.multi.toLocaleString()}</b></div>
              <div><span>With no device</span><b>{deviceTotals.none.toLocaleString()}</b></div>
            </div>
            {data.length === 0
              ? <Empty text="No accounts in this filter set, so no devices to count." />
              : <Table head={["Owner", "Country", "Devices", "Plan", "Status", "Last active"]}>
                  {[...data].sort((a, b) => b.devices - a.devices).map((u) => (
                    <tr key={u.id}>
                      <td><Person u={u} /></td>
                      <td>{countryLabel(u.country)}</td>
                      <td>{u.devices === 0 ? <Pill tone="amber">none registered</Pill> : <b>{u.devices}</b>}</td>
                      <td><Pill tone={toneFor(u.plan)}>{u.plan}</Pill></td>
                      <td><StatusPill status={u.status} scope={u.restrictionScope} until={u.statusUntil} /></td>
                      <td>{fmtDate(u.lastActive)}</td>
                    </tr>
                  ))}
                </Table>}
          </Card>
        </>
      )}
    </Page>
  );
}
