import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { PageHeader } from "../components/ui";
import { LayerGroup } from "../components/Layered";
import type { ChangeEntry } from "../lib/whatsNewData";
import { AppSidebar } from "../components/AppSidebar";
import { ContentSheet } from "../components/ContentSheet";
import { CHANGES } from "../lib/whatsNewData";
import { useDocumentTitle } from "../lib/documentTitle";

export default function WhatsNew() {
  useDocumentTitle("What's new");
  const { hash } = useLocation();
  // v151 (Part E2): the entries this visit just marked seen (stored by the
  // notification bell on arrival) keep a "New" pill for the visit, so
  // following a bell entry lands on a page that shows what was new.
  const [justSeen] = useState<ReadonlySet<string>>(() => {
    try {
      const raw = sessionStorage.getItem("tasketra.whatsNewJustSeen");
      return new Set<string>(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set<string>();
    }
  });

  // Bell entries deep-link to their section (#v151); scroll it into view.
  useEffect(() => {
    if (!hash) return;
    document.querySelector(hash)?.scrollIntoView({ block: "start" });
  }, [hash]);

  // v202 (collapse pattern, Wren Dec 3): the last 30 days stay open;
  // everything older folds into one "Older updates" section whose
  // header still carries the count. A deep link (or a just-seen pill)
  // pointing at an older entry opens the fold by default so the
  // anchor exists.
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const cutoff = startOfToday.getTime() - 29 * 24 * 60 * 60 * 1000;
  const isRecent = (c: ChangeEntry) => new Date(c.date).getTime() >= cutoff;
  const recent = CHANGES.filter(isRecent);
  const older = CHANGES.filter((c) => !isRecent(c));
  const olderHasTarget = older.some((c) => `#${c.version}` === hash || justSeen.has(c.version));

  const entryCard = (c: ChangeEntry) => (
    <section className="tw-card whats-new-entry" key={c.version} id={c.version}>
      <div className="whats-new-meta">
        <span className="pill pill-navy">{c.version}</span>
        {justSeen.has(c.version) && <span className="pill pill-gold">New</span>}
        <span className="muted">{c.date}</span>
      </div>
      <h2 className="heading-sm">{c.title}</h2>
      <p className="muted">{c.body}</p>
    </section>
  );

  return (
    <div className="project-shell">
      <AppSidebar />
      <main id="main-content" className="project-main">
        <ContentSheet>
        <PageHeader
          title="What's new"
          subtitle="Tasketra is in beta and shipping regularly. If something you rely on isn't here yet, use the Feedback link in the sidebar to let us know."
        />

        <div className="whats-new-list">
          {recent.map(entryCard)}
        </div>

        {older.length > 0 && (
          <LayerGroup id="whatsnew-older" title="Older updates" count={older.length} attention={older.length} defaultOpen={olderHasTarget}>
            <div className="whats-new-list">
              {older.map(entryCard)}
            </div>
          </LayerGroup>
        )}
        </ContentSheet>
      </main>
    </div>
  );
}
