import { useRef, useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { Wordmark } from "../components/Wordmark";
import { track } from "../lib/analytics";
import { rememberTrialIntent } from "../lib/trialIntent";
import { markTimezoneFilled } from "../lib/timezoneNote";
import { useDocumentTitle } from "../lib/documentTitle";

/** Which link brought someone to sign up: the tasketra.com pricing buttons
 *  used to link here with ?plan=pro or ?plan=founding. Kept for analytics
 *  attribution only (it rides along on the signup events) -- since v218
 *  there is ONE offer, so every plan value gets the same page copy and the
 *  same next step: Billing, to start the trial. */
export type SignupPlan = "none" | "pro" | "founding";

/** The one offer (v218, aligned with tasketra.com/pricing): 14 days free
 *  with the full product, a card required to start, charged on day 15. */
const REGISTER_COPY = {
  headline: "Start your 14-day free trial",
  subhead: "14 days free, then $29 a month or $290 a year. A card is needed to start the trial, and you won't be charged until day 15. Cancel anytime.",
  button: "Create account and start trial",
};

function EyeIcon({ crossed }: { crossed: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      {crossed && <line x1="3" y1="3" x2="21" y2="21" />}
    </svg>
  );
}

export default function Login() {
  const [params] = useSearchParams();
  const refCode = params.get("ref") || undefined;
  // v175: a marketing source marker (e.g. ?src=decision-link from a shared
  // decision page's footer). Not a referral code -- it only rides along as
  // a prop on the signup events so the funnel can tell where a signup began.
  const source = params.get("src") || undefined;
  const plan: SignupPlan = params.get("plan") === "pro" || params.get("plan") === "founding" ? (params.get("plan") as SignupPlan) : "none";
  const [mode, setMode] = useState<"login" | "register">(params.get("mode") === "register" ? "register" : "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  useDocumentTitle(mode === "register" ? "Create your account" : "Sign in");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const signupStarted = useRef(false);
  const { refresh } = useAuth();
  const navigate = useNavigate();

  // Switching between Sign in and Create account starts clean: an error from
  // the other mode no longer follows you across.
  function switchMode(next: "login" | "register") {
    if (next === mode) return;
    setMode(next);
    setError(null);
    setSuggestion(null);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuggestion(null);
    setBusy(true);
    try {
      if (mode === "login") {
        const res = await api.login(email, password);
        // R4: remember a silent timezone fill so Account can show its
        // one provenance line until the member saves a value.
        if (res.timezoneFilled && res.user?.id) markTimezoneFilled(res.user.id);
      } else {
        await api.register(email, password, refCode);
        track("signup_completed", source ? { plan, source } : { plan });
        // Remember the trial intent in this browser: if the person confirms
        // their email in another tab, the intent is what carries them on to
        // Billing once they're verified (see lib/trialIntent).
        rememberTrialIntent(email);
      }
      await refresh();
      // Sign-in goes to the app. A new account continues to Billing to start
      // its trial (a card is required); if the email isn't confirmed yet,
      // the verify-email gate waits at that URL and the trial intent above
      // carries the trip across the confirmation tab.
      navigate(mode === "register" ? "/app/billing" : "/app");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
      // The Sign in button is disabled while busy, which drops focus to the
      // page. Put it back on the field the person most likely needs to fix.
      document.getElementById(mode === "login" ? "f-login-75" : "f-login-73")?.focus();
      if (err instanceof ApiError && err.suggestion) setSuggestion(err.suggestion);
    } finally {
      setBusy(false);
    }
  }

  function onFormFocus() {
    if (mode !== "register" || signupStarted.current) return;
    signupStarted.current = true;
    track("signup_started", source ? { plan, source } : { plan });
  }

  const copy = REGISTER_COPY;

  return (
    <main className="auth-screen">
      <div className="auth-card">
        <Wordmark mark markTone="ink" />
        {mode === "register" ? (
          <div className="auth-offer">
            <h1 className="auth-headline">{copy.headline}</h1>
            <p className="auth-subhead">{copy.subhead}</p>
          </div>
        ) : (
          <>
            <h1 className="sr-only">Sign in to Tasketra</h1>
            <p className="auth-tagline">Project management built for project managers.</p>
          </>
        )}

        {mode === "register" && refCode && (
          <p className="form-success" style={{ marginBottom: 4 }}>
            Referred by a friend -- you'll both get a free month once you subscribe.
          </p>
        )}

        {params.get("expired") === "1" && mode === "login" && (
          <p className="auth-expired" role="status">
            <strong>Time for a quick re-baseline.</strong> Your session expired, so you've been signed out. Sign in to pick up where you left off.
          </p>
        )}

        <div className="auth-tabs">
          <button className={mode === "login" ? "tab active" : "tab"} onClick={() => switchMode("login")} type="button" aria-pressed={mode === "login"}>
            Sign in
          </button>
          <button className={mode === "register" ? "tab active" : "tab"} onClick={() => switchMode("register")} type="button" aria-pressed={mode === "register"}>
            Create account
          </button>
        </div>

        <form onSubmit={onSubmit} onFocus={onFormFocus}>
          <label htmlFor="f-login-73">Email</label>
          <input id="f-login-73" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <label htmlFor="f-login-75">Password</label>
          <div className="password-field">
            <input id="f-login-75" type={showPassword ? "text" : "password"} required minLength={mode === "register" ? 8 : undefined} maxLength={72} autoComplete={mode === "register" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
            <button
              type="button"
              className="password-toggle"
              aria-label="Show password"
              aria-pressed={showPassword}
              aria-controls="f-login-75"
              onClick={() => setShowPassword((s) => !s)}
            >
              <EyeIcon crossed={showPassword} />
            </button>
          </div>
          {mode === "register" && <p className="muted" style={{ fontSize: 12, margin: "4px 0 0" }}>At least 8 characters. One email, one account.</p>}
          {error && <div className="form-error" role="alert">{error}</div>}
          {suggestion && (
            <button type="button" className="btn btn-ghost" onClick={() => { setEmail(suggestion); setError(null); setSuggestion(null); }}>
              Use {suggestion}
            </button>
          )}
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? "Please wait..." : mode === "login" ? "Sign in" : copy.button}
          </button>
        </form>

        {mode === "login" && (
          <p className="muted" style={{ textAlign: "center", marginTop: 12 }}>
            <Link to="/forgot-password">Forgot password?</Link>
          </p>
        )}

        {mode === "register" && (
          <>
            <p className="auth-founder-note">
              Built by a PM with 15+ years in the field. Reply to any email from us and I read it.
              <span className="auth-founder-sign">— Karissa</span>
            </p>
            <p className="auth-consent">
              By creating an account, you agree to Tasketra's{" "}
              <Link to="/legal/terms">Terms of Service</Link> and{" "}
              <Link to="/legal/privacy">Privacy Policy</Link>.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
