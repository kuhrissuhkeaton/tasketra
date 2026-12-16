import { useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { NEXT_BASE } from "../nav";
import { api, type EmailPreferences } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { clearTimezoneFilled, wasTimezoneFilled } from "../../lib/timezoneNote";
import { TEXT_SIZES, THEMES, chooseTheme, setAppearance, useAppearance, useTheme } from "../appearance";
import { kindMessage } from "../people";
import { useToast } from "../Toast";
import { AiCard, DeleteCard, FoundingCard, PhotoCard, ReferralCard } from "./SettingsAccount";
import { WebhookCard } from "./SettingsWebhook";

const TIMEZONES: string[] = (() => {
  try {
    return (Intl as any).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
})();

/** Your settings (mockup R33): profile, how it looks, and signing in. */
export default function Settings() {
  useDocumentTitle("Settings");
  const { hash } = useLocation();
  const isPreview = import.meta.env.VITE_HOME_PREVIEW === "1";
  // Arriving from an old address (the Founder hub) opens at that card.
  useEffect(() => {
    if (!hash) return;
    const t = window.setTimeout(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" }), 50);
    return () => window.clearTimeout(t);
  }, [hash]);
  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb">Settings</p>
          <h1 className="nx-h1">Your settings</h1>
          <p className="nx-lede">{isPreview ? "Edit the sample profile and try appearance and email preferences." : "Your profile, how Tasketra looks to you, which emails you get, how you sign in, and your account."}</p>
        </div>
      </div>
      <div className="nx-settings">
        <ProfileCard />
        {!isPreview && <PhotoCard />}
        <AppearanceCard />
        <NotificationsCard />
        {!isPreview && (
          <>
            <PasswordCard />
            <SignOutCard />
            <FoundingCard />
            <ReferralCard />
            <AiCard />
            <WebhookCard />
            <MoreCard />
            <AdminCard />
            <DeleteCard />
          </>
        )}
      </div>
    </>
  );
}

function ProfileCard() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [name, setName] = useState(user?.display_name ?? "");
  const [title, setTitle] = useState(user?.job_title ?? "");
  const [zone, setZone] = useState(user?.timezone ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(user?.display_name ?? "");
    setTitle(user?.job_title ?? "");
    setZone(user?.timezone ?? "");
  }, [user?.display_name, user?.job_title, user?.timezone]);

  if (!user) return null;
  const dirty = name !== (user.display_name ?? "") || title !== (user.job_title ?? "") || zone !== (user.timezone ?? "");
  const zones = zone && !TIMEZONES.includes(zone) ? [zone, ...TIMEZONES] : TIMEZONES;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.updateProfile({ displayName: name.trim(), jobTitle: title.trim(), timezone: zone });
      if (user?.id) clearTimezoneFilled(user.id);
      await refresh();
      toast.show({ title: "Profile saved" });
    } catch (err) {
      setError(kindMessage(err, "Your profile did not save. Nothing was lost. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="nx-card nx-card-pad" onSubmit={save} noValidate aria-labelledby="nx-set-profile">
      <h2 className="nx-settings-title" id="nx-set-profile">Profile</h2>
      <p className="nx-muted">Signed in as {user.email}.</p>
      <label className="nx-field">
        <span className="nx-field-label">Your name</span>
        <input className="nx-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={user.email} maxLength={100} autoComplete="name" />
      </label>
      <label className="nx-field">
        <span className="nx-field-label">Job title</span>
        <input className="nx-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Program manager" maxLength={100} autoComplete="organization-title" />
      </label>
      <label className="nx-field">
        <span className="nx-field-label">Time zone</span>
        <select className="nx-input" value={zone} onChange={(e) => setZone(e.target.value)} aria-describedby="nx-set-zone-help">
          {zone === "" && <option value="">Choose your time zone</option>}
          {zones.map((tz) => <option key={tz} value={tz}>{tz.replace(/_/g, " ")}</option>)}
        </select>
        <span className="nx-fine" id="nx-set-zone-help">
          Due dates and "today" follow this time zone.
          {wasTimezoneFilled(user.id) ? " We set it from your browser. Change it if that is wrong." : ""}
        </span>
      </label>
      {error && <p className="nx-error" role="alert">{error}</p>}
      <div>
        <button type="submit" className="nx-btn nx-btn-primary" disabled={!dirty || busy}>{busy ? "Saving…" : dirty ? "Save profile" : "Saved"}</button>
      </div>
    </form>
  );
}

const EMAIL_CHOICES: { key: keyof EmailPreferences; label: string; hint: string; foundingOnly?: boolean }[] = [
  { key: "decisionResponses", label: "When someone answers your decision", hint: "Their answer is always saved in Tasketra, whatever you choose here." },
  { key: "inviteAccepted", label: "When someone accepts your invitation", hint: "You can always see who joined on the People page." },
  { key: "founderNews", label: "Check-ins and news from Tasketra", hint: "Occasional updates for founding members, and a short check-in about every two weeks.", foundingOnly: true },
];

/** Settings > Notifications: the emails a person can turn off. Each change saves right away. */
function NotificationsCard() {
  const toast = useToast();
  const [prefs, setPrefs] = useState<EmailPreferences | null>(null);
  const [founding, setFounding] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState<keyof EmailPreferences | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      const res = await api.getEmailPreferences();
      setPrefs(res.prefs);
      setFounding(res.foundingMember);
    } catch {
      setLoadFailed(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function change(key: keyof EmailPreferences, on: boolean) {
    if (!prefs) return;
    const before = prefs;
    setPrefs({ ...prefs, [key]: on });
    setSaving(key);
    setError(null);
    try {
      const res = await api.updateEmailPreferences({ [key]: on });
      setPrefs(res.prefs);
      const label = EMAIL_CHOICES.find((c) => c.key === key)!.label;
      toast.show({ title: on ? "Email turned on" : "Email turned off", detail: label });
    } catch (err) {
      setPrefs(before);
      setError(kindMessage(err, "That change did not save. Check your connection and try again."));
    } finally {
      setSaving(null);
    }
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-set-notify">
      <h2 className="nx-settings-title" id="nx-set-notify">Notifications</h2>
      <p className="nx-muted">Choose which emails you get. Each change saves right away.</p>
      {loadFailed ? (
        <div role="alert">
          <p>We could not load your email choices.</p>
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => void load()}>Try again</button>
        </div>
      ) : !prefs ? (
        <p className="nx-muted" role="status">Loading your email choices…</p>
      ) : (
        <fieldset className="nx-notify-list">
          <legend className="nx-field-label">Email me</legend>
          {EMAIL_CHOICES.filter((c) => !c.foundingOnly || founding).map((c) => (
            <label key={c.key} className="nx-toggle">
              <input
                type="checkbox"
                checked={prefs[c.key]}
                disabled={saving !== null}
                aria-describedby={`nx-notify-${c.key}`}
                onChange={(e) => void change(c.key, e.target.checked)}
              />
              <span className="nx-toggle-text">
                <b>{c.label}</b>
                <span className="nx-muted" id={`nx-notify-${c.key}`}>{prefs[c.key] ? "On. " : "Off. "}{c.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {error && <p className="nx-error" role="alert">{error}</p>}
      <p className="nx-fine">{import.meta.env.VITE_HOME_PREVIEW === "1" ? "Preference changes are saved for the sample account. This preview sends no email." : "Emails about your account, like password resets, sign-in and billing, always come, so you never miss something important."}</p>
    </section>
  );
}

function AppearanceCard() {
  const a = useAppearance();
  const theme = useTheme();
  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-set-look">
      <h2 className="nx-settings-title" id="nx-set-look">Appearance</h2>
      <p className="nx-muted">These apply right away, on this device.</p>
      <div>
        <p className="nx-field-label" id="nx-set-theme">Theme</p>
        <div className="nx-seg" role="radiogroup" aria-labelledby="nx-set-theme" aria-describedby="nx-set-theme-help">
          {THEMES.map((t) => (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={theme === t.value}
              className="nx-seg-btn"
              onClick={() => chooseTheme(t.value)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <p className="nx-fine" id="nx-set-theme-help">Match my device follows your computer or phone setting.{import.meta.env.VITE_HOME_PREVIEW !== "1" && " Your choice also applies to the classic app."}</p>
      </div>
      <div>
        <p className="nx-field-label" id="nx-set-size">Text size</p>
        <div className="nx-seg" role="radiogroup" aria-labelledby="nx-set-size">
          {TEXT_SIZES.map((t) => (
            <button
              key={t.value}
              type="button"
              role="radio"
              aria-checked={a.textSize === t.value}
              className="nx-seg-btn"
              onClick={() => setAppearance({ textSize: t.value })}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <p className="nx-preview-text">This is how your pages will read.</p>
      <label className="nx-toggle">
        <input type="checkbox" checked={a.reduceMotion} onChange={(e) => setAppearance({ reduceMotion: e.target.checked })} />
        <span className="nx-toggle-text"><b>Reduce motion</b><span className="nx-muted">Turns off animations and transitions.</span></span>
      </label>
      <label className="nx-toggle">
        <input type="checkbox" checked={a.highContrast} onChange={(e) => setAppearance({ highContrast: e.target.checked })} />
        <span className="nx-toggle-text"><b>High contrast</b><span className="nx-muted">Stronger borders and clearer text.</span></span>
      </label>
    </section>
  );
}

function PasswordCard() {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!current || !next) { setError("Fill in both passwords first."); return; }
    setError(null);
    setBusy(true);
    try {
      await api.changePassword(current, next);
      setCurrent("");
      setNext("");
      toast.show({ title: "Password changed", detail: "Use the new one next time you sign in." });
    } catch (err) {
      setError(kindMessage(err, "Your password did not change. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="nx-card nx-card-pad" onSubmit={save} noValidate aria-labelledby="nx-set-pw">
      <h2 className="nx-settings-title" id="nx-set-pw">Password</h2>
      <label className="nx-field">
        <span className="nx-field-label">Current password</span>
        <input className="nx-input" type={show ? "text" : "password"} value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
      </label>
      <label className="nx-field">
        <span className="nx-field-label">New password</span>
        <input className="nx-input" type={show ? "text" : "password"} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" aria-describedby="nx-set-pw-help" />
        <span className="nx-fine" id="nx-set-pw-help">Use at least 8 characters. A short phrase is easy to remember and hard to guess.</span>
      </label>
      <label className="nx-toggle">
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
        <span className="nx-toggle-text"><b>Show passwords</b></span>
      </label>
      {error && <p className="nx-error" role="alert">{error}</p>}
      <div><button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>{busy ? "Changing…" : "Change password"}</button></div>
    </form>
  );
}

function SignOutCard() {
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  async function go() {
    setBusy(true);
    try {
      await api.signOutEverywhere();
      setConfirm(false);
      toast.show({ title: "Signed out on your other devices", detail: "You stay signed in here." });
    } catch {
      toast.show({ title: "That did not work", detail: "Your other devices are still signed in. Try again in a moment." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-set-out">
      <h2 className="nx-settings-title" id="nx-set-out">Signed-in devices</h2>
      <p className="nx-muted">Lost a phone or used a shared computer? Sign out everywhere else. You stay signed in here.</p>
      {!confirm ? (
        <div><button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirm(true)}>Sign out on other devices</button></div>
      ) : (
        <div className="nx-confirm" role="group" aria-label="Sign out on other devices?">
          <span>Sign out on every other device?</span>
          <button type="button" className="nx-btn nx-btn-primary" disabled={busy} onClick={go}>Sign them out</button>
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirm(false)}>Cancel</button>
        </div>
      )}
    </section>
  );
}

/** v255: only the admin sees this card. The server still checks every admin
 *  page on its own, so hiding it is tidiness, not the lock. */
export function AdminCard() {
  const { user } = useAuth();
  if (!user?.isAdmin) return null;
  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-set-admin">
      <h2 className="nx-settings-title" id="nx-set-admin">Admin</h2>
      <p className="nx-muted">Only you can see this. It's where you run Tasketra itself.</p>
      <ul className="nx-settings-links">
        <li><span>Founder console</span><Link className="nx-btn nx-btn-outline" to={`${NEXT_BASE}/admin/founder-hub`}>Open founder console</Link></li>
        <li><span>Accounts and founding members</span><Link className="nx-btn nx-btn-outline" to={`${NEXT_BASE}/admin/founding-members`}>Open accounts</Link></li>
        <li><span>Feedback inbox</span><Link className="nx-btn nx-btn-outline" to={`${NEXT_BASE}/admin/feedback`}>Open feedback</Link></li>
        <li><span>Waitlist</span><Link className="nx-btn nx-btn-outline" to={`${NEXT_BASE}/admin/waitlist`}>Open waitlist</Link></li>
        <li><span>Email founding members</span><Link className="nx-btn nx-btn-outline" to={`${NEXT_BASE}/admin/email-founding-members`}>Open email</Link></li>
      </ul>
    </section>
  );
}

function MoreCard() {
  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-set-more">
      <h2 className="nx-settings-title" id="nx-set-more">Plan and billing</h2>
      <p className="nx-muted">Your plan, and where to change your card, see receipts or cancel.</p>
      <ul className="nx-settings-links">
        <li><span>Plan and billing</span><Link className="nx-btn nx-btn-outline" to={`${NEXT_BASE}/billing`}>Open billing</Link></li>
      </ul>
    </section>
  );
}
