import { useId, useRef } from "react";
import { Link } from "react-router-dom";
import { HELP_QUESTIONS, helpQuestionHref, type HelpQuestionId } from "./help";
import { NEXT_BASE } from "./nav";

export function ContextHelp({ questionId, context }: { questionId: HelpQuestionId; context?: string }) {
  const id = useId();
  const drawer = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const question = HELP_QUESTIONS.find((item) => item.id === questionId);
  if (!question) return null;

  function close() {
    drawer.current?.close();
  }

  return (
    <>
      <button ref={trigger} type="button" className="nx-btn nx-btn-outline" aria-haspopup="dialog" aria-controls={id}
        onClick={() => drawer.current?.showModal()}>Help with this screen</button>
      <dialog ref={drawer} id={id} className="nx-card nx-help-drawer" aria-labelledby={`${id}-title`}
        onClose={() => trigger.current?.focus()} onKeyDown={(event) => event.stopPropagation()}
        onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
        <div className="nx-help-drawer-content">
          <div className="nx-detail-top">
            <p className="nx-crumb">Help</p>
            <button type="button" autoFocus className="nx-btn nx-btn-outline" onClick={close}>Close help</button>
          </div>
          <h2 id={`${id}-title`}>{question.q}</h2>
          {context && <p className="nx-help-context">{context}</p>}
          <p>{question.a}</p>
          {"steps" in question && <ol>{question.steps.map((step) => <li key={step}>{step}</li>)}</ol>}
          <div className="nx-help-drawer-links">
            <Link to={helpQuestionHref(question.id)} onClick={close}>Open this answer in Help</Link>
            <Link to={`${NEXT_BASE}/help`} onClick={close}>Browse Help</Link>
          </div>
        </div>
      </dialog>
    </>
  );
}
