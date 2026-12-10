import type { ReactNode } from "react";
import { useRootAttrs } from "./appearance";
import "./next.css";

/** The frame for the printable and shared documents (the risk, RACI,
 *  stakeholder and snapshot prints, and the public share, decision and
 *  roadmap links). The documents keep their own layout; the frame gives
 *  them the new design's type, colours and cards, light or dark. */
export function DocFrame({ children }: { children: ReactNode }) {
  const rootAttrs = useRootAttrs();
  return <div className="nx nx-doc" {...rootAttrs}>{children}</div>;
}
