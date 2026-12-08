import { Link } from "react-router-dom";

/** The spirit-level mark: a pill with tick marks and a lime bubble, as drawn in the mockups. */
export function LogoMark({ size = 20 }: { size?: number }) {
  const w = (46 / 20) * size;
  return (
    <svg width={w} height={size} viewBox="0 0 46 20" fill="none" aria-hidden="true" style={{ flex: "none" }}>
      <rect x="1.2" y="1.2" width="43.6" height="17.6" rx="8.8" stroke="currentColor" strokeWidth="2.4" />
      <path d="M9 7v6M37 7v6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <ellipse cx="23" cy="10" rx="5.2" ry="4.2" fill="#C8E63C" />
    </svg>
  );
}

/** Mark plus the "tasketra" wordmark. With `to`, it is a link home. */
export function Logo({ large = false, to }: { large?: boolean; to?: string }) {
  const body = (
    <>
      <LogoMark size={large ? 34 : 20} />
      <span className="nx-logo-word">tasketra</span>
    </>
  );
  const cls = `nx-logo${large ? " nx-logo-lg" : ""}`;
  if (to) return <Link to={to} className={cls} aria-label="Tasketra home">{body}</Link>;
  return <span className={cls} role="img" aria-label="Tasketra">{body}</span>;
}
