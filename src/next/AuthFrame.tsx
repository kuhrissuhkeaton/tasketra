import { useState, type ReactNode } from "react";
import { Logo } from "./Logo";
import { useRootAttrs } from "./appearance";
import "./next.css";

/** The frame for every page someone sees before they are inside Tasketra:
 *  sign in, password reset, email confirmation and invitations. One calm
 *  card in the new design's look, light or dark as they chose. */
export function AuthFrame({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const rootAttrs = useRootAttrs();
  return (
    <div className="nx" {...rootAttrs}>
      <main className="nx-auth" id="nx-main">
        <div className={`nx-card nx-auth-card${wide ? " nx-auth-wide" : ""}`}>
          <Logo large />
          {children}
        </div>
      </main>
    </div>
  );
}

/** A password box with a Show/Hide button, labeled in words. */
export function PasswordInput({ id, label, value, onChange, autoComplete, minLength, hint, autoFocus }: {
  id: string; label: string; value: string; onChange: (v: string) => void;
  autoComplete: "current-password" | "new-password"; minLength?: number; hint?: string; autoFocus?: boolean;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div className="nx-field">
      <label className="nx-field-label" htmlFor={id}>{label}</label>
      <div className="nx-pw">
        <input
          id={id}
          className="nx-input"
          type={shown ? "text" : "password"}
          required
          minLength={minLength}
          maxLength={72}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={hint ? `${id}-hint` : undefined}
        />
        <button type="button" className="nx-pw-toggle" aria-controls={id} aria-pressed={shown} onClick={() => setShown((s) => !s)}>
          {shown ? "Hide" : "Show"}<span className="nx-sr-only"> password</span>
        </button>
      </div>
      {hint && <span id={`${id}-hint`} className="nx-fine nx-field-hint">{hint}</span>}
    </div>
  );
}
