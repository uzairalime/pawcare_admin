"use client";
import { useState, type ReactNode } from "react";
import type { FunnelStep, Kpi, SeriesPoint } from "@/lib/types";
import { fmtMoney } from "@/lib/global";

export function Page({ title, sub, children, actions }: { title: string; sub?: string; children: ReactNode; actions?: ReactNode }) {
  return <main className="page"><header className="page-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{actions}</header>{children}</main>;
}
export function Card({ title, children, accent, span }: { title?: string; children: ReactNode; accent?: string; span?: boolean }) {
  return <section className={`card${span ? " span" : ""}`}>{title && <h2>{accent && <span className="dot" style={{ background: accent }} />}{title}</h2>}{children}</section>;
}
export function Grid({ children, cols = 2 }: { children: ReactNode; cols?: number }) {
  return <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>{children}</div>;
}
export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: string }) {
  return <span className={`pill ${tone}`}>{children}</span>;
}
export function toneFor(v: string): string {
  if (["active","published","ok","processed","live","connected","completed","approved","premium"].includes(v)) return "green";
  if (["high","urgent","failed","billing_issue","suspended","erasure"].includes(v)) return "red";
  if (["pending","in_review","grace","trial","scheduled","received","in_progress","medium","queued"].includes(v)) return "amber";
  if (["draft","free","closed","not_connected","duplicate"].includes(v)) return "neutral";
  return "lilac";
}
export function Kpis({ items }: { items: Kpi[] }) {
  const accents = ["#F07D1A", "#8B7CF6", "#1FA8A0", "#EF7FA6", "#3FA45B", "#E8B33C"];
  return <div className="kpis">{items.map((k, i) => {
    const delta = k.previous == null || k.previous === 0 ? null : Math.round(((k.value - k.previous) / Math.abs(k.previous)) * 100);
    return <div className="kpi" key={k.key} style={{ borderTopColor: accents[i % accents.length] }}>
      <span className="kpi-label">{k.label}</span>
      <strong>{k.format === "money" && k.value === 0 ? "—" : k.format === "money" ? fmtMoney(k.value, k.currency) : k.format === "pct" ? `${k.value}%` : k.value.toLocaleString()}</strong>
      {delta != null && <span className={delta >= 0 ? "delta up" : "delta down"}>{delta >= 0 ? "▲" : "▼"} {Math.abs(delta)}% vs previous period</span>}
      {k.note && <span className="kpi-note">{k.note}</span>}
    </div>;
  })}</div>;
}
export function Bars({ data, color = "#F07D1A", height = 150 }: { data: SeriesPoint[]; color?: string; height?: number }) {
  if (!data.length) return <Empty text="No data in this range." />;
  const max = Math.max(1, ...data.map((d) => d.value));
  const show = data.length > 40 ? data.filter((_, i) => i % Math.ceil(data.length / 40) === 0) : data;
  return <div>
    <div className="bars" style={{ height }}>{show.map((d, i) => (
      <div className="bar-wrap" key={i} title={`${d.label}: ${d.value.toLocaleString()}${d.secondary != null ? ` · ${d.secondary.toLocaleString()}` : ""}`}>
        <div className="bar" style={{ height: `${Math.max(2, (d.value / max) * 100)}%`, background: color }} />
      </div>))}</div>
    <div className="bar-axis"><span>{show[0]?.label}</span><span>{show[Math.floor(show.length / 2)]?.label}</span><span>{show[show.length - 1]?.label}</span></div>
  </div>;
}
export function Hbars({ data }: { data: SeriesPoint[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const colors = ["#F07D1A", "#8B7CF6", "#1FA8A0", "#EF7FA6", "#3FA45B", "#E8B33C", "#5B8DEF"];
  return <div className="hbars">{data.map((d, i) => <div className="hbar" key={d.label}>
    <span>{d.label}</span><div className="track"><div style={{ width: `${(d.value / max) * 100}%`, background: colors[i % colors.length] }} /></div>
    <b>{d.value.toLocaleString()}</b></div>)}</div>;
}
export function Funnel({ steps }: { steps: FunnelStep[] }) {
  const max = Math.max(1, ...steps.map((s) => s.value));
  return <div className="funnel">{steps.map((s, i) => <div className="funnel-row" key={s.label}>
    <span>{s.label}{s.source === "posthog" && <em> · PostHog EU, not connected</em>}</span>
    <div className="track"><div style={{ width: s.source === "posthog" ? "100%" : `${Math.max(3, (s.value / max) * 100)}%`, background: s.source === "posthog" ? "repeating-linear-gradient(45deg,#E7E0D4 0 8px,#F3EEE3 8px 16px)" : ["#F07D1A","#F49B4A","#8B7CF6","#1FA8A0","#EF7FA6","#3FA45B"][i % 6] }} /></div>
    <b>{s.source === "posthog" ? "—" : s.value.toLocaleString()}{i > 0 && s.source !== "posthog" && steps[i-1].source !== "posthog" && steps[i-1].value ? <small title="% of previous step"> {Math.round((s.value / steps[i-1].value) * 100)}% of prev.</small> : null}</b>
  </div>)}</div>;
}
export function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return <div className="table-wrap"><table><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}
export function Empty({ text }: { text: string }) { return <div className="empty">{text}</div>; }
export function Loading({ error }: { error?: string | null }) {
  return error ? <div className="notice red"><b>Couldn’t load this.</b> {error}</div> : <div className="empty">Loading…</div>;
}
export function Notice({ children, tone = "amber" }: { children: ReactNode; tone?: string }) {
  return <div className={`notice ${tone}`}>{children}</div>;
}
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string }[]; value: T; onChange: (t: T) => void }) {
  return <div className="tabs">{tabs.map((t) => <button key={t.key} className={value === t.key ? "on" : ""} onClick={() => onChange(t.key)}>{t.label}</button>)}</div>;
}
/** Reason-required action: the schema refuses reason-less writes, so the UI asks properly. */
export function ReasonButton({ label, title, danger, onConfirm }: { label: string; title: string; danger?: boolean; onConfirm: (reason: string) => Promise<void> }) {
  const [open, setOpen] = useState(false); const [reason, setReason] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  if (!open) return <button className={`btn small${danger ? " danger" : ""}`} onClick={() => setOpen(true)}>{label}</button>;
  return <div className="reason-box"><b>{title}</b>
    <textarea autoFocus placeholder="Reason (required — it goes in the append-only audit log)" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
    {err && <span className="err">{err}</span>}
    <div className="row">
      <button className="btn small primary" disabled={busy || reason.trim().length < 4} onClick={async () => {
        setBusy(true); setErr("");
        try { await onConfirm(reason.trim()); setOpen(false); setReason(""); }
        catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
      }}>{busy ? "Working…" : "Confirm"}</button>
      <button className="btn small" onClick={() => setOpen(false)}>Cancel</button>
    </div></div>;
}
export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button className={`toggle${on ? " on" : ""}`} aria-pressed={on} onClick={() => onChange(!on)}><span />{label && <em>{label}</em>}</button>;
}
export const fmtDate = (d: string | null | undefined) => !d || d === "—" ? "—" : new Date(d.length <= 10 ? d + "T00:00:00Z" : d)
  .toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const daysUntil = (d: string) => Math.round((Date.parse(d) - Date.parse(new Date().toISOString().slice(0, 10))) / 86400000);

/* ---- prototype parity: toasts, modals, charts, CSV, QR alerts ---- */
import { useEffect } from "react";
import type { QrAlert } from "@/lib/types";

/** Dark bottom-right toast, bold title, auto-dismisses in ~4s (prototype behaviour). */
export function toast(title: string, body?: string) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("pawcare-toast", { detail: { title, body } }));
}
export function ToastHost() {
  const [items, setItems] = useState<{ id: number; title: string; body?: string }[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail as { title: string; body?: string };
      const id = Date.now() + Math.random();
      setItems((x) => [...x.slice(-2), { id, ...d }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4000);
    };
    window.addEventListener("pawcare-toast", on);
    return () => window.removeEventListener("pawcare-toast", on);
  }, []);
  return <div className="toast-stack" aria-live="polite">{items.map((t) => (
    <div className="toast" key={t.id}><b>{t.title}</b>{t.body && <span>{t.body}</span>}</div>))}</div>;
}

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  return <div className="drawer-scrim" onClick={onClose} role="presentation">
    <div className={`modal${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 14 }}>
        <h2 style={{ margin: 0 }}>{title}</h2>
        <button className="btn small" onClick={onClose} aria-label="Close">✕</button>
      </div>{children}
    </div></div>;
}

export function downloadCsv(filename: string, head: string[], rows: (string | number)[][]) {
  const cell = (v: string | number) => `"${String(v).replaceAll('"', '""')}"`;
  const csv = [head.join(","), ...rows.map((r) => r.map(cell).join(","))].join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

/** SVG active-users line with new-signup bars behind it, as in the prototype. */
export function LineBars({ data, lineLabel = "Active users", barLabel = "New signups" }: { data: SeriesPoint[]; lineLabel?: string; barLabel?: string }) {
  if (!data.length) return <Empty text="No data in this range." />;
  const show = data.length > 60 ? data.filter((_, i) => i % Math.ceil(data.length / 60) === 0) : data;
  const W = 640, H = 190, P = 8;
  const max = Math.max(1, ...show.map((d) => Math.max(d.value, d.secondary ?? 0)));
  const x = (i: number) => P + (show.length === 1 ? W / 2 : (i * (W - 2 * P)) / (show.length - 1));
  const y = (v: number) => H - 18 - (v / max) * (H - 36);
  const bw = Math.max(2, Math.min(18, (W - 2 * P) / show.length - 3));
  const pts = show.map((d, i) => `${x(i)},${y(d.value)}`).join(" ");
  return <div>
    <div className="row small muted" style={{ marginBottom: 6 }}>
      <span><span className="dot" style={{ background: "#e2620f" }} /> {lineLabel}</span>
      <span><span className="dot" style={{ background: "#cbb8e8", borderRadius: 2 }} /> {barLabel}</span>
    </div>
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`${lineLabel} line with ${barLabel} bars`}>
      {[0.25, 0.5, 0.75, 1].map((f) => <line key={f} x1={P} x2={W - P} y1={y(max * f)} y2={y(max * f)} stroke="#f0e0cd" strokeDasharray="3 4" />)}
      {show.map((d, i) => <rect key={i} x={x(i) - bw / 2} y={y(d.secondary ?? 0)} width={bw} height={Math.max(0, H - 18 - y(d.secondary ?? 0))} rx={3} fill="#cbb8e8" opacity={0.85}>
        <title>{`${d.label}: ${d.value} active · ${d.secondary ?? 0} new signups`}</title></rect>)}
      <polyline points={`${P},${H - 18} ${pts} ${W - P},${H - 18}`} fill="rgba(226,98,15,.12)" stroke="none" />
      <polyline points={pts} fill="none" stroke="#e2620f" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
      {show.map((d, i) => (show.length <= 32 || i % 4 === 0) && <circle key={i} cx={x(i)} cy={y(d.value)} r={3} fill="#fffdf8" stroke="#e2620f" strokeWidth={2}>
        <title>{`${d.label}: ${d.value} active · ${d.secondary ?? 0} new signups`}</title></circle>)}
    </svg>
    <div className="bar-axis"><span>{show[0]?.label}</span><span>{show[Math.floor(show.length / 2)]?.label}</span><span>{show[show.length - 1]?.label}</span></div>
  </div>;
}

export function Donut({ data }: { data: SeriesPoint[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const colors = ["#e2620f", "#0f766e", "#cbb8e8", "#ef7fa6"];
  if (!total) return <Empty text="No accounts yet." />;
  let acc = 0; const R = 62, C = 2 * Math.PI * R;
  return <div className="row" style={{ gap: 22, alignItems: "center" }}>
    <svg viewBox="0 0 160 160" style={{ width: 160, height: 160, flex: "none" }} role="img" aria-label="Users by country">
      {data.map((d, i) => {
        const frac = d.value / total; const off = acc; acc += frac;
        return <circle key={d.label} cx={80} cy={80} r={R} fill="none" stroke={colors[i % 4]} strokeWidth={26}
          strokeDasharray={`${Math.max(0, frac * C - 2)} ${C}`} strokeDashoffset={-off * C + C / 4} />;
      })}
      <text x={80} y={76} textAnchor="middle" fontFamily="Nunito" fontWeight={900} fontSize={24} fill="#241c15">{total}</text>
      <text x={80} y={95} textAnchor="middle" fontSize={11} fill="#7a6a5c">users</text>
    </svg>
    <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
      {data.map((d, i) => <div key={d.label} className="small">
        <span className="dot" style={{ background: colors[i % 4], marginRight: 8 }} />
        <b>{d.label}</b> <span className="muted">· {d.value} ({Math.round((d.value / total) * 100)}%)</span></div>)}
    </div>
  </div>;
}

export function QrAlertsCard({ alerts, title = "QR lost-pet alerts" }: { alerts: QrAlert[]; title?: string }) {
  return <Card title={title} accent="#D64545">
    <Notice tone="amber"><b>Finders never see the owner&apos;s phone number.</b> A scan opens a gateway page that relays a message and a rough area only — no address, no medical detail, and revoking the tag works immediately.</Notice>
    {alerts.length === 0 ? <Empty text="No QR alerts. Every tag is quiet, which is exactly how it should be." /> :
      alerts.map((a) => <div className="alert-row" key={a.id}>
        <span className="avatar" style={{ background: a.species === "dog" ? "var(--orange-soft)" : "var(--lilac-soft)", width: 44, height: 44, fontSize: 22 }}>{a.species === "dog" ? "🐶" : "🐱"}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row"><b>{a.pet}</b><span className="muted small">{a.breed} · {a.owner}</span>
            <Pill tone={a.status === "lost" ? "red" : a.status === "found" ? "green" : "amber"}>{a.status === "lost" ? "Lost — alert live" : a.status === "found" ? "Found" : "Tag scanned"}</Pill></div>
          <p className="muted small" style={{ margin: "3px 0 0" }}>{a.note}</p>
          <p className="muted small" style={{ margin: "2px 0 0" }}>📍 {a.area} · {fmtDate(a.at)} · {a.scans} scan{a.scans === 1 ? "" : "s"}</p>
        </div>
      </div>)}
  </Card>;
}
