// @vitest-environment jsdom
//
// v172 Learn: the article data every surface links to, the article
// page (?article=<slug>) with its In-your-project card, and the hub's
// guide shelves. v203 adds the Getting started path (Continue card,
// in-place lessons, check-yourself questions, per-device progress).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, Routes, Route } from "react-router-dom";

const m = vi.hoisted(() => ({ listProjects: vi.fn() }));
vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, api: { ...actual.api, ...m } };
});
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({
    user: { id: "u1", email: "owner@example.com", tour_completed_at: "2026-01-01T00:00:00Z", display_name: "Owner" },
    loading: false,
    refresh: async () => {},
    logout: async () => {},
  }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

import Resources from "../pages/Resources";
import { ConfirmProvider } from "../components/ConfirmDialog";
import { LEARN_ARTICLES, articleBySlug, pathArticles } from "../lib/learnArticles";

let host: HTMLDivElement;
let root: Root;

async function mount(path: string) {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <ConfirmProvider>
          <Routes>
            <Route path="/app/resources" element={<Resources />} />
          </Routes>
        </ConfirmProvider>
      </MemoryRouter>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

beforeEach(() => {
  localStorage.clear();
  m.listProjects.mockReset();
  m.listProjects.mockResolvedValue({ projects: [{ id: "p1", name: "Clinic" }] });
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  (window.HTMLElement.prototype as any).scrollIntoView = () => {};
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
});

describe("Learn articles data", () => {
  it("covers every slug the app's surfaces link to, with real bodies", () => {
    const expected = [
      "risks", "issues", "assumptions", "dependencies", "quality", "compliance",
      "budget", "vendors", "documents", "stakeholders", "decisions", "meetings",
      "comms", "change-requests", "lessons", "okrs",
    ];
    expect(LEARN_ARTICLES.map((a) => a.slug).sort()).toEqual([...expected].sort());
    expect(new Set(LEARN_ARTICLES.map((a) => a.slug)).size).toBe(LEARN_ARTICLES.length);
    for (const a of LEARN_ARTICLES) {
      expect(a.body.length, a.slug).toBeGreaterThanOrEqual(2);
      expect(a.tab, a.slug).toBeTruthy();
      expect(articleBySlug(a.slug)?.title).toBe(a.title);
    }
    expect(articleBySlug("nope")).toBeNull();
    for (const a of LEARN_ARTICLES) expect(a.family, a.slug).toBeTruthy();
  });

  it("the Getting started path is five quizzed guides in order", () => {
    const path = pathArticles();
    expect(path.map((a) => a.slug)).toEqual(["stakeholders", "risks", "decisions", "meetings", "lessons"]);
    for (const a of path) {
      expect(a.quiz, a.slug).toBeTruthy();
      expect(a.quiz!.options.length).toBeGreaterThanOrEqual(3);
      expect(a.quiz!.options[a.quiz!.answer]).toBeTruthy();
      expect(a.quiz!.why.length).toBeGreaterThan(10);
    }
  });
});

describe("Learn article page", () => {
  it("renders the article with its In-your-project card", async () => {
    await mount("/app/resources?article=risks");
    expect(host.textContent).toContain("How risks work");
    expect(host.textContent).toContain("written down before it does");
    expect(host.textContent).toContain("In your project");
    const link = [...host.querySelectorAll("a")].find((a) => a.textContent === "Open Risks") as HTMLAnchorElement;
    expect(link).toBeTruthy();
    expect(link.getAttribute("href")).toBe("/app/projects/p1?tab=risks");
    // The hub doors are not on the article page.
    expect(host.querySelector(".hub-doors")).toBeNull();
  });

  it("an unknown slug falls back to the hub", async () => {
    await mount("/app/resources?article=nope");
    expect(host.querySelector(".hub-doors")).not.toBeNull();
    expect(host.textContent).toContain("Getting started");
  });

  it("the hub carries the guide shelves and the Getting started path", async () => {
    await mount("/app/resources");
    expect(host.querySelector("#guides")).not.toBeNull();
    expect(host.querySelector("#register-guides")).not.toBeNull();
    expect(host.querySelector(".learn-continue")).not.toBeNull();
    expect(host.querySelector(".learn-vial")).not.toBeNull();
    expect([...host.querySelectorAll(".hub-door-title")].map((x) => x.textContent)).toEqual(["Start", "Learn", "Reference"]);
  });
});

describe("Getting started path (v203)", () => {
  function lessonHead(slug: string) {
    return host.querySelector<HTMLButtonElement>(`#lesson-${slug} .learn-lesson-head`)!;
  }
  async function click(el: HTMLElement) {
    await act(async () => {
      el.click();
    });
  }

  it("renders five numbered lessons with family chips and a 0-of-5 Continue card", async () => {
    await mount("/app/resources");
    const heads = [...host.querySelectorAll(".learn-lesson-head")];
    expect(heads.length).toBe(5);
    expect(heads[0].textContent).toContain("How stakeholders work");
    expect(heads[0].textContent).toContain("People");
    expect(heads[1].textContent).toContain("Track");
    expect(host.querySelector(".learn-continue")!.textContent).toContain("0 of 5");
    expect(host.querySelector(".learn-continue")!.textContent).toContain("How stakeholders work");
  });

  it("a lesson expands in place with its body, a Try it link, and its question", async () => {
    await mount("/app/resources");
    await click(lessonHead("risks"));
    const body = host.querySelector("#lesson-risks .learn-lesson-body")!;
    expect(body.textContent).toContain("written down before it does");
    expect(body.textContent).toContain("Check yourself:");
    const tryIt = [...body.querySelectorAll("a")].find((a) => a.textContent?.includes("Try it")) as HTMLAnchorElement;
    expect(tryIt.getAttribute("href")).toBe("/app/projects/p1?tab=risks");
  });

  it("a wrong answer does not complete the lesson; the right one does and persists", async () => {
    await mount("/app/resources");
    await click(lessonHead("risks"));
    const opts = () => [...host.querySelectorAll<HTMLButtonElement>("#lesson-risks .learn-quiz-opt")];
    await click(opts()[0]); // wrong
    expect(host.querySelector("#lesson-risks .learn-quiz-feedback")!.textContent).toContain("Not quite.");
    expect(host.querySelector(".learn-continue")!.textContent).toContain("0 of 5");
    await click(opts()[1]); // right
    expect(host.querySelector("#lesson-risks .learn-quiz-feedback")!.textContent).toContain("Right.");
    expect(host.querySelector(".learn-continue")!.textContent).toContain("1 of 5");
    expect(JSON.parse(localStorage.getItem("tasketra:learn:done")!)).toEqual(["risks"]);
    expect(lessonHead("risks").textContent).toContain("Done");
  });

  it("Continue opens the next unfinished lesson", async () => {
    localStorage.setItem("tasketra:learn:done", JSON.stringify(["stakeholders"]));
    await mount("/app/resources");
    expect(host.querySelector(".learn-continue")!.textContent).toContain("1 of 5");
    const btn = [...host.querySelectorAll<HTMLButtonElement>(".learn-continue button")].find((b) => b.textContent === "Continue")!;
    await click(btn);
    expect(host.querySelector("#lesson-risks .learn-lesson-body")).not.toBeNull();
  });
});
