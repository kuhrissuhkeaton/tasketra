import type { ReactNode } from "react";

/**
 * v184 (redesign Phase 1, token sheet §4): the tabs + search row -- layer
 * 4 of the frame. Segmented tabs are the views of ONE list (All / No owner
 * / Blocked / Done), never duplicated lists; search and a filter button
 * sit on the same row. Counts inside the tabs are list SIZES, so they stay
 * neutral grey -- the red CountBadge is only for needs-a-look counts.
 */
export type TabsSearchTab = {
  id: string;
  label: string;
  /** List size for this view; rendered neutral, never as a red badge. */
  count?: number;
};

export function TabsSearchRow({
  tabs,
  activeId,
  onTab,
  tabsLabel,
  searchValue,
  onSearch,
  searchPlaceholder,
  searchLabel,
  actions,
}: {
  tabs: TabsSearchTab[];
  activeId: string;
  onTab: (id: string) => void;
  /** Accessible name for the tab list, e.g. "Task views". */
  tabsLabel: string;
  searchValue?: string;
  onSearch?: (value: string) => void;
  searchPlaceholder?: string;
  searchLabel?: string;
  /** Filter button / extra controls, rendered at the row's right end. */
  actions?: ReactNode;
}) {
  return (
    <div className="tabs-search-row">
      <div className="tabs-search-tabs" role="tablist" aria-label={tabsLabel}>
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={active ? "tabs-search-tab active" : "tabs-search-tab"}
              onClick={() => onTab(tab.id)}
            >
              {tab.label}
              {typeof tab.count === "number" && (
                <span className="tabs-search-count">{tab.count}</span>
              )}
            </button>
          );
        })}
      </div>
      <div className="tabs-search-controls">
        {onSearch && (
          <input
            type="search"
            className="tabs-search-input"
            value={searchValue ?? ""}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchLabel ?? searchPlaceholder ?? "Search"}
          />
        )}
        {actions}
      </div>
    </div>
  );
}
