import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";

// v224: the verification email keeps its v221-audited plain-text part
// byte-for-byte (raw link included) and gains the branded HTML part
// with the same link as its "Confirm my email" button.
const sent = vi.hoisted(() => [] as Array<{ to: string; subject: string; text: string; html?: string }>);
vi.mock("../notify.ts", () => ({
  sendEmail: async (to: string, subject: string, text: string, _replyTo?: string, html?: string) => {
    sent.push({ to, subject, text, html });
    return { sent: true };
  },
}));

import { sendVerificationEmail } from "../emailVerification.ts";

const SAMPLE_LINK = "https://app.tasketra.com/verify-email?token=" + "raw-token-123";

describe("sendVerificationEmail (v224 branded parts)", () => {
  beforeAll(() => {
    process.env.SITE_URL = "https://app.tasketra.com";
  });
  afterAll(() => {
    delete process.env.SITE_URL;
  });
  beforeEach(() => {
    sent.length = 0;
  });

  it("text part: today's wording with the raw link verbatim", async () => {
    const ok = await sendVerificationEmail("new-user@example.com", "raw-token-123");
    expect(ok).toBe(true);
    expect(sent).toHaveLength(1);
    const mail = sent[0];
    expect(mail.to).toBe("new-user@example.com");
    expect(mail.subject).toBe("Confirm your email for Tasketra");
    expect(mail.text).toContain(SAMPLE_LINK);
    expect(mail.text).toContain("Confirm your email address to finish setting up your Tasketra account:");
    expect(mail.text).toContain("This link works for 24 hours.");
    expect(mail.text).toContain("-- The Tasketra team");
    expect(mail.text).not.toContain("Karissa");
  });

  it("html part: branded shell, the same link as the button, logo and footer", async () => {
    await sendVerificationEmail("new-user@example.com", "raw-token-123");
    const html = sent[0].html;
    expect(html).toBeTruthy();
    expect(html).toContain("Confirm your email");
    expect(html).toContain(`<a href="${SAMPLE_LINK}"`);
    expect(html).toContain("Confirm my email");
    expect(html).toContain('<img src="https://app.tasketra.com/email-logo.png"');
    expect(html).toContain("Tasketra — Your whole project. One place.");
    expect(html).toContain("This link works for 24 hours.");
  });
});
