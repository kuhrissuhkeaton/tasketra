// @vitest-environment jsdom
//
// v244: classic addresses forward to the new design, a one-time note says
// why the page looks different, Help lists where things moved, and the
// Pro-trial step still runs when the sign-in lands in the new design.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { User } from "../lib/api";

const auth = vi.hoisted(() => ({ user: null as User | null }));
vi.mock("../lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user, loading: false, sessionExpired: false, refresh: async () => {}, logout: async () => {} }),
  AuthProvider: ({ children }: { children: unknown }) => children,
}));

const mocks = { submitFeedback: vi.fn() };
vi.mock("../lib/api", () => ({
  api: new Proxy({}, { get: (_t, k: string) => (...a: unknown[]) => (mocks as any)[k](...a) }),
}));

import { ToNext, ProjectRoute } from "../App";
import { TrialIntentRedirect } from "../components/TrialIntentRedirect";
import { rememberTrialIntent } from "../lib/trialIntent";
import { newProjectHref } from "../next/project";
import { MovedNotice, useMovedNotice } from "../next/Shell";
import Help from "../next/pages/Help";
import { HELP_QUESTIONS, WHERE_MOVED } from "../next/help";
import { ToastProvider } from "../next/Toast";

let container: HTMLDivElement;
let root: Root;
beforeAll(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; });
beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  auth.user = { id: "u1", email: "me@gmail.com", emailVerified: true, plan: "active" } as User;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

const Where = () => {
  const l = useLocation();
  return <span data-where>{l.pathname + l.search}|{(l.state as any)?.nxMoved ? "moved" : "plain"}</span>;
};
const where = () => container.querySelector("[data-where]")?.textContent ?? "";

// A fresh root each time: MemoryRouter keeps its history across re-renders.
function freshRoot() { act(() => root.unmount()); root = createRoot(container); }

async function renderAt(path: string, routes: React.ReactNode) {
  freshRoot();
  await act(async () => {
    root.render(<MemoryRouter initialEntries={[path]}><Routes>{routes}<Route path="/next/*" element={<Where />} /></Routes></MemoryRouter>);
  });
  await flush();
}

describe("newProjectHref", () => {
  it("maps classic project areas that have a new home", () => {
    expect(newProjectHref("p1")).toBe("/next/projects/p1");
    expect(newProjectHref("p1", "decisions")).toBe("/next/projects/p1/risks?show=decisions");
    expect(newProjectHref("p1", "roadmap")).toBe("/next/projects/p1/timeline");
    expect(newProjectHref("p1", "quality")).toBe("/next/projects/p1/older");
  });
  it("opens a highlighted task directly", () => {
    expect(newProjectHref("p1", "tasks", "t9")).toBe("/next/projects/p1/tasks/t9");
    expect(newProjectHref("p1", "tasks")).toBe("/next/projects/p1/tasks");
  });
  it("v251: every classic project area now has a new home, the old settings tab included", () => {
    expect(newProjectHref("p1", "team")).toBe("/next/projects/p1/team");
    expect(newProjectHref("p1", "not-an-area")).toBeNull();
    expect(newProjectHref("", "home")).toBeNull();
  });
});

describe("classic addresses", () => {
  it("forward to the new design and carry the moved flag", async () => {
    await renderAt("/app", <Route path="/app" element={<ToNext to="" />} />);
    expect(where()).toBe("/next|moved");
    await renderAt("/app/account", <Route path="/app/account" element={<ToNext to="/settings" />} />);
    expect(where()).toBe("/next/settings|moved");
  });

  it("forward a project link from an email to the same area", async () => {
    await renderAt("/app/projects/p1?tab=decisions", <Route path="/app/projects/:id" element={<ProjectRoute />} />);
    expect(where()).toBe("/next/projects/p1/risks?show=decisions|moved");
    await renderAt("/app/projects/p1?tab=home", <Route path="/app/projects/:id" element={<ProjectRoute />} />);
    expect(where()).toBe("/next/projects/p1|moved");
    await renderAt("/app/projects/p1?tab=team", <Route path="/app/projects/:id" element={<ProjectRoute />} />);
    expect(where()).toBe("/next/projects/p1/team|moved");
  });

  it("cleanup 2: an old link with a tab the new design does not know opens the project's Overview", async () => {
    await renderAt("/app/projects/p1?tab=not-an-area", <Route path="/app/projects/:id" element={<ProjectRoute />} />);
    expect(where()).toBe("/next/projects/p1|moved");
    await renderAt("/app/projects/p1?tab=decisions&highlight=d1", <Route path="/app/projects/:id" element={<ProjectRoute />} />);
    expect(where()).toBe("/next/projects/p1/risks?show=decisions|moved");
  });
});

function NoteHarness() {
  const { state } = useLocation();
  const moved = useMovedNotice((state as any)?.nxMoved === true);
  return moved.show ? <MovedNotice onDone={moved.dismiss} /> : <p>no note</p>;
}

async function renderNote(state: unknown) {
  freshRoot();
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[{ pathname: "/next", state }]}>
        <Routes><Route path="/next/*" element={<NoteHarness />} /></Routes>
      </MemoryRouter>,
    );
  });
  await flush();
}

describe("the welcome note", () => {
  it("shows when someone arrives from a classic address, in plain words with labeled buttons", async () => {
    await renderNote({ nxMoved: true });
    const note = container.querySelector("section.nx-moved")!;
    expect(note.getAttribute("role")).toBe("status");
    expect(note.textContent).toContain("Tasketra has a new look");
    expect(note.textContent).toContain("Your projects and work are all here");
    expect(container.querySelector("a")!.textContent).toBe("See what moved");
    expect(container.querySelector("a")!.getAttribute("href")).toBe("/next/help#nx-help-moved");
    expect(container.querySelector("button")!.textContent).toBe("Got it");
  });

  it("does not show for someone who opened the new design directly", async () => {
    await renderNote(null);
    expect(container.querySelector(".nx-moved")).toBeNull();
  });

  it("stays across pages until closed, then never shows again on this device", async () => {
    await renderNote({ nxMoved: true });
    await renderNote(null);
    expect(container.querySelector(".nx-moved")).not.toBeNull();
    await act(async () => { container.querySelector("button")!.click(); });
    expect(container.querySelector(".nx-moved")).toBeNull();
    await renderNote({ nxMoved: true });
    expect(container.querySelector(".nx-moved")).toBeNull();
  });
});

describe("Help", () => {
  async function renderHelp() {
    await act(async () => {
      root.render(<MemoryRouter initialEntries={["/next/help"]}><ToastProvider><Help /></ToastProvider></MemoryRouter>);
    });
    await flush();
  }

  it("lists where things moved, with an Open link for each", async () => {
    await renderHelp();
    const card = container.querySelector("#nx-help-moved")!;
    expect(card.querySelector("h2")!.textContent).toBe("Where things moved");
    expect(card.textContent).toContain("Account is now Settings");
    const links = card.querySelectorAll("a");
    expect(links.length).toBe(WHERE_MOVED.length);
    links.forEach((a) => expect(a.getAttribute("aria-label")).toMatch(/^Open /));
  });

  it("no longer offers the classic app", async () => {
    await renderHelp();
    expect(container.textContent).not.toContain("Open the classic app");
    expect(container.querySelector('a[href="/app"]')).toBeNull();
    expect(HELP_QUESTIONS.some((q) => /classic app/i.test(q.q))).toBe(false);
  });
});

describe("Pro trial step in the new design", () => {
  it("does not bounce someone who is already on the new Billing page", async () => {
    auth.user = { id: "u1", email: "me@gmail.com", emailVerified: true, plan: "free" } as User;
    rememberTrialIntent("me@gmail.com");
    await renderAt("/next/billing", <Route path="/next/billing" element={<><TrialIntentRedirect /><Where /></>} />);
    expect(where()).toBe("/next/billing|plain");
  });

  it("still sends a new Pro signup on to Billing from the new home", async () => {
    auth.user = { id: "u1", email: "me@gmail.com", emailVerified: true, plan: "free" } as User;
    rememberTrialIntent("me@gmail.com");
    await renderAt("/next", <>
      <Route path="/next" element={<><TrialIntentRedirect /><p>home</p></>} />
      <Route path="/app/billing" element={<ToNext to="/billing" />} />
    </>);
    expect(where()).toBe("/next/billing|moved");
  });
});
