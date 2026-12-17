import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Project } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useDocumentTitle } from "../../lib/documentTitle";
import { NEXT_BASE } from "../nav";
import { ProjectTabs } from "../ProjectTabs";
import { LoadError, Loading } from "../states";
import { ChangeRequests } from "./ChangeRequests";

export default function ProjectChanges() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const [project, setProject] = useState<Project | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useDocumentTitle(project ? `Change requests · ${project.name}` : "Change requests");

  useEffect(() => {
    let active = true;
    setFailed(false);
    setProject(null);
    api.getProject(id).then(({ project: result }) => { if (active) setProject(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [id, retry]);

  if (failed) return <LoadError what="this project" onRetry={() => setRetry((count) => count + 1)} />;
  if (!project) return <Loading label="Loading change requests" />;

  const base = `${NEXT_BASE}/projects/${id}`;
  const canReview = user?.plan !== "paused" && !project.closed_at;
  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={base}>{project.name}</Link> / <Link to={`${base}/risks`}>Risks and decisions</Link></p>
          <h1 className="nx-h1">Change requests</h1>
          <p className="nx-lede">Proposals, schedule and budget impacts, and approval decisions.</p>
        </div>
      </div>
      <ProjectTabs projectId={id} />
      <section className="nx-card" aria-label="Change request register">
        <ChangeRequests key={id} projectId={id} canReview={canReview} canEdit={canReview && project.can_manage === true} />
      </section>
    </>
  );
}
