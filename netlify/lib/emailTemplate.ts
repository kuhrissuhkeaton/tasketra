// The one branded shell for every user-facing email Tasketra sends
// (v224, design approved by Kk 2026-12-07 from the mock at
// ~/workspace/tasketra/preview-email-template.html): cream page, white
// card, the Level mark + serif wordmark header, a serif headline, body
// paragraphs, at most ONE lime pill button (the email's action link),
// a fallback line under the button, and a quiet footer.
//
// Email-client reality governs the engineering: table layout, inline
// styles, ~600px wide, and the Level mark is a HOSTED image (major
// clients block inline SVG) -- public/email-logo.png, derived from the
// brand folder's tasketra-glyph-on-light.png (the ink-tone Level glyph,
// cropped to its bounds; never redrawn). The wordmark is styled text
// beside the image, so the brand name still shows with images blocked.
//
// The plain-text part is NOT built here: each sender keeps composing
// its exact text as before (v221 audited that wording), and passes the
// matching HTML from this helper as sendEmail's optional html part.

import { getSiteUrl } from "./env.ts";

const INK = "#1C2415";
const BODY = "#2A3320";
const MUTED = "#5A6353";
const FAINT = "#8A917E";
const LIME = "#CFEA46";
const CREAM = "#F7F3E8";
const BORDER = "#E3DCC8";
const LINK = "#5C7020";
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "-apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** Absolute URL of the hosted Level mark (served from the app's public/). */
export function emailLogoUrl(): string {
  return `${getSiteUrl()}/email-logo.png`;
}

export interface BrandedEmailOptions {
  /** Serif headline under the brand header. */
  headline: string;
  /** Paragraphs before the button (plain text; bare URLs are linkified). */
  intro?: string[];
  /** The email's one action link, rendered as the lime pill button. */
  cta?: { label: string; url: string };
  /** Paragraphs after the button / fallback line. */
  outro?: string[];
  /** v256: the person's one-click stop link, shown as a short "Unsubscribe"
   *  link in the footer instead of the long address. */
  stopUrl?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Escapes a plain-text paragraph and linkifies any bare http(s) URL in it. */
function paragraphHtml(text: string): string {
  const escaped = escapeHtml(text);
  const linked = escaped.replace(
    /(https?:\/\/[^\s<]+)/g,
    (url) => `<a href="${url}" style="color:${LINK};word-break:break-all;">${url}</a>`
  );
  return `<p style="margin:0 0 14px;font-family:${SANS};font-size:15px;line-height:1.55;color:${BODY};">${linked.replace(/\n/g, "<br>")}</p>`;
}

function buttonHtml(cta: { label: string; url: string }): string {
  const href = escapeHtml(cta.url);
  return [
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 14px;">`,
    `<tr><td align="center" bgcolor="${LIME}" style="border-radius:999px;">`,
    `<a href="${href}" style="display:inline-block;padding:13px 30px;font-family:${SANS};font-size:15px;font-weight:700;color:${INK};text-decoration:none;">${escapeHtml(cta.label)}</a>`,
    `</td></tr></table>`,
    `<p style="margin:0 0 14px;font-family:${SANS};font-size:13px;line-height:1.5;color:${MUTED};">Button not working? Paste this link into your browser:<br><a href="${href}" style="color:${LINK};word-break:break-all;">${href}</a></p>`,
  ].join("");
}

/** Renders the branded HTML part for a user-facing email. */
export function brandedEmailHtml(opts: BrandedEmailOptions): string {
  const body: string[] = [];
  for (const p of opts.intro ?? []) body.push(paragraphHtml(p));
  if (opts.cta) body.push(buttonHtml(opts.cta));
  for (const p of opts.outro ?? []) body.push(paragraphHtml(p));

  return [
    `<!DOCTYPE html>`,
    `<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">`,
    `<title>${escapeHtml(opts.headline)}</title></head>`,
    `<body style="margin:0;padding:0;background-color:${CREAM};">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${CREAM};">`,
    `<tr><td align="center" style="padding:32px 16px;">`,
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:100%;background-color:#ffffff;border:1px solid ${BORDER};border-radius:14px;">`,
    `<tr><td style="padding:34px 36px 26px;">`,
    // Header: hosted Level mark + serif wordmark text (the text carries
    // the brand when images are blocked; the img alt backs it up).
    `<table role="presentation" cellpadding="0" cellspacing="0"><tr>`,
    `<td style="padding-right:10px;vertical-align:middle;"><img src="${emailLogoUrl()}" width="64" height="24" alt="Tasketra" style="display:block;border:0;"></td>`,
    `<td style="vertical-align:middle;"><span style="font-family:${SERIF};font-size:24px;font-weight:700;letter-spacing:-0.01em;color:${INK};">tasketra</span></td>`,
    `</tr></table>`,
    `<h1 style="margin:22px 0 10px;font-family:${SERIF};font-size:21px;font-weight:700;color:${INK};">${escapeHtml(opts.headline)}</h1>`,
    body.join(""),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid ${BORDER};padding-top:14px;">`,
    opts.stopUrl
      ? `<p style="margin:0 0 10px;font-family:${SANS};font-size:12px;line-height:1.55;color:${FAINT};">Don't want check-ins and news from Tasketra? <a href="${escapeHtml(opts.stopUrl)}" style="color:${LINK};">Unsubscribe</a>. You can also turn them off in Tasketra under Settings, Notifications.</p>`
      : "",
    `<p style="margin:0;font-family:${SANS};font-size:12px;line-height:1.55;color:${FAINT};">Tasketra — Your whole project. One place.<br><a href="https://tasketra.com" style="color:${FAINT};">tasketra.com</a></p>`,
    `</td></tr></table>`,
    `</td></tr></table>`,
    `</td></tr></table>`,
    `</body></html>`,
  ].join("");
}
