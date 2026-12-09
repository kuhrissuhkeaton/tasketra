import { Link, useParams } from "react-router-dom";
import { useDocumentTitle } from "../../lib/documentTitle";
import { GUIDES, guideBySlug } from "../guides";
import { NEXT_BASE } from "../nav";

/** One guide from Help, with where its subject lives and the other guides one tap away. */
export default function Guide() {
  const { slug } = useParams();
  const guide = guideBySlug(slug);
  useDocumentTitle(guide ? `${guide.title} · Help` : "Guides · Help");

  if (!guide) {
    return (
      <>
        <div className="nx-page-head">
          <div>
            <p className="nx-crumb"><Link to={`${NEXT_BASE}/help`}>Help</Link></p>
            <h1 className="nx-h1">We couldn't find that guide</h1>
            <p className="nx-lede">It may have moved. All the guides are listed in Help.</p>
          </div>
        </div>
        <Link className="nx-btn nx-btn-outline" to={`${NEXT_BASE}/help#nx-help-guides`}>See all guides</Link>
      </>
    );
  }

  const others = GUIDES.filter((g) => g.slug !== guide.slug);
  return (
    <>
      <div className="nx-page-head">
        <div>
          <p className="nx-crumb"><Link to={`${NEXT_BASE}/help#nx-help-guides`}>Help · Guides</Link></p>
          <h1 className="nx-h1">{guide.title}</h1>
          <p className="nx-lede">{guide.blurb}</p>
        </div>
      </div>
      <div className="nx-guide">
        <article className="nx-card nx-card-pad nx-guide-body">
          {guide.body.map((p) => <p key={p.slice(0, 40)}>{p}</p>)}
        </article>
        <section className="nx-card nx-card-pad" aria-labelledby="nx-guide-where">
          <h2 className="nx-settings-title" id="nx-guide-where">Where to find it</h2>
          <p>{guide.where}</p>
          <Link className="nx-btn nx-btn-outline" to={guide.to}>{guide.action}</Link>
        </section>
        <nav className="nx-card nx-card-pad" aria-labelledby="nx-guide-more">
          <h2 className="nx-settings-title" id="nx-guide-more">More guides</h2>
          <ul className="nx-guide-list">
            {others.map((g) => <li key={g.slug}><Link to={`${NEXT_BASE}/help/guides/${g.slug}`}>{g.title}</Link></li>)}
          </ul>
        </nav>
      </div>
    </>
  );
}
