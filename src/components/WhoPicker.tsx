import { useEffect, useRef, useState } from "react";
import { api, type PeoplePayload, type ProjectPeoplePayload } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { track } from "../lib/analytics";
import { avatarColor, initials } from "../lib/avatar";

// R6 (§2.5): the "Who?" picker, Stage B — one component for the task
// drawer's owner slot, quick-add's owner row, and subtask rows. Order is
// Wren's: Me → Teammates → Unassigned → Invited → + Invite someone →
// Someone else… Picking a person dual-writes server-side (owner_user_id
// + owner_name); picking an Invited row without an account records the
// invited email as the owner text, and acceptance claims those tasks.

export type OwnerPick =
  | { kind: "person"; userId: string; name: string }
  | { kind: "invited-new"; email: string }
  | { kind: "text"; name: string }
  | { kind: "unassigned" };

export function ownerPickToBody(pick: OwnerPick): { ownerUserId: string | null; ownerName: string | null } {
  switch (pick.kind) {
    case "person":
      return { ownerUserId: pick.userId, ownerName: pick.name };
    case "invited-new":
      return { ownerUserId: null, ownerName: pick.email };
    case "text":
      return { ownerUserId: null, ownerName: pick.name };
    case "unassigned":
      return { ownerUserId: null, ownerName: null };
  }
}

type Props = {
  projectId: string;
  /** Current owner display (for the trigger label). */
  currentName: string | null;
  currentUserId?: string | null;
  /** The project's stakeholder names, offered as chips under Someone else. */
  stakeholderNames?: string[];
  onPick: (pick: OwnerPick) => void;
  /** Compact trigger for dense rows (quick-add, subtasks). */
  compact?: boolean;
};

export function WhoPicker({ projectId, currentName, currentUserId, stakeholderNames = [], onPick, compact }: Props) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [people, setPeople] = useState<ProjectPeoplePayload | null>(null);
  const [team, setTeam] = useState<PeoplePayload | null>(null);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteMsg, setInviteMsg] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [otherName, setOtherName] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || people) return;
    let cancelled = false;
    (async () => {
      try {
        const payload = await api.getProjectPeople(projectId);
        if (cancelled) return;
        setPeople(payload);
        if (payload.project.workspaceId) {
          const teamPayload = await api.getPeople(payload.project.workspaceId).catch(() => null);
          if (!cancelled) setTeam(teamPayload);
        }
      } catch {
        if (!cancelled) setPeople(null);
      }
    })();
    return () => { cancelled = true; };
  }, [open, people, projectId]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open ]);

  function choose(pick: OwnerPick) {
    onPick(pick);
    setOpen(false);
  }

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    const email = inviteEmail.trim().toLowerCase();
    const workspaceId = people?.project.workspaceId;
    if (!email || !workspaceId) return;
    setInviteBusy(true);
    setInviteError("");
    setInviteMsg("");
    try {
      const result = await api.inviteToWorkspace(workspaceId, email);
      track("teammate_invited", { surface: "workspace" });
      setInviteMsg(result.toast);
      // The pending row appears and is selected as this task's owner.
      const refreshed = await api.getPeople(workspaceId).catch(() => null);
      if (refreshed) setTeam(refreshed);
      const row = refreshed?.invited.find((i) => i.email === email);
      if (row?.userId) {
        const member = refreshed?.members.find((m) => m.userId === row.userId);
        choose({ kind: "person", userId: row.userId, name: member?.name ?? email });
      } else {
        choose({ kind: "invited-new", email });
      }
    } catch (err: any) {
      setInviteError(err.message || "Could not send the invitation.");
    } finally {
      setInviteBusy(false);
    }
  }

  const teammates = (people?.people ?? []).filter((p) => p.userId && p.userId !== user?.id);
  const meEntry = (people?.people ?? []).find((p) => p.userId === user?.id);
  const invited = (team?.invited ?? []).filter((i) => !i.suspended);
  const canInvite = !!people?.project.workspaceId && (people?.viewerIsWorkspaceAdmin ?? false);
  const label = currentName || "Unassigned";

  return (
    <div className="who-picker" ref={rootRef} style={{ position: "relative" }}>
      <button
        type="button"
        className={compact ? "btn btn-ghost btn-small" : "btn btn-ghost"}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
      </button>
      {open && (
        <div className="who-picker-pop" role="listbox" aria-label="Who's on this?"
          style={{ position: "absolute", zIndex: 40, top: "calc(100% + 4px)", left: 0, minWidth: 260, maxWidth: 320 }}>
          <p className="who-picker-title">Who's on this?</p>
          {user && (
            <button type="button" className="who-picker-row" onClick={() => choose({ kind: "person", userId: user.id, name: meEntry?.name ?? user.display_name ?? user.email })}>
              <span className="member-avatar" style={{ background: avatarColor(user.email) }}>{initials(user.email)}</span>
              <span>Me{meEntry ? ` — ${meEntry.name}` : ""}</span>
              {currentUserId === user.id && <span className="muted"> · current</span>}
            </button>
          )}
          {teammates.map((p) => (
            <button type="button" className="who-picker-row" key={p.key} onClick={() => choose({ kind: "person", userId: p.userId!, name: p.name })}>
              <span className="member-avatar" style={{ background: avatarColor(p.email ?? p.name) }}>{initials(p.email ?? p.name)}</span>
              <span>{p.name}</span>
              <span className="muted"> · {p.marker}</span>
              {currentUserId === p.userId && <span className="muted"> · current</span>}
            </button>
          ))}
          <button type="button" className="who-picker-row" onClick={() => choose({ kind: "unassigned" })}>
            <span>Unassigned</span>
          </button>
          {invited.length > 0 && (
            <>
              <p className="who-picker-section">Invited</p>
              {invited.map((i) => (
                <button
                  type="button"
                  className="who-picker-row"
                  key={i.rowId}
                  style={{ opacity: 0.65 }}
                  onClick={() => i.userId
                    ? choose({ kind: "person", userId: i.userId, name: i.email })
                    : choose({ kind: "invited-new", email: i.email })}
                >
                  <span>{i.email}</span>
                  <span className="role-pill" style={{ marginLeft: 8 }}>Invited</span>
                </button>
              ))}
            </>
          )}
          {canInvite && (
            <div className="who-picker-invite">
              <p className="who-picker-section">+ Invite someone</p>
              <div className="inline-form" style={{ marginBottom: 0 }}>
                <input
                  type="email"
                  aria-label="Email to invite"
                  placeholder="teammate@company.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
                <button type="button" className="btn btn-primary" disabled={inviteBusy || !inviteEmail.trim()} onClick={sendInvite}>
                  {inviteBusy ? "Sending..." : "Send"}
                </button>
              </div>
              <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
                They'll join your workspace and see its projects.
              </p>
              {inviteMsg && <p style={{ color: "var(--success)", fontSize: 13 }}>{inviteMsg}</p>}
              {inviteError && <p className="form-error">{inviteError}</p>}
            </div>
          )}
          <div className="who-picker-other">
            <p className="who-picker-section">Someone else…</p>
            <div className="inline-form" style={{ marginBottom: 0 }}>
              <input
                type="text"
                aria-label="Owner name"
                placeholder="A name"
                value={otherName}
                onChange={(e) => setOtherName(e.target.value)}
              />
              <button
                type="button"
                className="btn"
                disabled={!otherName.trim()}
                onClick={() => choose({ kind: "text", name: otherName.trim() })}
              >
                Use name
              </button>
            </div>
            {stakeholderNames.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                {stakeholderNames.map((name) => (
                  <button type="button" key={name} className="btn btn-ghost btn-small" onClick={() => choose({ kind: "text", name })}>
                    {name}
                  </button>
                ))}
              </div>
            )}
            <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
              People without a Tasketra account are recorded by name only. They aren't notified.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
