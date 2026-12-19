"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { setSession } from "@/components/shell";
import { isDemoMode, repo } from "@/lib/repository";

export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<"password" | "totp">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const demo = isDemoMode();

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const { needsTotp } = await repo().signIn(email.trim(), password);
      // The schema requires aal2 for every admin read, so in practice there
      // is always a TOTP step; if a backend ever says otherwise, we still
      // don’t mint a session here — verifyTotp is the only door in.
      if (needsTotp) { setStep("totp"); setTimeout(() => boxes.current[0]?.focus(), 50); }
      else setErr("This account has no authenticator enrolled. Admin access needs TOTP (aal2) — ask the owner to enrol you first.");
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally { setBusy(false); }
  }

  async function submitCode(code: string) {
    if (code.length !== 6 || busy) return;
    setBusy(true); setErr("");
    try {
      const session = await repo().verifyTotp(code);
      setSession(session);
      router.replace("/");
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
      setDigits(["", "", "", "", "", ""]);
      boxes.current[0]?.focus();
    } finally { setBusy(false); }
  }

  function setDigit(i: number, raw: string) {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      const next = [...digits]; next[i] = ""; setDigits(next); return;
    }
    // Handles typing and pasting a full code into any box.
    const next = [...digits];
    let at = i;
    for (const ch of cleaned) { if (at > 5) break; next[at] = ch; at++; }
    setDigits(next);
    boxes.current[Math.min(at, 5)]?.focus();
    if (next.every(Boolean)) void submitCode(next.join(""));
  }

  function continueWithDemo() {
    const session = repo().demoSession();
    if (!session) { setErr("Demo data isn’t available in this build."); return; }
    setSession(session);
    router.replace("/");
  }

  return (
    <div className="login-wrap">
      <div className="login">
        <div className="brand" style={{ padding: "0 0 6px" }}>
          <span className="paw">🐾</span>
          <span>PawCare<small>Admin</small></span>
        </div>

        {step === "password" ? (
          <>
            <h1 style={{ fontSize: 22, marginTop: 10 }}>Sign in</h1>
            <p className="muted" style={{ margin: "6px 0 18px" }}>
              Admins only. You need to be on the allowlist and have an authenticator enrolled —
              the database requires a TOTP-verified session (aal2) for every admin read, so a
              stolen password on its own buys nothing here.
            </p>
            <form onSubmit={submitPassword}>
              <div className="field">
                <label htmlFor="email">Email</label>
                <input id="email" type="email" autoComplete="username" required autoFocus
                  value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@pawcare.app" />
              </div>
              <div className="field">
                <label htmlFor="password">Password</label>
                <input id="password" type="password" autoComplete="current-password" required
                  value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              {err && <p className="err" role="alert">{err}</p>}
              <button className="btn primary" style={{ width: "100%", padding: 12 }} disabled={busy}>
                {busy ? "Checking…" : "Continue to authenticator"}
              </button>
            </form>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 22, marginTop: 10 }}>Authenticator code</h1>
            <p className="muted" style={{ margin: "6px 0 18px" }}>
              Enter the 6-digit code for <b>{email}</b>. This is the step that actually unlocks
              admin data — until it passes, the database treats you like any signed-in owner.
            </p>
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
            {err && <p className="err" role="alert" style={{ marginTop: 12 }}>{err}</p>}
            <button className="btn primary" style={{ width: "100%", padding: 12, marginTop: 16 }}
              disabled={busy || !digits.every(Boolean)} onClick={() => void submitCode(digits.join(""))}>
              {busy ? "Verifying…" : "Verify and open admin"}
            </button>
            <button className="btn" style={{ width: "100%", marginTop: 8 }}
              onClick={() => { setStep("password"); setDigits(["", "", "", "", "", ""]); setErr(""); }}>
              Back
            </button>
          </>
        )}

        {demo && (
          <div style={{ marginTop: 22, paddingTop: 18, borderTop: "1px solid var(--line)" }}>
            <span className="demo-chip">● Demo mode</span>
            <p className="muted small" style={{ margin: "10px 0" }}>
              No live Supabase project is configured, so this panel runs on deterministic demo
              data. The bypass below exists only in demo mode — a live build has no way around
              the allowlist and TOTP.
            </p>
            <button className="btn" style={{ width: "100%", padding: 12, borderColor: "var(--amber)", color: "#8A5A00" }}
              onClick={continueWithDemo}>
              Continue with demo data
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
