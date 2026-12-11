import { Link, useLocation } from "react-router-dom";
import { activeNav, HOME_PATH } from "../nav";

/** A screen from the mockups that is not built in the new app yet. Honest, with one way forward. */
export default function Coming() {
  const { pathname } = useLocation();
  const item = activeNav(pathname);
  const title = item?.label ?? "This page";
  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb">{title}</p>
          <h1 className="nx-h1">{title}</h1>
        </div>
      </div>
      <section className="nx-card nx-empty">
        <p className="nx-empty-title">This screen is being built</p>
        <p>It is part of the new Tasketra and arrives in a coming update. Your data is safe and unchanged.</p>
        <Link to={HOME_PATH} className="nx-btn nx-btn-outline">Back to Home</Link>
      </section>
    </>
  );
}
