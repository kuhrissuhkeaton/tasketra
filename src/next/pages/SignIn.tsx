import { useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { track } from "../../lib/analytics";
import { rememberTrialIntent } from "../../lib/trialIntent";
import { markTimezoneFilled } from "../../lib/timezoneNote";
import { useDocumentTitle } from "../../lib/documentTitle";
import { AuthFrame, PasswordInput } from "../AuthFrame";
import { NEXT_BASE } from "../nav";
import { PRO_ANNUAL_USD, PRO_MONTHLY_USD } from "../../lib/pricing";

type Mode = "login" | "register";

/**
 * Sign in or create account (mockup U0), at /login and /next/login. Uses the
 * same sign-in and sign-up endpoints as before and carries everything the
 * older page did: a friend's referral code (?ref=), where the signup began
 * (?src=, ?plan=) for the signup events, the "did you mean" email fix, and
 * the signed-out note. A new account goes on to Billing to start the trial.
 */
export default function SignIn() {
  const { user, loading, refresh, sessionExpired } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const refCode = params.get("ref") || undefined;
  const source = params.get("src") || undefined;
  const plan = params.get("plan") === "pro" || params.get("plan") === "founding" ? params.get("plan")! : "none";
  const expired = sessionExpired || params.get("expired") === "1";
  const [mode, setMode] = useState<Mode>(params.get("mode") === "register" ? "register" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const signupStarted = useRef(false);
  useDocumentTitle(mode === "register" ? "Create your account" : "Sign in");

  if (!loading && user) return <Navigate to={NEXT_BASE} replace />;

  const props = (): Record<string, string> => (source ? { plan, source } : { plan });

  function switchMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    setError(null);
    setSuggestion(null);
  }

  function onFormFocus() {
    if (mode !== "register" || signupStarted.current) return;
    signupStarted.current = true;
    track("signup_started", props());
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuggestion(null);
    setBusy(true);
    try {
      if (mode === "login") {
        const res = await api.login(email, password);
        if (res.timezoneFilled && res.user?.id) markTimezoneFilled(res.user.id);
      } else {
        await api.register(email, password, refCode);
        track("signup_completed", props());
        rememberTrialIntent(email);
      }
      await refresh();
      navigate(mode === "register" ? `${NEXT_BASE}/billing` : NEXT_BASE, { replace: true });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Something went wrong. Please try again.");
      if (err instanceof ApiError && err.suggestion) setSuggestion(err.suggestion);
      document.getElementById("nx-email")?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame>
      {mode === "register" ? (
        <>
          <h1 className="nx-auth-title">Start your 14-day free trial</h1>
          <p className="nx-auth-tag">14 days free, then ${PRO_MONTHLY_USD} a month or ${PRO_ANNUAL_USD} a year. A card is needed to start, and nothing is charged until day 15. Cancel anytime.</p>
        </>
      ) : (
        <>
          <h1 className="nx-sr-only">Sign in to Tasketra</h1>
          <p className="nx-auth-tag">Project management built for project managers.</p>
        </>
      )}

      {mode === "register" && refCode && (
        <p className="nx-ok nx-auth-note">A friend invited you. You'll both get a free month once you subscribe.</p>
      )}
      {expired && mode === "login" && (
        <p className="nx-auth-note nx-auth-info" role="status">You were signed out to keep your account safe. Sign in to pick up where you left off.</p>
      )}

      <div className="nx-tabs" role="tablist" aria-label="Sign in or create account">
        <button type="button" role="tab" id="nx-tab-login" aria-selected={mode === "login"} aria-controls="nx-auth-form" className="nx-tab" onClick={() => switchMode("login")}>Sign in</button>
        <button type="button" role="tab" id="nx-tab-register" aria-selected={mode === "register"} aria-controls="nx-auth-form" className="nx-tab" onClick={() => switchMode("register")}>Create account</button>
      </div>

      <form id="nx-auth-form" role="tabpanel" aria-labelledby={mode === "login" ? "nx-tab-login" : "nx-tab-register"} onSubmit={onSubmit} onFocus={onFormFocus}>
        {error && <p className="nx-error" role="alert">{error}</p>}
        {suggestion && (
          <button type="button" className="nx-btn nx-btn-outline nx-auth-fix" onClick={() => { setEmail(suggestion); setError(null); setSuggestion(null); }}>
            Use {suggestion}
          </button>
        )}
        <div className="nx-field">
          <label className="nx-field-label" htmlFor="nx-email">Email</label>
          <input id="nx-email" className="nx-input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <PasswordInput
          id="nx-password"
          label="Password"
          value={password}
          onChange={setPassword}
          autoComplete={mode === "register" ? "new-password" : "current-password"}
          minLength={mode === "register" ? 8 : undefined}
          hint={mode === "register" ? "At least 8 characters. One email, one account." : undefined}
        />
        <button type="submit" className="nx-btn nx-btn-primary nx-auth-submit" disabled={busy}>
          {busy ? "Please wait..." : mode === "login" ? "Sign in" : "Create account and start trial"}
        </button>
      </form>

      {mode === "login" ? (
        <p className="nx-auth-foot"><Link className="nx-link-muted" to="/forgot-password">Forgot password?</Link></p>
      ) : (
        <>
          <p className="nx-auth-founder">
            Built by project managers, for project managers. Questions? Reply to any email from us and the Tasketra team will get back to you.
          </p>
          <p className="nx-fine">
            By creating an account you agree to the <Link to="/legal/terms">Terms of Service</Link> and <Link to="/legal/privacy">Privacy Policy</Link>.
          </p>
        </>
      )}
    </AuthFrame>
  );
}
