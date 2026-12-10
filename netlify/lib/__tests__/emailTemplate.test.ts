import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { brandedEmailHtml, emailLogoUrl } from "../emailTemplate.ts";

// v224: the branded shell every user-facing email renders into. Pins the
// mock Kk approved: hosted Level mark + serif wordmark header, serif
// headline, ONE lime button for the action link, fallback line, footer.
describe("brandedEmailHtml", () => {
  beforeAll(() => {
    process.env.SITE_URL = "https://app.tasketra.com";
  });
  afterAll(() => {
    delete process.env.SITE_URL;
  });

  it("hosts the Level mark on the app domain and keeps the wordmark as text", () => {
    expect(emailLogoUrl()).toBe("https://app.tasketra.com/email-logo.png");
    const html = brandedEmailHtml({ headline: "Confirm your email", intro: ["Hello."] });
    expect(html).toContain('<img src="https://app.tasketra.com/email-logo.png"');
    expect(html).toContain('alt="Tasketra"');
    // The brand name is real text beside the image, so it survives
    // image blocking in the inbox.
    expect(html).toContain(">tasketra</span>");
  });

  it("renders the action link as the one lime button, with the raw link as fallback", () => {
    const url = "https://app.tasketra.com/verify-email?token=abc123";
    const html = brandedEmailHtml({
      headline: "Confirm your email",
      intro: ["Confirm your email address to finish setting up your Tasketra account:"],
      cta: { label: "Confirm my email", url },
      outro: ["This link works for 24 hours."],
    });
    expect(html).toContain(`<a href="${url}"`);
    expect(html).toContain("Confirm my email");
    expect(html).toContain('bgcolor="#CFEA46"');
    // Exactly one button in the whole email.
    expect(html.match(/bgcolor="#CFEA46"/g)).toHaveLength(1);
    expect(html).toContain("Button not working? Paste this link into your browser:");
    expect(html).toContain("This link works for 24 hours.");
  });

  it("carries the quiet footer", () => {
    const html = brandedEmailHtml({ headline: "Anything", intro: ["Body."] });
    expect(html).toContain("Tasketra — Your whole project. One place.");
    expect(html).toContain('<a href="https://tasketra.com"');
  });

  it("no action link, no button (trial-ending / failed-payment shape)", () => {
    const html = brandedEmailHtml({
      headline: "Your Tasketra trial ends soon",
      intro: ["Your free trial ends soon."],
    });
    expect(html).not.toContain('bgcolor="#CFEA46"');
    expect(html).not.toContain("Button not working?");
    expect(html).toContain("Your free trial ends soon.");
  });

  it("linkifies a bare URL inside a paragraph (the billing link in billing emails)", () => {
    const html = brandedEmailHtml({
      headline: "Payment",
      intro: ["To fix it, update your card here: https://app.tasketra.com/app/billing"],
    });
    expect(html).toContain('<a href="https://app.tasketra.com/app/billing"');
  });

  it("escapes user-shaped content instead of injecting it as markup", () => {
    const html = brandedEmailHtml({
      headline: 'Decision <b>response</b>',
      intro: [`Ann responded "Yes" to "<script>alert(1)</script>".`],
    });
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;b&gt;response&lt;/b&gt;");
    expect(html).toContain("Ann responded &quot;Yes&quot;");
  });

  it("v256: a stop link shows as a short Unsubscribe link in the footer, never the long address", () => {
    const url = "https://app.tasketra.com/api/news-unsubscribe?token=" + "a".repeat(48);
    const html = brandedEmailHtml({ headline: "Hi", intro: ["Hello"], stopUrl: url });
    expect(html).toContain(`<a href="${url}" style="color:#5C7020;">Unsubscribe</a>`);
    expect(html).toContain("Don't want check-ins and news from Tasketra?");
    expect(html.replace(/href="[^"]*"/g, "")).not.toContain("a".repeat(48));
    // No stop link asked for: no footer line.
    expect(brandedEmailHtml({ headline: "Hi" })).not.toContain("Unsubscribe");
  });
});
