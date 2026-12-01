import { useEffect, useRef, useState } from "react";
import { AppSidebar } from "../components/AppSidebar";
import { ContentSheet } from "../components/ContentSheet";
import { useAuth } from "../lib/auth-context";
import { api, type ReferralInfo } from "../lib/api";
import { avatarColor, initials } from "../lib/avatar";
import { PageHeader, SoftCard } from "../components/ui";
import { DeleteAccountCard } from "../components/DeleteAccountCard";
import { ConnectAiCard } from "../components/ConnectAiCard";
import { TeamCard } from "../components/TeamCard";
import { readStoredTheme, setTheme, type Theme } from "../lib/theme";
import { readDensity, writeDensity, type Density } from "../lib/density";
import { useDelight } from "../lib/delight";
import { clearTimezoneFilled, wasTimezoneFilled } from "../lib/timezoneNote";
import { useDocumentTitle } from "../lib/documentTitle";

const TIMEZONES: string[] = (() => {
  try {
    return (Intl as any).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
})();

export default function Account() {
  useDocumentTitle("Account");
  const { user, refresh } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [displayName, setDisplayName] = useState(user?.display_name || "");
  const [jobTitle, setJobTitle] = useState(user?.job_title || "");
  const [timezone, setTimezone] = useState(user?.timezone || "");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState("");

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const [avatarVersion, setAvatarVersion] = useState(0); // bumped to force <img> reload after change

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [passwordError, setPasswordError] = useState("");

  const [signOutBusy, setSignOutBusy] = useState(false);
  const [signOutDone, setSignOutDone] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  const [referrals, setReferrals] = useState<ReferralInfo | null>(null);
  const [copied, setCopied] = useState(false);

  const [theme, setThemeState] = useState<Theme>(() => readStoredTheme());
  const [density, setDensityState] = useState<Density>(() => readDensity());
  function chooseDensity(d: Density) {
    writeDensity(d);
    setDensityState(d);
  }
  function chooseTheme(t: Theme) {
    setTheme(t);
    setThemeState(t);
  }

  // v163: the one switch for every easter egg in the app (see lib/delight).
  const { enabled: delight, setEnabled: setDelight } = useDelight();

  useEffect(() => {
    setDisplayName(user?.display_name || "");
    setJobTitle(user?.job_title || "");
    setTimezone(user?.timezone || "");
  }, [user?.display_name, user?.job_title, user?.timezone]);

  useEffect(() => {
    api.getReferrals().then(setReferrals).catch(() => {});
  }, []);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileError("");
    setProfileSaved(false);
    setProfileBusy(true);
    try {
      await api.updateProfile({ displayName, jobTitle, timezone });
      // Saving any value makes the timezone the member's own choice:
      // the "we set this from your browser" line is done (plan §3.3 T2).
      if (user?.id) clearTimezoneFilled(user.id);
      await refresh();
      setProfileSaved(true);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Couldn't save that.");
    } finally {
      setProfileBusy(false);
    }
  }

  async function onAvatarSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setAvatarError("");
    setAvatarBusy(true);
    try {
      await api.uploadAvatar(file);
      await refresh();
      setAvatarVersion((v) => v + 1);
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : "Couldn't upload that image.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function removeAvatar() {
    setAvatarBusy(true);
    setAvatarError("");
    try {
      await api.deleteAvatar();
      await refresh();
      setAvatarVersion((v) => v + 1);
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : "Couldn't remove that.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordError("");
    setPasswordSaved(false);
    setPasswordBusy(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setPasswordSaved(true);
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : "Couldn't change your password.");
    } finally {
      setPasswordBusy(false);
    }
  }

  async function signOutEverywhere() {
    setSignOutError("");
    setSignOutDone(false);
    setSignOutBusy(true);
    try {
      await api.signOutEverywhere();
      setSignOutDone(true);
    } catch (err) {
      setSignOutError(err instanceof Error ? err.message : "Couldn't sign you out on your other devices.");
    } finally {
      setSignOutBusy(false);
    }
  }

  function copyLink() {
    if (!referrals) return;
    navigator.clipboard.writeText(referrals.link).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  if (!user) return null;

  return (
    <div className="project-shell">
      <AppSidebar />
      <main id="main-content" className="project-main">
        <ContentSheet>
        <PageHeader title="Account" subtitle="Your profile, appearance, password, referral link and AI connection." />

        <SoftCard title="Profile picture" className="ui-narrow billing-card">
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            {user.has_avatar ? (
              <img
                key={avatarVersion}
                src={`${api.avatarUrl(user.id)}&v=${avatarVersion}`}
                alt=""
                width={64}
                height={64}
                style={{ borderRadius: "50%", objectFit: "cover" }}
              />
            ) : (
              <div
                className="member-avatar"
                style={{ width: 64, height: 64, fontSize: 22, background: avatarColor(user.email) }}
              >
                {initials(user.display_name || user.email)}
              </div>
            )}
            <div style={{ display: "flex", gap: 10 }}>
              <button type="button" className="btn btn-ghost" disabled={avatarBusy} onClick={() => fileInputRef.current?.click()}>
                {avatarBusy ? "Working..." : user.has_avatar ? "Change" : "Upload"}
              </button>
              {user.has_avatar && (
                <button type="button" className="btn-link btn-link-danger" disabled={avatarBusy} onClick={removeAvatar}>
                  Remove
                </button>
              )}
              <input aria-label="Choose a profile photo" ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={onAvatarSelected} />
            </div>
          </div>
          {avatarError && <div className="form-error">{avatarError}</div>}
        </SoftCard>

        <SoftCard title="Profile" className="ui-narrow billing-card">
          <form onSubmit={saveProfile}>
            <label htmlFor="f-account-170">Display name</label>
            <input id="f-account-170" type="text" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder={user.email} />
            <label htmlFor="f-account-172">Job title</label>
            <input id="f-account-172" type="text" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="e.g. Senior PM" />
            <label htmlFor="f-account-174">Timezone</label>
            <select id="f-account-174" value={timezone} onChange={(e) => setTimezone(e.target.value)} aria-describedby="f-account-174-help">
              {/* R4 (plan §3.3 T3): the empty option exists only while the
                  zone is genuinely unset; once a value exists it is gone. */}
              {timezone === "" && <option value="">Set timezone…</option>}
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </select>
            <p className="muted" id="f-account-174-help" style={{ fontSize: 13, margin: "4px 0 0" }}>
              Dates and times across Tasketra use this timezone.
              {user && wasTimezoneFilled(user.id) && !profileSaved ? " We set this from your browser. Change it if that's wrong." : ""}
            </p>
            {profileError && <div className="form-error">{profileError}</div>}
            {profileSaved && <p className="form-success">Saved.</p>}
            <button type="submit" className="btn btn-primary" disabled={profileBusy} style={{ marginTop: 8 }}>
              {profileBusy ? "Saving..." : "Save profile"}
            </button>
          </form>
        </SoftCard>

        <SoftCard title="Appearance" className="ui-narrow billing-card">
          <p className="muted" style={{ marginTop: 0 }}>Light, dark, or match your device's setting.</p>
          <div className="view-toggle" role="group" aria-label="Appearance">
            <button type="button" className={theme === "light" ? "btn btn-primary" : "btn btn-ghost"} onClick={() => chooseTheme("light")}>Light</button>
            <button type="button" className={theme === "dark" ? "btn btn-primary" : "btn btn-ghost"} onClick={() => chooseTheme("dark")}>Dark</button>
            <button type="button" className={theme === "system" ? "btn btn-primary" : "btn btn-ghost"} onClick={() => chooseTheme("system")}>Match system</button>
          </div>
          <p className="muted" style={{ marginBottom: 8 }}>
            Density: comfortable is the calm default. Compact tightens register rows and tables when you are working a long list.
          </p>
          <div className="view-toggle" role="group" aria-label="Density">
            <button type="button" className={density === "comfortable" ? "btn btn-primary" : "btn btn-ghost"} onClick={() => chooseDensity("comfortable")}>Comfortable</button>
            <button type="button" className={density === "compact" ? "btn btn-primary" : "btn btn-ghost"} onClick={() => chooseDensity("compact")}>Compact</button>
          </div>
        </SoftCard>

        <SoftCard title="Delight" className="ui-narrow billing-card">
          <p className="muted" style={{ marginTop: 0 }}>
            Small rewards for doing project management properly: a quiet line when a week ends
            with nobody waiting, a milestone lands on its date, or a project closes properly.
            They never block anything, and this one switch turns every one of them off.
          </p>
          <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }}>
            <input type="checkbox" checked={delight} onChange={(e) => setDelight(e.target.checked)} />
            Delight {delight ? "on" : "off"}
          </label>
        </SoftCard>

        <SoftCard title="Change password" className="ui-narrow billing-card">
          <form onSubmit={changePassword}>
            <label htmlFor="f-account-192">Current password</label>
            <input id="f-account-192" type="password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
            <label htmlFor="f-account-194">New password</label>
            <input id="f-account-194" type="password" required minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            {passwordError && <div className="form-error">{passwordError}</div>}
            {passwordSaved && <p className="form-success">Password updated. You have been signed out on your other devices.</p>}
            <button type="submit" className="btn btn-primary" disabled={passwordBusy} style={{ marginTop: 8 }}>
              {passwordBusy ? "Updating..." : "Update password"}
            </button>
          </form>
        </SoftCard>

        <SoftCard title="Sign out everywhere" className="ui-narrow billing-card">
          <p className="muted" style={{ marginTop: 0 }}>
            Lost a device, or signed in somewhere you should not have? This signs your account
            out on every other device, right away. This device stays signed in.
          </p>
          {signOutError && <div className="form-error">{signOutError}</div>}
          {signOutDone && <p className="form-success">You have been signed out on your other devices. This device stays signed in.</p>}
          <button type="button" className="btn btn-ghost" disabled={signOutBusy} onClick={signOutEverywhere}>
            {signOutBusy ? "Working..." : "Sign out everywhere"}
          </button>
        </SoftCard>

        <SoftCard title="Your referral link" className="ui-narrow billing-card">
          <p className="muted" style={{ marginTop: 0 }}>
            Share it -- when someone joins through your link and subscribes to Pro, you both get a free month.
          </p>
          {referrals && (
            <>
              <div className="inline-form">
                <input aria-label="Your referral link" type="text" readOnly value={referrals.link} onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 260 }} />
                <button type="button" className="btn btn-primary" onClick={copyLink}>
                  {copied ? "Copied!" : "Copy link"}
                </button>
              </div>
              <div className="stat-row" style={{ marginTop: 4 }}>
                <div className="stat"><strong>{referrals.totalReferred}</strong> joined</div>
                <div className="stat"><strong>{referrals.totalRewarded}</strong> converted</div>
              </div>
            </>
          )}
        </SoftCard>

        <TeamCard />

        <ConnectAiCard />

        <DeleteAccountCard email={user.email} />
        </ContentSheet>
      </main>
    </div>
  );
}
