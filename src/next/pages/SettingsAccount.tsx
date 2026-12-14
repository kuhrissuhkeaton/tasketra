import { useEffect, useRef, useState } from "react";
import { api, type ApiToken, type FoundingMe, type ReferralInfo } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { fmtMoment } from "../../lib/format";
import { kindMessage } from "../people";
import { useToast } from "../Toast";

// The parts of the classic Account page the new Settings did not have yet:
// profile photo, referral link, AI connection and deleting the account.
// Each uses the server calls the classic page already uses; nothing new on
// the server.

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_MAX = 2 * 1024 * 1024;

/** A kind reason a photo can't be used, or null when it's fine. */
export function photoProblem(file: { name: string; type: string; size: number }): string | null {
  if (!PHOTO_TYPES.includes(file.type)) return `"${file.name}" can't be used. Choose a JPG, PNG or WEBP picture.`;
  if (file.size > PHOTO_MAX) return `"${file.name}" is ${(file.size / 1024 / 1024).toFixed(1)} MB. Photos can be up to 2 MB.`;
  return null;
}

function initialsOf(text: string): string {
  const parts = text.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function useCopy(): [string | null, (key: string, text: string) => void] {
  const [copied, setCopied] = useState<string | null>(null);
  function copy(key: string, text: string) {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
    }).catch(() => { /* the field stays selectable, so it can still be copied by hand */ });
  }
  return [copied, copy];
}

export function PhotoCard() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  if (!user) return null;
  const name = user.display_name || user.email;

  async function chosen(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const problem = photoProblem(file);
    if (problem) { setError(problem); return; }
    setError(null);
    setBusy(true);
    try {
      await api.uploadAvatar(file);
      await refresh();
      setVersion((v) => v + 1);
      toast.show({ title: "Photo saved", detail: "People see it beside your name." });
    } catch (err) {
      setError(kindMessage(err, "Your photo did not save. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setConfirm(false);
    setBusy(true);
    setError(null);
    try {
      await api.deleteAvatar();
      await refresh();
      setVersion((v) => v + 1);
      toast.show({ title: "Photo removed", detail: "Your initials show instead." });
    } catch (err) {
      setError(kindMessage(err, "Your photo was not removed. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-set-photo">
      <h2 className="nx-settings-title" id="nx-set-photo">Profile photo</h2>
      <div className="nx-photo-row">
        {user.has_avatar ? (
          <img className="nx-photo" key={version} src={`${api.avatarUrl(user.id)}&v=${version}`} alt={`Your photo, ${name}`} width={64} height={64} />
        ) : (
          <span className="nx-avatar nx-photo" role="img" aria-label={`No photo yet. Your initials, ${initialsOf(name)}, show instead.`}>{initialsOf(name)}</span>
        )}
        <div className="nx-photo-actions">
          <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "Working…" : user.has_avatar ? "Change photo" : "Add a photo"}
          </button>
          {user.has_avatar && !confirm && (
            <button type="button" className="nx-btn nx-btn-outline" disabled={busy} onClick={() => setConfirm(true)}>Remove photo</button>
          )}
          <input ref={input} type="file" accept={PHOTO_TYPES.join(",")} hidden onChange={chosen} aria-label="Choose a profile photo" />
        </div>
      </div>
      <p className="nx-fine">JPG, PNG or WEBP, up to 2 MB. A square picture looks best.</p>
      {confirm && (
        <div className="nx-confirm" role="group" aria-label="Remove your photo?">
          <p>Remove your photo? Your initials will show instead.</p>
          <div className="nx-confirm-actions">
            <button type="button" className="nx-btn nx-btn-danger" onClick={remove}>Remove photo</button>
            <button type="button" className="nx-btn nx-btn-outline" onClick={() => setConfirm(false)}>Keep it</button>
          </div>
        </div>
      )}
      {error && <p className="nx-error" role="alert">{error}</p>}
    </section>
  );
}

/**
 * Founding members only: their number and what it means. Replaces the
 * classic Founder hub page. (The founders' wall was retired with it.)
 */
export function FoundingCard() {
  const { user } = useAuth();
  const isFounder = user?.plan === "founding";
  const [me, setMe] = useState<FoundingMe | null>(null);
  const [failed, setFailed] = useState(false);

  async function load() {
    setFailed(false);
    try { setMe(await api.getFoundingMe()); } catch { setFailed(true); }
  }
  useEffect(() => { if (isFounder) void load(); }, [isFounder]);
  if (!isFounder) return null;

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-set-founding">
      <h2 className="nx-settings-title" id="nx-set-founding">Founding member{me?.number ? ` #${me.number}` : ""}</h2>
      {failed ? (
        <div role="alert">
          <p>We could not load your founding details.</p>
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => void load()}>Try again</button>
        </div>
      ) : !me ? (
        <p className="nx-muted" role="status">Loading your founding details…</p>
      ) : (
        <p>
          {me.number ? `One of the first ${me.cap} people on Tasketra. ` : ""}
          {me.since ? `Member since ${fmtMoment(me.since, null, { dayOnly: true })}. ` : ""}
          Tasketra is free for you, for good. Thank you for helping shape it.
        </p>
      )}
    </section>
  );
}

export function ReferralCard() {
  const { user } = useAuth();
  const [info, setInfo] = useState<ReferralInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, copy] = useCopy();
  async function load() {
    setFailed(false);
    try { setInfo(await api.getReferrals()); } catch { setFailed(true); }
  }
  useEffect(() => { void load(); }, []);

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-set-ref">
      <h2 className="nx-settings-title" id="nx-set-ref">Your referral link</h2>
      <p className="nx-muted">
        {user?.plan === "founding"
          ? "Share it with a colleague. Tasketra is already free for you, so there's nothing to earn. It's simply the easiest way to bring someone along."
          : "Share it with a colleague. When they join through your link and subscribe, you both get a free month."}
      </p>
      {failed ? (
        <div role="alert">
          <p>We could not load your link.</p>
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => void load()}>Try again</button>
        </div>
      ) : !info ? (
        <p className="nx-muted" role="status">Loading your link…</p>
      ) : (
        <>
          <div className="nx-copy-row">
            <input className="nx-input" readOnly value={info.link} aria-label="Your referral link" onFocus={(e) => e.target.select()} />
            <button type="button" className="nx-btn nx-btn-primary" onClick={() => copy("ref", info.link)} aria-live="polite">
              {copied === "ref" ? "Copied" : "Copy link"}
            </button>
          </div>
          <p className="nx-fine">
            {info.totalReferred === 0
              ? "Nobody has joined through your link yet."
              : `${info.totalReferred} ${info.totalReferred === 1 ? "person has" : "people have"} joined through your link. ${info.totalRewarded} ${info.totalRewarded === 1 ? "has" : "have"} subscribed.`}
          </p>
        </>
      )}
    </section>
  );
}

const MCP_URL = "https://app.tasketra.com/api/mcp";
const when = (v: string | null) => (v && !Number.isNaN(new Date(v).getTime()) ? fmtMoment(v) : "never");

export function AiCard() {
  const toast = useToast();
  const [tokens, setTokens] = useState<ApiToken[] | null>(null);
  const [founding, setFounding] = useState(false);
  const [failed, setFailed] = useState(false);
  const [guide, setGuide] = useState<"claude" | "chatgpt">("claude");
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"read" | "write">("read");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [copied, copy] = useCopy();

  async function load() {
    setFailed(false);
    try {
      const res = await api.getApiTokens();
      setTokens(res.tokens);
      setFounding(res.founding);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { void load(); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError("Give the connection a name, like My Claude, so you can recognize it later."); return; }
    setBusy(true);
    setError(null);
    try {
      const res = await api.createApiToken(name.trim(), scope);
      setRevealed(res.raw);
      setName("");
      setScope("read");
      await load();
    } catch (err) {
      setError(kindMessage(err, "The connection was not created. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(t: ApiToken) {
    try {
      await api.revokeApiToken(t.id);
      setRevoking(null);
      await load();
      toast.show({ title: `${t.name} was turned off`, detail: "That AI can no longer reach your projects." });
    } catch (err) {
      toast.show({ title: "Nothing was changed", detail: kindMessage(err, "Try again in a moment.") });
    }
  }

  return (
    <section className="nx-card nx-card-pad" aria-labelledby="nx-set-ai">
      <h2 className="nx-settings-title" id="nx-set-ai">Connect your AI</h2>
      <p className="nx-muted">
        Let Claude, ChatGPT or another AI assistant read your projects, so you can ask things like
        "What is waiting on me?" With read and write access it can also make the updates you ask for,
        and each change shows "via MCP" in the project's activity.
      </p>
      <p className="nx-muted">
        What your assistant reads from Tasketra is sent to that AI company and handled under its own terms, not ours.
        You can turn off a connection at any time.
      </p>
      {failed ? (
        <div role="alert">
          <p>We could not load your connections.</p>
          <button type="button" className="nx-btn nx-btn-outline" onClick={() => void load()}>Try again</button>
        </div>
      ) : !tokens ? (
        <p className="nx-muted" role="status">Loading your connections…</p>
      ) : !founding ? (
        <p className="nx-fine">This is open to founding members first. When it opens to everyone, you will set it up here.</p>
      ) : (
        <>
          <div>
            <p className="nx-field-label" id="nx-ai-url-label">Server address</p>
            <div className="nx-copy-row">
              <input className="nx-input" readOnly value={MCP_URL} aria-labelledby="nx-ai-url-label" onFocus={(e) => e.target.select()} />
              <button type="button" className="nx-btn nx-btn-outline" onClick={() => copy("url", MCP_URL)} aria-live="polite">{copied === "url" ? "Copied" : "Copy"}</button>
            </div>
          </div>
          <div>
            <p className="nx-field-label" id="nx-ai-guide">How to connect</p>
            <div className="nx-seg" role="radiogroup" aria-labelledby="nx-ai-guide">
              {(["claude", "chatgpt"] as const).map((g) => (
                <button key={g} type="button" role="radio" aria-checked={guide === g} className="nx-seg-btn" onClick={() => setGuide(g)}>
                  {g === "claude" ? "Claude" : "ChatGPT"}
                </button>
              ))}
            </div>
            {guide === "claude" ? (
              <ol className="nx-steps">
                <li>Make a connection below and copy its key. You only see it once.</li>
                <li>In Claude Code, run: <code>claude mcp add --transport http tasketra {MCP_URL} --header "Authorization: Bearer YOUR_KEY"</code></li>
                <li>In Claude Desktop, add the same server address and Authorization header under Settings, Developer.</li>
                <li>Ask Claude about your projects, for example "What decisions are waiting on me in Tasketra?"</li>
              </ol>
            ) : (
              <ol className="nx-steps">
                <li>Make a connection below and copy its key. You only see it once.</li>
                <li>In ChatGPT, open Settings, then Apps and connectors, and turn on Developer mode under Advanced settings.</li>
                <li>Create an app, choose MCP, paste the server address, and sign in with the header <code>Authorization: Bearer YOUR_KEY</code>.</li>
                <li>Ask ChatGPT about your projects, for example "What is overdue in Tasketra?"</li>
              </ol>
            )}
          </div>

          {tokens.length > 0 && (
            <ul className="nx-list nx-ai-list" aria-label="Your AI connections">
              {tokens.map((t) => (
                <li key={t.id} className="nx-row">
                  <div className="nx-row-main">
                    <div className="nx-row-title">{t.name} <span className="nx-pill">{t.scope === "write" ? "Read and write" : "Read only"}</span></div>
                    <div className="nx-row-sub nx-wrap">Key starts {t.token_prefix}… · Made {when(t.created_at)} · Last used {when(t.last_used_at)}</div>
                  </div>
                  {revoking !== t.id && (
                    <button type="button" className="nx-more" onClick={() => setRevoking(t.id)} aria-label={`Turn off ${t.name}`}>Turn off</button>
                  )}
                  {revoking === t.id && (
                    <div className="nx-confirm" role="group" aria-label={`Turn off ${t.name}?`}>
                      <p>Turn off {t.name}? That AI stops reaching your projects right away.</p>
                      <div className="nx-confirm-actions">
                        <button type="button" className="nx-btn nx-btn-danger" onClick={() => void revoke(t)}>Turn off {t.name}</button>
                        <button type="button" className="nx-btn nx-btn-outline" onClick={() => setRevoking(null)}>Keep it</button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {revealed && (
            <div className="nx-reveal" role="status">
              <p><b>Copy your key now.</b> This is the only time it is shown. If you lose it, turn this connection off and make a new one.</p>
              <div className="nx-copy-row">
                <input className="nx-input nx-mono" readOnly value={revealed} aria-label="Your new key" onFocus={(e) => e.target.select()} />
                <button type="button" className="nx-btn nx-btn-primary" onClick={() => copy("key", revealed)} aria-live="polite">{copied === "key" ? "Copied" : "Copy key"}</button>
                <button type="button" className="nx-btn nx-btn-outline" onClick={() => setRevealed(null)}>Done</button>
              </div>
            </div>
          )}

          <form className="nx-ai-form" onSubmit={create} noValidate aria-labelledby="nx-ai-new">
            <p className="nx-field-label" id="nx-ai-new">Make a new connection</p>
            <label className="nx-field">
              <span className="nx-field-label">Name</span>
              <input className="nx-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="My Claude" maxLength={60} />
            </label>
            <fieldset className="nx-notify-list">
              <legend className="nx-field-label">What it can do</legend>
              <label className="nx-toggle">
                <input type="radio" name="nx-ai-scope" checked={scope === "read"} onChange={() => setScope("read")} />
                <span className="nx-toggle-text"><b>Read only</b><span className="nx-muted">It can read your projects. It cannot change anything.</span></span>
              </label>
              <label className="nx-toggle">
                <input type="radio" name="nx-ai-scope" checked={scope === "write"} onChange={() => setScope("write")} />
                <span className="nx-toggle-text"><b>Read and write</b><span className="nx-muted">It can also add and update tasks, open decisions, add risks and post check-ins when you ask.</span></span>
              </label>
            </fieldset>
            {error && <p className="nx-error" role="alert">{error}</p>}
            <div><button type="submit" className="nx-btn nx-btn-primary" disabled={busy}>{busy ? "Making…" : "Make connection"}</button></div>
          </form>
        </>
      )}
    </section>
  );
}

export function DeleteCard({ onDeleted = () => window.location.assign("/") }: { onDeleted?: () => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null;
  const ready = password.length > 0 && typed.trim().toLowerCase() === user.email.toLowerCase();

  function close() { setOpen(false); setPassword(""); setTyped(""); setError(null); }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteMyAccount(password, typed.trim());
      onDeleted();
    } catch (err) {
      setError(kindMessage(err, "Your account was not deleted. Nothing was changed. Try again in a moment."));
      setBusy(false);
    }
  }

  return (
    <section className="nx-card nx-card-pad nx-danger-card" aria-labelledby="nx-set-delete">
      <h2 className="nx-settings-title" id="nx-set-delete">Delete your account</h2>
      <p className="nx-muted">
        This deletes your account and the team you own, with all its projects and everything in them.
        It can't be undone. Download anything you want to keep first.
      </p>
      <ul className="nx-fine nx-delete-notes">
        <li>If you have a paid plan, cancel it in Billing first.</li>
        <li>If other people are in your team, make another Admin the owner or remove them first.</li>
        <li>If you belong to other people's teams, you simply leave them.</li>
      </ul>
      {!open ? (
        <div><button type="button" className="nx-btn nx-btn-outline" onClick={() => setOpen(true)}>Delete my account…</button></div>
      ) : (
        <form className="nx-confirm" onSubmit={submit} noValidate aria-label="Delete your account">
          <label className="nx-field">
            <span className="nx-field-label">Your password</span>
            <input className="nx-input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label className="nx-field">
            <span className="nx-field-label">Type your email address to confirm</span>
            <input className="nx-input" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} aria-describedby="nx-del-email-help" />
            <span className="nx-fine" id="nx-del-email-help">Type {user.email}</span>
          </label>
          {error && <p className="nx-error" role="alert">{error}</p>}
          <div className="nx-confirm-actions">
            <button type="submit" className="nx-btn nx-btn-danger" disabled={!ready || busy}>{busy ? "Deleting…" : "Delete my account for good"}</button>
            <button type="button" className="nx-btn nx-btn-outline" onClick={close} disabled={busy}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  );
}
