import { useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { track } from "../../lib/analytics";
import { rememberTrialIntent } from "../../lib/trialIntent";
import { markTimezoneFilled } from "../../lib/timezoneNote";
import { useDocumentTitle } from "../../lib/documentTitle";
import { Logo } from "../Logo";
import { useRootAttrs } from "../appearance";
import { NEXT_BASE } from "../nav";
import { PRO_ANNUAL_USD, PRO_MONTHLY_USD } from "../../lib/pricing";

type Mode = "login" | "register";

/**
 * Sign in or create account (mockup U0). Uses the same sign-in and sign-up
 * endpoints as today. A new account goes on to Billing to start the trial
 * with a card, exactly as now; that page is rebuilt in a later step.
 */
export default function SignIn() {
  const { user, loading, refresh, sessionExpired } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const rootAttrs = useRootAttrs();
  const [mode, setMode] = useState<Mode>(params.get("mode") === "register" ? "register" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useDocumentTitle(mode === "register" ? "Create your account" : "Sign in");

  if (!loading && user) return <Navigate to={NEXT_BASE} replace />;

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "login") {
        const res = await api.login(email, password);
        if (res.timezoneFilled && res.user?.id) markTimezoneFilled(res.user.id);
      } else {
        await api.register(email, password);
        track("signup_completed", { plan: "trial", source: "next" });
        rememberTrialIntent(email);
      }
      await refresh();
      navigate(mode === "register" ? "/app/billing" : NEXT_BASE, { replace: true });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.");
      document.getElementById("nx-email")?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="nx" {...rootAttrs}>
      <main className="nx-auth">
        <div className="nx-card nx-auth-card">
          <Logo large />
          <p className="nx-auth-tag">Project management built for project managers.</p>

          <div className="nx-tabs" role="tablist" aria-label="Sign in or create account">
            <button type="button" role="tab" id="nx-tab-login" aria-selected={mode === "login"} aria-controls="nx-auth-form" className="nx-tab" onClick={() => switchMode("login")}>Sign in</button>
            <button type="button" role="tab" id="nx-tab-register" aria-selected={mode === "register"} aria-controls="nx-auth-form" className="nx-tab" onClick={() => switchMode("register")}>Create account</button>
          </div>

          <form id="nx-auth-form" role="tabpanel" aria-labelledby={mode === "login" ? "nx-tab-login" : "nx-tab-register"} onSubmit={onSubmit} noValidate={false}>
            {sessionExpired && mode === "login" && (
              <p className="nx-error" role="status">You were signed out. Please sign in again.</p>
            )}
            {error && <p className="nx-error" role="alert">{error}</p>}
            <label className="nx-field">
              <span className="nx-field-label">Email</span>
              <input id="nx-email" className="nx-input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="nx-field">
              <span className="nx-field-label">Password</span>
              <input
                className="nx-input"
                type="password"
                required
                minLength={mode === "register" ? 8 : undefined}
                maxLength={72}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby={mode === "register" ? "nx-pw-hint" : undefined}
              />
              {mode === "register" && <span id="nx-pw-hint" className="nx-fine" style={{ display: "block", marginTop: 6 }}>At least 8 characters.</span>}
            </label>
            <button type="submit" className="nx-btn nx-btn-primary" style={{ width: "100%" }} disabled={busy}>
              {busy ? "Please wait..." : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>

          {mode === "login" ? (
            <p style={{ marginTop: 14 }}><Link className="nx-link-muted" to="/forgot-password">Forgot password?</Link></p>
          ) : (
            <p className="nx-fine">
              14 days free, then ${PRO_MONTHLY_USD} a month or ${PRO_ANNUAL_USD} a year. A card is needed to start, and nothing is charged until day 15.
              By creating an account you agree to the <Link to="/legal/terms">Terms of Service</Link> and <Link to="/legal/privacy">Privacy Policy</Link>.
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
