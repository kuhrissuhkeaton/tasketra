/**
 * PencilIcon — the standard edit glyph (v208).
 *
 * Replaces the word Edit / Change / Assign on the small field-action buttons
 * across the app. The button keeps its words in its aria-label and title
 * (hover tooltip), so the action is still named for screen readers and on
 * hover; only the visible affordance becomes the standard pencil.
 */
export function PencilIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
      <path d="m15 5 4 4" />
    </svg>
  );
}
