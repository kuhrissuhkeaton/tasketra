import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import qualityHandler from "../quality.mts";
import projectHandler from "../project.mts";
import { db } from "../../lib/db.ts";
import riskHandler from "../risks.mts";
import issueHandler from "../issues.mts";
import budgetHandler from "../budget.mts";

describe("quality", () => {
  beforeAll(async () => {
    await setupTestDb();
  }, 30000);
  afterAll(async () => {
    await teardownTestDb();
  });
  beforeEach(async () => {
    await resetTestDb();
  });

  describe("POST /api/quality", () => {
    it("creates an item with defaults when only title is given", async () => {
      const owner = await createTestUser("q-create@example.com");
      const project = await createTestProject(owner.id);
      const res = await qualityHandler(
        asUser(owner, { method: "POST", url: "https://tasketra.com/api/quality", body: { projectId: project.id, title: "Accessibility pass" } })
      );
      expect(res.status).toBe(201);
      const body = await jsonBody<{ qualityItem: any }>(res);
      expect(body.qualityItem.title).toBe("Accessibility pass");
      expect(body.qualityItem.category).toBe("review");
      expect(body.qualityItem.status).toBe("open");
    });

    it("rejects a missing title", async () => {
      const owner = await createTestUser("q-notitle@example.com");
      const project = await createTestProject(owner.id);
      const res = await qualityHandler(
        asUser(owner, { method: "POST", url: "https://tasketra.com/api/quality", body: { projectId: project.id } })
      );
      expect(res.status).toBe(400);
    });

    it("blocks a stranger from creating an item", async () => {
      const owner = await createTestUser("q-owner@example.com");
      const stranger = await createTestUser("q-stranger@example.com");
      const project = await createTestProject(owner.id);
      const res = await qualityHandler(
        asUser(stranger, { method: "POST", url: "https://tasketra.com/api/quality", body: { projectId: project.id, title: "Snuck in" } })
      );
      expect(res.status).toBe(404);
    });
  });

  describe("GET /api/quality", () => {
    it("lists items, excluding soft-deleted ones", async () => {
      const owner = await createTestUser("q-list@example.com");
      const project = await createTestProject(owner.id);
      const create = await qualityHandler(
        asUser(owner, { method: "POST", url: "https://tasketra.com/api/quality", body: { projectId: project.id, title: "Load test the API", category: "defect" } })
      );
      const { qualityItem } = await jsonBody<{ qualityItem: any }>(create);
      await qualityHandler(asUser(owner, { method: "DELETE", url: `https://tasketra.com/api/quality?id=${qualityItem.id}` }));

      const create2 = await qualityHandler(
        asUser(owner, { method: "POST", url: "https://tasketra.com/api/quality", body: { projectId: project.id, title: "Security review" } })
      );
      await jsonBody(create2);

      const res = await qualityHandler(asUser(owner, { method: "GET", url: `https://tasketra.com/api/quality?projectId=${project.id}` }));
      const body = await jsonBody<{ qualityItems: any[] }>(res);
      expect(body.qualityItems).toHaveLength(1);
      expect(body.qualityItems[0].title).toBe("Security review");
    });
  });

  describe("PATCH /api/quality", () => {
    it("sets resolved_at when status moves to passed or failed", async () => {
      const owner = await createTestUser("q-patch@example.com");
      const project = await createTestProject(owner.id);
      const create = await qualityHandler(
        asUser(owner, { method: "POST", url: "https://tasketra.com/api/quality", body: { projectId: project.id, title: "Load test" } })
      );
      const { qualityItem } = await jsonBody<{ qualityItem: any }>(create);

      const res = await qualityHandler(
        asUser(owner, { method: "PATCH", url: "https://tasketra.com/api/quality", body: { id: qualityItem.id, status: "failed" } })
      );
      const body = await jsonBody<{ qualityItem: any }>(res);
      expect(body.qualityItem.status).toBe("failed");
      expect(body.qualityItem.resolved_at).not.toBeNull();
    });

    it("records failed and passing retests with action snapshots and deduplicates retries", async () => {
      const owner = await createTestUser("q-follow-up@example.com");
      const stranger = await createTestUser("q-follow-up-stranger@example.com");
      const project = await createTestProject(owner.id);
      const url = "https://tasketra.com/api/quality";
      const created = await qualityHandler(asUser(owner, { method: "POST", url, body: { projectId: project.id, title: "Offline sync", status: "failed" } }));
      const { qualityItem } = await jsonBody<{ qualityItem: { id: string } }>(created);
      const patch = (body: object, user = owner) => qualityHandler(asUser(user, { method: "PATCH", url, body: { id: qualityItem.id, ...body } }));
      const failed = { retestId: crypto.randomUUID(), retestResult: "failed", retestNotes: "Two records still missing." };
      expect((await patch(failed)).status).toBe(409);
      expect((await patch({ correctiveAction: "Replay the sync queue" }, stranger)).status).toBe(404);
      expect(await (await patch({ correctiveAction: "Replay the sync queue", correctiveOwner: "Maya" })).json())
        .toMatchObject({ qualityItem: { corrective_action: "Replay the sync queue", corrective_owner: "Maya" } });
      expect((await patch({ status: "passed" })).status).toBe(409);
      expect(await (await patch(failed)).json()).toMatchObject({ qualityItem: { status: "failed" }, retest: { result: "failed", corrective_action: "Replay the sync queue" } });
      await patch({ correctiveAction: "Replace the reconnect handler", correctiveOwner: "Maya" });
      const passed = { retestId: crypto.randomUUID(), retestResult: "passed", retestNotes: "All three records arrived." };
      const successful = await patch(passed);
      expect(successful.status).toBe(201);
      expect(await successful.json()).toMatchObject({ qualityItem: { status: "passed" }, retest: { result: "passed" } });
      expect((await patch(passed)).status).toBe(200);
      expect((await patch({ ...passed, retestId: crypto.randomUUID() })).status).toBe(409);
      const list = await qualityHandler(asUser(owner, { method: "GET", url: `${url}?projectId=${project.id}&editor=1` }));
      expect(await list.json()).toMatchObject({ retests: [
        { result: "passed", corrective_action: "Replace the reconnect handler" },
        { result: "failed", corrective_action: "Replay the sync queue" },
      ] });
    });

    it("blocks project closure on required checks until their retest passes", async () => {
      const owner = await createTestUser("q-closure@example.com");
      const project = await createTestProject(owner.id);
      const url = "https://tasketra.com/api/quality";
      const add = (body: object) => qualityHandler(asUser(owner, { method: "POST", url, body: { projectId: project.id, ...body } }));
      const created = await add({ title: "Offline sync", status: "failed", requiredForClose: true });
      const { qualityItem } = await jsonBody<{ qualityItem: { id: string; required_for_close: boolean } }>(created);
      expect(qualityItem.required_for_close).toBe(true);
      await add({ title: "Optional report formatting", status: "failed" });
      const change = (body: object) => projectHandler(asUser(owner, { method: "PATCH", url: "https://tasketra.com/api/project", body: { id: project.id, ...body } }));
      const patch = (body: object) => qualityHandler(asUser(owner, { method: "PATCH", url, body: { id: qualityItem.id, ...body } }));
      expect((await change({ closeProject: true })).status).toBe(409);
      expect((await qualityHandler(asUser(owner, { method: "DELETE", url: `${url}?id=${qualityItem.id}` }))).status).toBe(409);
      await patch({ correctiveAction: "Refresh the offline queue" });
      await patch({ retestId: crypto.randomUUID(), retestResult: "failed", retestNotes: "Queue still failed." });
      expect((await change({ closeProject: true })).status).toBe(409);
      await patch({ retestId: crypto.randomUUID(), retestResult: "passed", retestNotes: "Queue drained successfully." });
      expect((await change({ closeProject: true })).status).toBe(200);
      expect((await change({ reopenProject: true })).status).toBe(200);
    });

    it("requires manager approval, keeps the failure, and invalidates approval when the check is revised", async () => {
      const owner = await createTestUser("q-exception-owner@example.com");
      const member = await createTestUser("q-exception-member@example.com");
      const project = await createTestProject(owner.id);
      const url = "https://tasketra.com/api/quality";
      const created = await qualityHandler(asUser(owner, { method: "POST", url, body: { projectId: project.id, title: "Offline sync", status: "failed", requiredForClose: true } }));
      const { qualityItem } = await jsonBody<{ qualityItem: { id: string } }>(created);
      await db().sql`
        INSERT INTO project_members (project_id, user_id, invited_email, status, access_role, joined_at)
        VALUES (${project.id}, ${member.id}, ${member.email}, 'active', 'team_member', now())
      `;
      const patch = (body: object, user = owner) => qualityHandler(asUser(user, { method: "PATCH", url, body: { id: qualityItem.id, ...body } }));
      const closure = (key: string) => projectHandler(asUser(owner, { method: "PATCH", url: "https://tasketra.com/api/project", body: { id: project.id, [key]: true } }));
      let exceptionId = crypto.randomUUID();
      const request = () => patch({ exceptionAction: "request", exceptionId, exceptionNote: "Documented temporary workaround" });
      const decide = (exceptionAction: "approve" | "decline", user = owner) => patch({ exceptionAction, exceptionId, exceptionNote: "Reviewed closure impact" }, user);
      expect((await request()).status).toBe(201);
      expect((await closure("closeProject")).status).toBe(409);
      expect((await decide("approve", member)).status).toBe(403);
      expect((await decide("decline")).status).toBe(200);
      expect((await closure("closeProject")).status).toBe(409);
      exceptionId = crypto.randomUUID();
      expect((await request()).status).toBe(201);
      expect((await decide("approve")).status).toBe(200);
      expect((await decide("approve")).status).toBe(200);
      expect((await decide("decline")).status).toBe(409);
      const read = () => qualityHandler(asUser(owner, { method: "GET", url: `${url}?projectId=${project.id}` }));
      expect(await (await read()).json()).toMatchObject({ qualityItems: [{ status: "failed", exception: { status: "approved" } }] });
      expect((await closure("closeProject")).status).toBe(200);
      expect((await closure("reopenProject")).status).toBe(200);
      await patch({ description: "Updated quality evidence." });
      expect(await (await read()).json()).toMatchObject({ qualityItems: [{ status: "failed", exception: null }] });
      expect((await closure("closeProject")).status).toBe(409);
    });

    it("restores a soft-deleted item", async () => {
      const owner = await createTestUser("q-restore@example.com");
      const project = await createTestProject(owner.id);
      const create = await qualityHandler(
        asUser(owner, { method: "POST", url: "https://tasketra.com/api/quality", body: { projectId: project.id, title: "Load test" } })
      );
      const { qualityItem } = await jsonBody<{ qualityItem: any }>(create);
      await qualityHandler(asUser(owner, { method: "DELETE", url: `https://tasketra.com/api/quality?id=${qualityItem.id}` }));

      await qualityHandler(asUser(owner, { method: "PATCH", url: "https://tasketra.com/api/quality", body: { id: qualityItem.id, restore: true } }));
      const res = await qualityHandler(asUser(owner, { method: "GET", url: `https://tasketra.com/api/quality?projectId=${project.id}` }));
      const body = await jsonBody<{ qualityItems: any[] }>(res);
      expect(body.qualityItems).toHaveLength(1);
    });
  });

  describe("risk-to-issue promotion (frontend composes createIssue + updateRisk)", () => {
    it("creates a matching issue and marks the risk resolved", async () => {
      const owner = await createTestUser("q-promote@example.com");
      const project = await createTestProject(owner.id);
      const createRisk = await riskHandler(
        asUser(owner, {
          method: "POST", url: "https://tasketra.com/api/risks",
          body: { projectId: project.id, title: "Vendor API might be unstable", probability: "high", impact: "high", mitigation: "Add a fallback." },
        })
      );
      const { risk } = await jsonBody<{ risk: any }>(createRisk);

      const createIssue = await issueHandler(
        asUser(owner, {
          method: "POST", url: "https://tasketra.com/api/issues",
          body: { projectId: project.id, title: risk.title, description: "Promoted from a risk.", severity: "high" },
        })
      );
      expect(createIssue.status).toBe(201);
      const { issue } = await jsonBody<{ issue: any }>(createIssue);
      expect(issue.title).toBe(risk.title);
      expect(issue.severity).toBe("high");

      const resolveRisk = await riskHandler(
        asUser(owner, { method: "PATCH", url: "https://tasketra.com/api/risks", body: { id: risk.id, status: "resolved" } })
      );
      const { risk: resolvedRisk } = await jsonBody<{ risk: any }>(resolveRisk);
      expect(resolvedRisk.status).toBe("resolved");
      expect(resolvedRisk.resolved_at).not.toBeNull();
    });
  });

  describe("budget contingency reserve", () => {
    it("saves and returns budgetAtCompletion and contingencyReserve together", async () => {
      const owner = await createTestUser("q-budget@example.com");
      const project = await createTestProject(owner.id);

      await budgetHandler(
        asUser(owner, {
          method: "PATCH", url: "https://tasketra.com/api/budget",
          body: { projectId: project.id, budgetAtCompletion: 50000, contingencyReserve: 5000 },
        })
      );

      const res = await budgetHandler(asUser(owner, { method: "GET", url: `https://tasketra.com/api/budget?projectId=${project.id}` }));
      const body = await jsonBody<{ budgetAtCompletion: number; contingencyReserve: number }>(res);
      expect(body.budgetAtCompletion).toBe(50000);
      expect(body.contingencyReserve).toBe(5000);
    });

    it("defaults contingencyReserve to null when never set", async () => {
      const owner = await createTestUser("q-budget-null@example.com");
      const project = await createTestProject(owner.id);
      const res = await budgetHandler(asUser(owner, { method: "GET", url: `https://tasketra.com/api/budget?projectId=${project.id}` }));
      const body = await jsonBody<{ contingencyReserve: number | null }>(res);
      expect(body.contingencyReserve).toBeNull();
    });
  });
});
