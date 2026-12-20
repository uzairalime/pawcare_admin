"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { invalidateAll } from "@/lib/cache";
import { PRESETS, RangeProvider, addDays, useRange } from "@/lib/range";
import { isDemoMode } from "@/lib/repository";
import type { RangePreset, Session } from "@/lib/types";
import { ToastHost } from "@/components/ui";

export const NAV: { group: string; items: [string, string, string][] }[] = [
  { group: "Operate", items: [["/", "Overview", "▦"], ["/users", "Users", "☺"], ["/analytics", "Analytics", "∿"], ["/support", "Support", "☷"], ["/messaging", "Messaging", "✉"]] },
  { group: "Configure", items: [["/app-settings", "App Settings", "◉"], ["/legal", "Legal Documents", "§"], ["/countries", "Countries", "◎"], ["/payments", "Payments", "¤"], ["/subscriptions", "Subscriptions", "$"], ["/content", "Help Articles", "▤"], ["/reference", "Reference Data", "📖"]] },
  { group: "Trust & platform", items: [["/privacy", "Privacy", "⛨"], ["/trust", "Trust & Safety", "⚠"], ["/operations", "Operations", "⚙"], ["/settings", "Settings & Roles", "☰"]] },
];
export function getSession(): Session | null {
  if (typeof window === "undefined") return null;
  try { return JSON.parse(sessionStorage.getItem("pawcare-admin-session") ?? "null"); } catch { return null; }
}
export function setSession(s: Session | null) {
  if (s) sessionStorage.setItem("pawcare-admin-session", JSON.stringify(s));
  else sessionStorage.removeItem("pawcare-admin-session");
}

function RangeBar() {
  const { preset, range, label, setPreset, setCustom } = useRange();
  const [showCustom, setShowCustom] = useState(false);
  const [from, setFrom] = useState(range.start); const [to, setTo] = useState(addDays(range.end, -1));
  const [err, setErr] = useState("");
  const apply = () => {
    if (!from || !to) { setErr("Pick both a start and an end date, then Apply."); return; }
    if (to < from) { setErr("That range runs backwards — the end date is before the start. Swap them and Apply again."); return; }
    setErr(""); setCustom({ start: from, end: addDays(to, 1) }); // half-open [start, end)
  };
  return <div style={{ flex: 1, minWidth: 260 }}>
    <div className="range" aria-label="Global date range">
      {PRESETS.map((p) => <button key={p.key} className={preset === p.key || (p.key === "custom" && showCustom) ? "on" : ""}
        onClick={() => { if (p.key === "custom") { setShowCustom(true); } else { setShowCustom(false); setErr(""); setPreset(p.key as RangePreset); } }}>{p.label}</button>)}
      <span className="label">{label}</span>
    </div>
    {showCustom && <div className="row" style={{ marginTop: 8 }}>
      <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Custom start" style={{ width: "auto" }} />
      <span className="muted">→</span>
      <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="Custom end (inclusive)" style={{ width: "auto" }} />
      <button className="btn small primary" onClick={apply}>Apply</button>
      {err && <span className="range-err" role="alert">{err}</span>}
    </div>}
    <div className="range-note" style={{ marginTop: 5 }}>Applies to every stat, chart, funnel and time-based list. Current-state lists (open tickets, blocks, versions) always show now.</div>
  </div>;
}

function Chrome({ children }: { children: ReactNode }) {
  const path = usePathname(); const router = useRouter();
  const [open, setOpen] = useState(false); const [session, setS] = useState<Session | null>(null);
  useEffect(() => {
    const s = getSession(); setS(s);
    if (!s && path !== "/login") router.replace("/login");
  }, [path, router]);
  if (path === "/login") return <>{children}</>;
  if (!session) return <div className="empty" style={{ margin: 40 }}>Checking your session…</div>;
  return <div className="shell">
    <aside className={`side${open ? " open" : ""}`}>
      <div className="brand"><span className="paw">🐾</span><span>PawCare<small>Admin Panel</small></span></div>
      {NAV.map((g) => <div key={g.group}><div className="nav-group">{g.group}</div>
        {g.items.map(([href, label, ico]) => <Link key={href} href={href} onClick={() => setOpen(false)}
          className={`nav-item${path === href || (href !== "/" && path.startsWith(href)) ? " on" : ""}`}>
          <span className="ico">{ico}</span>{label}</Link>)}</div>)}
      <div className="side-foot">
        {isDemoMode() && <span className="demo-chip">● Demo data</span>}
        <div style={{ marginTop: 10 }}><b style={{ color: "var(--ink)" }}>{session.name}</b><br />
          <span style={{color:"var(--green)"}}>●</span> {session.role === "owner" ? "Owner" : session.role.replace("_","-")} · 2FA {session.totpVerified ? "on" : "required"}</div>
        <button className="btn small" style={{ marginTop: 10 }} onClick={() => { setSession(null); router.replace("/login"); }}>Sign out</button>
      </div>
    </aside>
    <div className="main-col">
      <div className="topbar">
        <button className="btn small menu-btn" onClick={() => setOpen(!open)} aria-label="Menu">☰ Menu</button>
        <RangeBar />
        <button className="btn small" title="Data loads once and stays cached; this is the explicit refresh"
          onClick={() => invalidateAll()}>⟳ Refresh data</button>
      </div>
      {children}<ToastHost />
    </div>
  </div>;
}
export function Shell({ children }: { children: ReactNode }) {
  return <RangeProvider><Chrome>{children}</Chrome></RangeProvider>;
}
