"use client";
// Real admin sign-in, in the order the database insists on: an email code
// (PawCare accounts have no password unless someone set one, though that
// route stays available), then an authenticator code, because every admin
// check in Postgres demands aal2. First time through, this screen enrols
// the authenticator itself — Supabase has no "ask the owner to enrol you"
// feature, which is what this page used to claim.
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { setSession } from "@/components/shell";
import { isDemoMode, repo } from "@/lib/repository";

type Step = "email" | "emailCode" | "totp" | "enrol";

export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [usePassword, setUsePassword] = useState(false);
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [enrolment, setEnrolment] = useState<{ factorId: string; qrCode: string; secret: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const demo = isDemoMode();

  function go(next: Step) {
    setDigits(["", "", "", "", "", ""]); setErr(""); setStep(next);
    setTimeout(() => boxes.current[0]?.focus(), 50);
  }
  async function afterFirstFactor(state: { needsTotp: boolean; needsEnrolment: boolean }) {
    if (state.needsTotp) { go("totp"); return; }
    setEnrolment(await repo().enrolTotp());
    go("enrol");
  }
  async function submitEmail(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      if (usePassword) await afterFirstFactor(await repo().signIn(email.trim(), password));
      else { await repo().requestEmailCode(email.trim()); go("emailCode"); }
    } catch (ex) { setErr(ex instanceof Error ? ex.message : String(ex)); }
    finally { setBusy(false); }
  }
  async function submitCode(code: string) {
    if (code.length !== 6 || busy) return;
    setBusy(true); setErr("");
    try {
      if (step === "emailCode") await afterFirstFactor(await repo().verifyEmailCode(email.trim(), code));
      else {
        const session = step === "enrol" && enrolment
          ? await repo().confirmTotpEnrolment(enrolment.factorId, code)
          : await repo().verifyTotp(code);
        setSession(session); router.replace("/");
      }
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
      setDigits(["", "", "", "", "", ""]); boxes.current[0]?.focus();
    } finally { setBusy(false); }
  }
  function setDigit(i: number, raw: string) {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) { const next = [...digits]; next[i] = ""; setDigits(next); return; }
    const next = [...digits]; let at = i;
    for (const ch of cleaned) { if (at > 5) break; next[at] = ch; at++; }
    setDigits(next); boxes.current[Math.min(at, 5)]?.focus();
    if (next.every(Boolean)) void submitCode(next.join(""));
  }
  const codeBoxes = (
    <div className="otp">
      {digits.map((d, i) => (
        <input key={i} ref={(el) => { boxes.current[i] = el; }}
          value={d} inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"}
          aria-label={`Digit ${i + 1} of 6`}
          onChange={(e) => setDigit(i, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Backspace" && !digits[i] && i > 0) boxes.current[i - 1]?.focus();
            if (e.key === "ArrowLeft" && i > 0) boxes.current[i - 1]?.focus();
            if (e.key === "ArrowRight" && i < 5) boxes.current[i + 1]?.focus();
          }} />
      ))}
    </div>
  );

  return (
    <div className="login-wrap"><div className="login">
      <div className="brand" style={{ padding: "0 0 6px" }}>
        <span className="paw">🐾</span><span>PawCare<small>Admin</small></span>
      </div>

      {step === "email" && (<>
        <h1 style={{ fontSize: 22, marginTop: 10 }}>Sign in</h1>
        <p className="muted" style={{ margin: "6px 0 18px" }}>
          Admins only. We&rsquo;ll email you a six-digit code, and then your authenticator
          finishes the job — the database requires a TOTP-verified session (aal2) for
          every admin read, so an email code on its own buys nothing here. First time?
          You&rsquo;ll enrol the authenticator on the next screen.
        </p>
        <form onSubmit={submitEmail}>
          <div className="field"><label htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="username" required autoFocus
              value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@pawcare.app" /></div>
          {usePassword && <div className="field"><label htmlFor="password">Password</label>
            <input id="password" type="password" autoComplete="current-password" required
              value={password} onChange={(e) => setPassword(e.target.value)} /></div>}
          {err && <p className="err" role="alert">{err}</p>}
          <button className="btn primary" style={{ width: "100%", padding: 12 }} disabled={busy}>
            {busy ? "Checking…" : usePassword ? "Continue to authenticator" : "Email me a code"}
          </button>
        </form>
        <button className="btn" style={{ width: "100%", marginTop: 8 }}
          onClick={() => { setUsePassword(!usePassword); setErr(""); }}>
          {usePassword ? "Use an email code instead" : "I have a password"}
        </button>
      </>)}

      {step === "emailCode" && (<>
        <h1 style={{ fontSize: 22, marginTop: 10 }}>Check your email</h1>
        <p className="muted" style={{ margin: "6px 0 18px" }}>
          A six-digit code is on its way to <b>{email}</b>. It only works for accounts
          that already exist, and it doesn&rsquo;t open admin data by itself.
        </p>
        {codeBoxes}
        {err && <p className="err" role="alert" style={{ marginTop: 12 }}>{err}</p>}
        <button className="btn" style={{ width: "100%", marginTop: 16 }} onClick={() => go("email")}>Back</button>
      </>)}

      {step === "enrol" && enrolment && (<>
        <h1 style={{ fontSize: 22, marginTop: 10 }}>Set up your authenticator</h1>
        <p className="muted" style={{ margin: "6px 0 14px" }}>
          Scan this with 1Password, Apple Passwords, Google Authenticator — whatever
          you already use — then type the six digits it shows. This happens once, and
          it&rsquo;s the step that makes your account an admin account in the database&rsquo;s eyes.
        </p>
        {/* Supabase returns the QR as an SVG data URI. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={enrolment.qrCode} alt="Authenticator QR code"
          style={{ width: 190, height: 190, display: "block", margin: "0 auto 12px", background: "#fff", borderRadius: 12 }} />
        <p className="muted small" style={{ textAlign: "center", margin: "0 0 14px" }}>
          Can&rsquo;t scan? Enter this key by hand: <code>{enrolment.secret}</code>
        </p>
        {codeBoxes}
        {err && <p className="err" role="alert" style={{ marginTop: 12 }}>{err}</p>}
      </>)}

      {step === "totp" && (<>
        <h1 style={{ fontSize: 22, marginTop: 10 }}>Authenticator code</h1>
        <p className="muted" style={{ margin: "6px 0 18px" }}>
          Enter the 6-digit code for <b>{email}</b>. This is the step that actually unlocks
          admin data — until it passes, the database treats you like any signed-in owner.
        </p>
        {codeBoxes}
        {err && <p className="err" role="alert" style={{ marginTop: 12 }}>{err}</p>}
        <button className="btn" style={{ width: "100%", marginTop: 16 }} onClick={() => go("email")}>Back</button>
      </>)}

      {demo && (
        <div style={{ marginTop: 22, paddingTop: 18, borderTop: "1px solid var(--line)" }}>
          <span className="demo-chip">● Demo mode</span>
          <p className="muted small" style={{ margin: "10px 0" }}>
            No live Supabase project is configured, so this panel runs on deterministic demo
            data. The bypass below exists only in demo mode — a live build has no way around
            the allowlist and TOTP.
          </p>
          <button className="btn" style={{ width: "100%", padding: 12, borderColor: "var(--amber)", color: "#8A5A00" }}
            onClick={() => { const session = repo().demoSession();
              if (!session) { setErr("Demo data isn't available in this build."); return; }
              setSession(session); router.replace("/"); }}>
            Continue with demo data
          </button>
        </div>
      )}
    </div></div>
  );
}
