import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, type AccountRemovalPreview, type AdminAccount, type AdminAccountsSummary, type Feedback, type WaitlistSignup } from "../../lib/api";
import { Modal } from "../../components/Modal";
import { useDocumentTitle } from "../../lib/documentTitle";
import { fmtMoment } from "../../lib/format";
import { csvCell } from "../older";
import { LoadError, Loading } from "../states";
import { ADMIN_BASE } from "./Admin";

/**
 * Admin pages in the new look (v255, step 2): accounts and founding members,
 * the feedback inbox and the waitlist. Same actions and the same server
 * calls as the classic pages; only the look moved. Email broadcast stays on
 * its classic page for now.
 */

const day = (d: string) => fmtMoment(d, null, { dayOnly: true });

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function Head({ title, lede }: { title: string; lede?: string }) {
  return (
    <div className="nx-page-head">
      <div>
        <p className="nx-crumb"><Link to={`${ADMIN_BASE}/founder-hub`}>Admin</Link></p>
        <h1 className="nx-h1">{title}</h1>
        {lede && <p className="nx-lede">{lede}</p>}
      </div>
    </div>
  );
}

const msg = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/* ---------------- Accounts and founding members ---------------- */

type Removal = { account: AdminAccount; mode: "founding" | "delete" };

/** The list as a spreadsheet: name, email and status for each account shown. */
export function accountsCsv(accounts: AdminAccount[]): string {
  const head = ["Name", "Email", "Founding member", "Email confirmed", "Plan", "Projects", "Joined"];
  const rows = accounts.map((a) => [
    a.display_name ?? "",
    a.email,
    a.founding_member ? "Yes" : "No",
    a.email_verified ? "Yes" : "No",
    a.founding_member ? "Founding" : a.subscription_status ? `Pro (${a.subscription_status})` : "Free",
    String(a.project_count),
    a.created_at.slice(0, 10),
  ]);
  return [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function accountsCsvName(showAll: boolean, today = new Date()): string {
  return `tasketra-${showAll ? "all-accounts" : "founding-members"}-${today.toISOString().slice(0, 10)}.csv`;
}

function download(text: string, name: string) {
  const blob = new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Accounts() {
  useDocumentTitle("Founding members");
  const [accounts, setAccounts] = useState<AdminAccount[] | null>(null);
  const [summary, setSummary] = useState<AdminAccountsSummary | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [removal, setRemoval] = useState<Removal | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const data = await api.adminListAccounts(showAll ? "all" : "founding");
      setAccounts(data.accounts);
      setSummary(data.summary);
    } catch {
      setFailed(true);
    }
  }, [showAll]);
  useEffect(() => { load(); }, [load]);

  const what = showAll ? "accounts" : "founding members";
  return (
    <>
      <Head title="Founding members" lede={summary ? `${summary.foundingClaimed} of ${summary.cap} spots claimed.` : undefined} />

      <section className="nx-card nx-card-pad nx-admin-tools" aria-label="Tools">
        <p className="nx-muted">
          Remove a test or duplicate account here. "Remove founding status" keeps the account but gives the spot back;
          "Delete account" removes the account and everything it owns.
        </p>
        <label className="nx-check-row">
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Show all accounts{summary ? ` (${summary.totalAccounts})` : ""}, not just founding members
        </label>
        <div className="nx-admin-tool-btns">
          <button
            type="button"
            className="nx-btn nx-btn-outline"
            disabled={!accounts || accounts.length === 0}
            onClick={() => accounts && download(accountsCsv(accounts), accountsCsvName(showAll))}
          >
            Download list (CSV)
          </button>
          <Link className="nx-btn nx-btn-outline" to="/admin/email-founding-members">Email all founding members</Link>
        </div>
        <p className="nx-fine">
          The download holds the names and email addresses of the {what} shown. Keep it private. To email founding
          members, use Email all founding members: it skips anyone who unsubscribed.
        </p>
      </section>

      {notice && <p className="nx-ok nx-admin-notice" role="status">{notice}</p>}

      {failed ? <LoadError what={`the ${what}`} onRetry={load} />
        : !accounts ? <Loading label={`Loading ${what}`} />
        : accounts.length === 0 ? (
          <div className="nx-card nx-card-pad"><p>{showAll ? "No accounts yet." : "No founding members yet."}</p></div>
        ) : (
          <ul className="nx-card nx-admin-rows" aria-label="Accounts">
            {accounts.map((a) => (
              <li key={a.id} className="nx-admin-row">
                <div className="nx-row-main">
                  <p className="nx-row-title">
                    {a.display_name || <span className="nx-muted">No name</span>}
                    {a.job_title ? <span className="nx-muted"> · {a.job_title}</span> : null}
                  </p>
                  <p className="nx-row-sub nx-admin-email">{a.email} · {plural(a.project_count, "project")} · Joined {day(a.created_at)}</p>
                  <p className="nx-admin-tags">
                    {a.founding_member
                      ? <span className="nx-pill nx-pill-ok">Founding</span>
                      : <span className="nx-pill nx-pill-neutral">{a.subscription_status ? `Pro (${a.subscription_status})` : "Free"}</span>}
                    {a.is_you && <span className="nx-pill nx-pill-neutral">You</span>}
                    {a.possible_duplicates.length > 0 && (
                      <span className="nx-pill nx-pill-soon">Possible duplicate of {a.possible_duplicates.join(", ")}</span>
                    )}
                    {a.project_count === 0 && <span className="nx-pill nx-pill-neutral">No projects</span>}
                    {!a.email_verified && <span className="nx-pill nx-pill-neutral">Email not verified</span>}
                  </p>
                </div>
                <div className="nx-admin-actions">
                  <Link className="nx-btn nx-btn-outline nx-btn-sm" to={`${ADMIN_BASE}/support/${a.id}`} aria-label={`View projects: ${a.email}`}>View projects</Link>
                  {a.is_you ? (
                    <span className="nx-muted">Your account</span>
                  ) : (
                    <>
                      {a.founding_member && (
                        <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" aria-label={`Remove founding status: ${a.email}`}
                          onClick={() => { setNotice(null); setRemoval({ account: a, mode: "founding" }); }}>
                          Remove founding status
                        </button>
                      )}
                      <button type="button" className="nx-btn nx-btn-outline nx-btn-sm nx-admin-danger" aria-label={`Delete account: ${a.email}`}
                        onClick={() => { setNotice(null); setRemoval({ account: a, mode: "delete" }); }}>
                        Delete account
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

      {removal && (
        <RemovalDialog
          removal={removal}
          onClose={() => setRemoval(null)}
          onDone={(message) => { setRemoval(null); setNotice(message); load(); }}
        />
      )}
    </>
  );
}

function RemovalDialog({ removal, onClose, onDone }: { removal: Removal; onClose: () => void; onDone: (message: string) => void }) {
  const { account, mode } = removal;
  const [preview, setPreview] = useState<AccountRemovalPreview | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== "delete") return;
    let cancelled = false;
    api.adminPreviewRemoval(account.id)
      .then((r) => { if (!cancelled) setPreview(r.preview); })
      .catch((err) => { if (!cancelled) setError(msg(err, "We could not check this account. Try again in a moment.")); });
    return () => { cancelled = true; };
  }, [account.id, mode]);

  const blocked = !!preview && preview.blockers.length > 0;
  // The confirm box appears once the check finishes; put the cursor in it then.
  const confirmBox = useRef<HTMLInputElement>(null);
  useEffect(() => { if (preview && !blocked) confirmBox.current?.focus(); }, [preview, blocked]);
  const emailMatches = typed.trim().toLowerCase() === account.email.toLowerCase();
  const canConfirm = mode === "founding" ? !busy : !busy && !!preview && !blocked && emailMatches;

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      if (mode === "founding") {
        await api.adminRemoveFounding(account.id);
        onDone(`Removed the founding spot from ${account.email}. The account is still there.`);
      } else {
        await api.adminDeleteAccount(account.id, typed);
        onDone(`Deleted ${account.email}.`);
      }
    } catch (err) {
      setError(msg(err, "That didn't work. Nothing was changed. Try again in a moment."));
      setBusy(false);
    }
  }

  // Closing stays blocked while a removal is in flight.
  const guardedClose = () => { if (!busy) onClose(); };

  return (
    <Modal look="next" title={mode === "founding" ? "Remove founding status?" : "Delete this account?"} onClose={guardedClose}>
      <p className="nx-muted nx-admin-email">{account.email}</p>

      {mode === "founding" ? (
        <p>
          This account keeps working and keeps its data, but it becomes a Free account and the founding spot opens up
          again{account.project_count > 3 ? `. It owns ${plural(account.project_count, "project")}, so it can't create new ones until it has 3 or fewer or upgrades` : ""}.
        </p>
      ) : !preview && !error ? (
        <p className="nx-muted" role="status">Checking what this would remove…</p>
      ) : preview ? (
        <>
          <p>
            This permanently deletes the account and {plural(preview.projects, "project")} with{" "}
            {plural(preview.documents, "uploaded file")}, plus its membership in other people's projects. It can't be undone.
            {account.founding_member ? " Its founding spot opens up again." : ""}
          </p>
          {preview.blockers.length > 0 && (
            <ul className="nx-error nx-admin-blockers">
              {preview.blockers.map((b) => <li key={b.code}>{b.message}</li>)}
            </ul>
          )}
          {!blocked && (
            <label className="nx-field">
              <span className="nx-field-label">Type the email address to confirm</span>
              <input ref={confirmBox} className="nx-input" data-autofocus autoComplete="off" value={typed}
                onChange={(e) => setTyped(e.target.value)} placeholder={account.email} />
            </label>
          )}
        </>
      ) : null}

      {error && <p className="nx-error" role="alert">{error}</p>}

      <div className="nx-confirm-actions">
        <button type="button" className="nx-btn nx-btn-danger" onClick={confirm} disabled={!canConfirm}>
          {busy ? "Working…" : mode === "founding" ? "Remove founding status" : "Delete account"}
        </button>
        <button type="button" className="nx-btn nx-btn-outline" onClick={onClose} disabled={busy} data-autofocus={mode === "founding" ? true : undefined}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}

/* ---------------- Feedback inbox ---------------- */

const STATUS_PILL: Record<Feedback["status"], string> = {
  new: "nx-pill-soon",
  planned: "nx-pill-neutral",
  shipped: "nx-pill-ok",
  dismissed: "nx-pill-neutral",
};
const STATUS_WORD: Record<Feedback["status"], string> = { new: "New", planned: "Planned", shipped: "Shipped", dismissed: "Dismissed" };

export function FeedbackInbox() {
  useDocumentTitle("Feedback");
  const [items, setItems] = useState<Feedback[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notifying, setNotifying] = useState<string | null>(null);

  async function load() {
    setFailed(false);
    try {
      const { items } = await api.listFeedback();
      setItems(items);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { load(); }, []);

  async function setStatus(id: string, status: Feedback["status"]) {
    setProblem(null);
    setItems((prev) => prev && prev.map((f) => (f.id === id ? { ...f, status } : f)));
    try { await api.updateFeedback(id, { status }); }
    catch { setProblem("We could not save that status. Check your connection and try again."); load(); }
  }

  async function saveNote(id: string, adminNote: string) {
    setProblem(null);
    try { await api.updateFeedback(id, { adminNote }); }
    catch { setProblem("We could not save that note. Check your connection and try again."); }
  }

  async function notify(id: string) {
    setProblem(null);
    setNotifying(id);
    try {
      await api.notifyFeedbackSubmitter(id);
      load();
    } catch (err) {
      setProblem(msg(err, "We could not send that notification. Try again in a moment."));
    } finally {
      setNotifying(null);
    }
  }

  const count = (s: Feedback["status"]) => (items ?? []).filter((f) => f.status === s).length;

  return (
    <>
      <Head title="Feedback" lede="What people sent from the in-app Feedback link." />
      {items && <p className="nx-muted nx-admin-summary">{count("new")} new · {count("planned")} planned · {count("shipped")} shipped</p>}
      {problem && <p className="nx-error" role="alert">{problem}</p>}

      {failed ? <LoadError what="the feedback inbox" onRetry={load} />
        : !items ? <Loading label="Loading feedback" />
        : items.length === 0 ? (
          <div className="nx-card nx-card-pad"><p>No feedback yet. The in-app Feedback link sends here.</p></div>
        ) : (
          <div className="nx-admin-stack">
            {items.map((f) => (
              <section key={f.id} className="nx-card nx-card-pad nx-admin-fb" aria-label={`Feedback from ${f.submitter_email}`}>
                <div className="nx-admin-fb-top">
                  <p className="nx-admin-fb-msg">{f.message}</p>
                  <span className={`nx-pill ${STATUS_PILL[f.status]}`}>{STATUS_WORD[f.status]}</span>
                </div>
                <p className="nx-fine nx-admin-email">
                  {f.submitter_email}{f.page_path ? ` · ${f.page_path}` : ""} · {day(f.created_at)}
                </p>
                <div className="nx-admin-fb-tools">
                  <label className="nx-field nx-admin-fb-status">
                    <span className="nx-field-label">Status</span>
                    <select className="nx-input" value={f.status} onChange={(e) => setStatus(f.id, e.target.value as Feedback["status"])}>
                      <option value="new">New</option>
                      <option value="planned">Planned</option>
                      <option value="shipped">Shipped</option>
                      <option value="dismissed">Dismissed</option>
                    </select>
                  </label>
                  <label className="nx-field nx-admin-fb-note">
                    <span className="nx-field-label">Internal note (optional)</span>
                    <input className="nx-input" type="text" defaultValue={f.admin_note ?? ""} onBlur={(e) => saveNote(f.id, e.target.value)} />
                  </label>
                  <div className="nx-admin-fb-notify">
                    {f.notified_at ? (
                      <span className="nx-muted">Notified {day(f.notified_at)}</span>
                    ) : (
                      <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" disabled={notifying === f.id}
                        onClick={() => notify(f.id)} aria-label={`Notify submitter: ${f.submitter_email}`}>
                        {notifying === f.id ? "Sending…" : "Notify submitter"}
                      </button>
                    )}
                  </div>
                </div>
              </section>
            ))}
          </div>
        )}
    </>
  );
}

/* ---------------- Waitlist ---------------- */

export function Waitlist() {
  useDocumentTitle("Waitlist");
  const [signups, setSignups] = useState<WaitlistSignup[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<WaitlistSignup | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setFailed(false);
    try {
      const { signups } = await api.listWaitlist();
      setSignups(signups);
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => { load(); }, []);

  async function markInvited(id: string) {
    setProblem(null);
    try { await api.markWaitlistInvited(id); load(); }
    catch { setProblem("We could not mark that person invited. Try again in a moment."); }
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.deleteWaitlistSignup(removing.id);
      setRemoving(null);
      load();
    } catch {
      setProblem("We could not remove that signup. Nothing was changed. Try again in a moment.");
      setRemoving(null);
    } finally {
      setBusy(false);
    }
  }

  const count = (s: string) => (signups ?? []).filter((x) => x.status === s).length;

  return (
    <>
      <Head title="Waitlist" lede="People who asked for an invite." />
      {signups && <p className="nx-muted nx-admin-summary">{count("pending")} pending · {count("invited")} invited</p>}
      {problem && <p className="nx-error" role="alert">{problem}</p>}

      {failed ? <LoadError what="the waitlist" onRetry={load} />
        : !signups ? <Loading label="Loading the waitlist" />
        : signups.length === 0 ? (
          <div className="nx-card nx-card-pad"><p>No one's signed up yet.</p></div>
        ) : (
          <ul className="nx-card nx-admin-rows" aria-label="Waitlist signups">
            {signups.map((s) => (
              <li key={s.id} className="nx-admin-row">
                <div className="nx-row-main">
                  <p className="nx-row-title nx-admin-email">{s.email}</p>
                  <p className="nx-admin-tags">
                    <span className={`nx-pill ${s.status === "invited" ? "nx-pill-ok" : "nx-pill-soon"}`}>{s.status === "invited" ? "Invited" : "Pending"}</span>
                    <span className="nx-muted">Joined {day(s.created_at)}</span>
                  </p>
                </div>
                <div className="nx-admin-actions">
                  {s.status === "pending" && (
                    <button type="button" className="nx-btn nx-btn-outline nx-btn-sm" onClick={() => markInvited(s.id)} aria-label={`Mark invited: ${s.email}`}>Mark invited</button>
                  )}
                  <button type="button" className="nx-btn nx-btn-outline nx-btn-sm nx-admin-danger" onClick={() => setRemoving(s)} aria-label={`Remove: ${s.email}`}>Remove</button>
                </div>
              </li>
            ))}
          </ul>
        )}

      {removing && (
        <Modal look="next" title="Remove from the waitlist?" onClose={() => { if (!busy) setRemoving(null); }}>
          <p className="nx-admin-email">{removing.email}</p>
          <p>They won't get an email about it. This can't be undone.</p>
          <div className="nx-confirm-actions">
            <button type="button" className="nx-btn nx-btn-danger" onClick={remove} disabled={busy}>{busy ? "Removing…" : "Remove"}</button>
            <button type="button" className="nx-btn nx-btn-outline" onClick={() => setRemoving(null)} disabled={busy} data-autofocus>Cancel</button>
          </div>
        </Modal>
      )}
    </>
  );
}
