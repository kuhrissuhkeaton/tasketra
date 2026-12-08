// "A new version of Tasketra is ready." Shown at the top of every page, old
// app and new, when a deploy has gone live since this tab was opened. Reload
// is the person's choice, so nothing they are typing is lost without warning.
import { useNewVersion } from "../lib/newVersion";

export function NewVersionBanner({ watch = useNewVersion, onReload = () => window.location.reload() }: {
  watch?: () => { show: boolean; dismiss: () => void };
  onReload?: () => void;
}) {
  const { show, dismiss } = watch();
  return (
    <div className="tk-newversion-region" role="status" aria-live="polite">
      {show && (
        <div className="tk-newversion">
          <p className="tk-newversion-text">
            <strong>A new version of Tasketra is ready.</strong>{" "}
            Finish anything you are typing, then reload to get it.
          </p>
          <div className="tk-newversion-actions">
            <button type="button" className="tk-newversion-reload" onClick={onReload}>Reload</button>
            <button type="button" className="tk-newversion-later" onClick={dismiss}>Later</button>
          </div>
        </div>
      )}
    </div>
  );
}
