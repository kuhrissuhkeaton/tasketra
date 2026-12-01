import type { ReactNode } from "react";

/**
 * v184 (redesign Phase 1, token sheet §4): the content sheet -- layer 3 of
 * the frame. Every screen's work sits on one --card surface with a 1px
 * --border edge and the 20px sheet radius, on the --page background.
 * Screens opt in as their phase arrives (Today in Phase 2, Overview in
 * Phase 3, Tasks in Phase 4); this phase builds the shell and the frame
 * renders it around nothing yet -- existing screens keep their own layout
 * inside the frame until their phase moves them onto the sheet.
 */
export function ContentSheet({
  children,
  className,
  labelledBy,
}: {
  children: ReactNode;
  className?: string;
  labelledBy?: string;
}) {
  return (
    <div
      className={className ? `content-sheet ${className}` : "content-sheet"}
      aria-labelledby={labelledBy}
    >
      {children}
    </div>
  );
}
