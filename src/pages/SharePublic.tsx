import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type SharedDocument } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { Wordmark } from "../components/Wordmark";
import { RiskDocument } from "../components/RiskDocument";
import { SnapshotDocument } from "../components/SnapshotDocument";
import { RaciDocument } from "../components/RaciDocument";
import { useDocumentTitle } from "../lib/documentTitle";
import { fmtMoment } from "../lib/format";

// Public, read-only view of a shared document. Works for any signed-out
// visitor; the server only returns it while the owner's link is active.
export default function SharePublic() {
  const { token } = useParams<{ token: string }>();
  const { user } = useAuth();
  const [data, setData] = useState<SharedDocument | null>(null);
  const [error, setError] = useState<string | null>(null);

  useDocumentTitle(data ? `${data.kind === "raci" ? "RACI matrix" : data.kind === "snapshot" ? "Project snapshot" : "Risk register"} | ${data.project.name}` : "Shared document");
  useEffect(() => {
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex, nofollow";
    document.head.appendChild(meta);
    return () => { meta.remove(); };
  }, []);

  useEffect(() => {
    if (!token) return;
    api.getSharedDocument(token).then(setData).catch((e) => setError(e.message));
  }, [token]);

  // R4: the shared page reads in the project OWNER's stored timezone,
  // labelled — a stakeholder in another zone sees the owner's day, not
  // their own browser's, so the page matches the owner's record.
  const dateLabel = `As of ${fmtMoment(new Date().toISOString(), data?.ownerTimezone, { dayOnly: true, long: true })}`;

  return (
    <main className="public-roadmap share-public">
      <div className="no-print share-public-bar">
        <Wordmark size="sm" />
        {data && <button className="btn btn-primary" type="button" onClick={() => window.print()}>Print / Save as PDF</button>}
      </div>
      {error ? (
        <>
          <h1 className="sr-only">Shared document</h1>
          <p className="form-error">{error}</p>
        </>
      ) : !data ? (
        <div className="skel-loading-block">
          <h1 className="sr-only">Shared document</h1><div className="skel skel-text" style={{ width: "45%" }} /><div className="skel skel-text" style={{ width: "80%" }} /></div>
      ) : (
        <>
          {data.kind === "snapshot" ? (
            <SnapshotDocument projectName={data.project.name} snapshot={data.snapshot} dateLabel={dateLabel} momentZone={data.ownerTimezone} />
          ) : data.kind === "raci" ? (
            <RaciDocument projectName={data.project.name} rows={data.rows} people={data.people} assignments={data.assignments} dateLabel={dateLabel} />
          ) : (
            <RiskDocument projectName={data.project.name} risks={data.risks} dateLabel={dateLabel} />
          )}
          <p className="muted no-print" style={{ marginTop: 24, fontSize: 12 }}>
            This is a read-only view shared by the project owner. Built with Tasketra.
          </p>
          {/* v174: a recipient who is also a member gets a way back into
              the app (the shared payload carries no project id, so the
              door is the Projects list). Signed-out recipients see no
              change. */}
          {user && (
            <p className="no-print" style={{ marginTop: 12 }}>
              <Link className="btn btn-ghost" to="/app/projects">Open in Tasketra</Link>
            </p>
          )}
        </>
      )}
    </main>
  );
}
