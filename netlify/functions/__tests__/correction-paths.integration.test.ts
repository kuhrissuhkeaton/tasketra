import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, createTestProject, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import budgetHandler from "../budget.mts";
import statusUpdatesHandler from "../status-updates.mts";
import feedHandler from "../feed.mts";
import portfolioHandler from "../portfolio.mts";
import weeklyReportHandler from "../weekly-report.mts";
import trashHandler from "../trash.mts";

// Correction paths, wave 1 (audit H1 + H2, error register E-16's "mistake
// pass"): a logged cost and a status check-in entered wrong can be edited,
// deleted (soft, to Trash), and restored -- and every reader stops counting
// them the moment they are deleted. Before this release both record types
// were create-only, so a typo was permanent.

const BUDGET_URL = "https://tasketra.com/api/budget";
const SU_URL = "https://tasketra.com/api/status-updates";

const postCost = (user: { cookie: string }, body: unknown) =>
  budgetHandler(asUser(user, { method: "POST", url: BUDGET_URL, body }));
const patchCost = (user: { cookie: string }, body: unknown) =>
  budgetHandler(asUser(user, { method: "PATCH", url: BUDGET_URL, body }));
const getBudget = async (user: { cookie: string }, projectId: string) =>
  jsonBody<any>(await budgetHandler(asUser(user, { method: "GET", url: `${BUDGET_URL}?projectId=${projectId}` })));

const postUpdate = (user: { cookie: string }, body: unknown) =>
  statusUpdatesHandler(asUser(user, { method: "POST", url: SU_URL, body }));
const patchUpdate = (user: { cookie: string }, body: unknown) =>
  statusUpdatesHandler(asUser(user, { method: "PATCH", url: SU_URL, body }));
const deleteUpdate = (user: { cookie: string }, id: string) =>
  statusUpdatesHandler(asUser(user, { method: "DELETE", url: `${SU_URL}?id=${id}` }));

const getTrash = async (user: { cookie: string }, projectId: string) =>
  jsonBody<any>(await trashHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/trash?projectId=${projectId}` })));

async function addMember(projectId: string, user: { id: string; email: string }) {
  await db().sql`
    INSERT INTO project_members (project_id, user_id, invited_email, status)
    VALUES (${projectId}, ${user.id}, ${user.email}, 'active')
  `;
}

describe("correction paths wave 1: logged costs (H1)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("mistake pass: a cost logged with the wrong date and amount is edited, and the totals follow", async () => {
    const user = await createTestUser("cost-edit@example.com");
    const project = await createTestProject(user.id);
    const res = await postCost(user, { projectId: project.id, description: "Venue deposit", amount: 1200, incurredDate: "2026-11-01" });
    expect(res.status).toBe(201);
    const { costEntry } = await jsonBody<any>(res);

    let data = await getBudget(user, project.id);
    expect(data.metrics.ac).toBe(1200);
    expect(data.costEntries).toHaveLength(1);

    // The mistake: wrong amount AND wrong date. Both are corrected in place.
    const patch = await patchCost(user, { id: costEntry.id, description: "Venue deposit (hall)", amount: 1250, incurredDate: "2026-10-24" });
    expect(patch.status).toBe(200);
    const { costEntry: updated } = await jsonBody<any>(patch);
    expect(updated.description).toBe("Venue deposit (hall)");
    expect(Number(updated.amount)).toBe(1250);
    expect(String(updated.incurred_date).slice(0, 10)).toBe("2026-10-24");

    data = await getBudget(user, project.id);
    expect(data.metrics.ac).toBe(1250);
    expect(data.costEntries).toHaveLength(1);
    expect(data.costEntries[0].description).toBe("Venue deposit (hall)");
  });

  it("mistake pass: a deleted cost leaves the totals at once, sits in Trash, and restores intact", async () => {
    const user = await createTestUser("cost-delete@example.com");
    const project = await createTestProject(user.id);
    const { costEntry: keep } = await jsonBody<any>(await postCost(user, { projectId: project.id, description: "Keep me", amount: 300, incurredDate: "2026-11-02" }));
    const { costEntry: wrong } = await jsonBody<any>(await postCost(user, { projectId: project.id, description: "Wrong entry", amount: 900, incurredDate: "2026-11-03" }));

    let data = await getBudget(user, project.id);
    expect(data.metrics.ac).toBe(1200);

    const del = await budgetHandler(asUser(user, { method: "DELETE", url: `${BUDGET_URL}?id=${wrong.id}` }));
    expect(del.status).toBe(200);

    data = await getBudget(user, project.id);
    expect(data.metrics.ac).toBe(300);
    expect(data.costEntries.map((c: any) => c.id)).toEqual([keep.id]);

    const trash = await getTrash(user, project.id);
    const trashed = trash.items.filter((i: any) => i.entity_type === "cost_entry");
    expect(trashed).toHaveLength(1);
    expect(trashed[0].id).toBe(wrong.id);
    expect(trashed[0].title).toBe("Wrong entry");

    const restore = await patchCost(user, { id: wrong.id, restore: true });
    expect(restore.status).toBe(200);
    data = await getBudget(user, project.id);
    expect(data.metrics.ac).toBe(1200);
    const restored = data.costEntries.find((c: any) => c.id === wrong.id);
    expect(restored.description).toBe("Wrong entry");
    expect(Number(restored.amount)).toBe(900);
    expect(String(restored.incurred_date).slice(0, 10)).toBe("2026-11-03");
    expect((await getTrash(user, project.id)).items.filter((i: any) => i.entity_type === "cost_entry")).toHaveLength(0);
  });

  it("rejects a non-positive amount and an empty description on edit, and writes nothing", async () => {
    const user = await createTestUser("cost-validate@example.com");
    const project = await createTestProject(user.id);
    const { costEntry } = await jsonBody<any>(await postCost(user, { projectId: project.id, description: "Print run", amount: 450, incurredDate: "2026-11-05" }));

    expect((await patchCost(user, { id: costEntry.id, amount: 0 })).status).toBe(400);
    expect((await patchCost(user, { id: costEntry.id, amount: -50 })).status).toBe(400);
    expect((await patchCost(user, { id: costEntry.id, description: "   " })).status).toBe(400);

    const data = await getBudget(user, project.id);
    expect(Number(data.costEntries[0].amount)).toBe(450);
    expect(data.costEntries[0].description).toBe("Print run");
  });

  it("keeps the baseline PATCH working alongside the entry PATCH", async () => {
    const user = await createTestUser("cost-baseline@example.com");
    const project = await createTestProject(user.id);
    const res = await patchCost(user, { projectId: project.id, budgetAtCompletion: 50000, contingencyReserve: 5000 });
    expect(res.status).toBe(200);
    const data = await getBudget(user, project.id);
    expect(data.budgetAtCompletion).toBe(50000);
    expect(data.contingencyReserve).toBe(5000);
  });

  it("404s entry edits and deletes for someone without project access", async () => {
    const owner = await createTestUser("cost-owner@example.com");
    const stranger = await createTestUser("cost-stranger@example.com");
    const project = await createTestProject(owner.id);
    const { costEntry } = await jsonBody<any>(await postCost(owner, { projectId: project.id, description: "Owner cost", amount: 100, incurredDate: "2026-11-01" }));

    expect((await patchCost(stranger, { id: costEntry.id, amount: 1 })).status).toBe(404);
    expect((await budgetHandler(asUser(stranger, { method: "DELETE", url: `${BUDGET_URL}?id=${costEntry.id}` }))).status).toBe(404);
    const data = await getBudget(owner, project.id);
    expect(data.metrics.ac).toBe(100);
  });

  it("empty trash permanently removes a deleted cost", async () => {
    const user = await createTestUser("cost-empty@example.com");
    const project = await createTestProject(user.id);
    const { costEntry } = await jsonBody<any>(await postCost(user, { projectId: project.id, description: "Doomed", amount: 75, incurredDate: "2026-11-01" }));
    await budgetHandler(asUser(user, { method: "DELETE", url: `${BUDGET_URL}?id=${costEntry.id}` }));

    const res = await trashHandler(asUser(user, { method: "DELETE", url: `https://tasketra.com/api/trash?projectId=${project.id}` }));
    expect(res.status).toBe(200);
    expect((await jsonBody<any>(res)).deleted).toBe(1);
    const rows = await db().sql`SELECT id FROM cost_entries WHERE project_id = ${project.id}`;
    expect(rows).toHaveLength(0);
  });
});

describe("correction paths wave 1: status check-ins (H2)", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => { await resetTestDb(); });

  it("records the author on post, and the author can edit the note and the stated status", async () => {
    const user = await createTestUser("su-author@example.com");
    const project = await createTestProject(user.id);
    const res = await postUpdate(user, { projectId: project.id, body: "All good", health: "on_track" });
    expect(res.status).toBe(201);
    const { statusUpdate } = await jsonBody<any>(res);
    expect(statusUpdate.author_user_id).toBe(user.id);

    const patch = await patchUpdate(user, { id: statusUpdate.id, body: "Actually slipping", health: "at_risk" });
    expect(patch.status).toBe(200);
    const { statusUpdate: updated } = await jsonBody<any>(patch);
    expect(updated.body).toBe("Actually slipping");
    expect(updated.health).toBe("at_risk");

    const portfolio = await jsonBody<any>(await portfolioHandler(asUser(user, { method: "GET", url: "https://tasketra.com/api/portfolio" })));
    const summary = portfolio.projects.find((p: any) => p.id === project.id);
    expect(summary.statedHealth).toBe("at_risk");
  });

  it("mistake pass: deleting the latest stated check-in moves the stated status back and clears the feed and report", async () => {
    const user = await createTestUser("su-mistake@example.com");
    const project = await createTestProject(user.id);
    const { statusUpdate: first } = await jsonBody<any>(await postUpdate(user, { projectId: project.id, body: "On plan", health: "on_track" }));
    const { statusUpdate: wrong } = await jsonBody<any>(await postUpdate(user, { projectId: project.id, body: "Wrong call", health: "off_track" }));

    let portfolio = await jsonBody<any>(await portfolioHandler(asUser(user, { method: "GET", url: "https://tasketra.com/api/portfolio" })));
    expect(portfolio.projects.find((p: any) => p.id === project.id).statedHealth).toBe("off_track");

    expect((await deleteUpdate(user, wrong.id)).status).toBe(200);

    portfolio = await jsonBody<any>(await portfolioHandler(asUser(user, { method: "GET", url: "https://tasketra.com/api/portfolio" })));
    expect(portfolio.projects.find((p: any) => p.id === project.id).statedHealth).toBe("on_track");

    const { feed } = await jsonBody<any>(await feedHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/feed?projectId=${project.id}` })));
    const updates = feed.filter((i: any) => i.type === "status_update");
    expect(updates.map((i: any) => i.body)).toEqual(["On plan"]);
    expect(updates[0].meta.id).toBe(first.id);
    expect(updates[0].meta.canEdit).toBe(true);

    const report = await jsonBody<any>(await weeklyReportHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/weekly-report?projectId=${project.id}` })));
    expect(report.statusUpdates.map((s: any) => s.rawBody)).toEqual(["On plan"]);
    expect(report.statusUpdates[0].can_edit).toBe(true);
  });

  it("trash round-trip: a deleted check-in restores with its text and status intact", async () => {
    const user = await createTestUser("su-trash@example.com");
    const project = await createTestProject(user.id);
    const { statusUpdate } = await jsonBody<any>(await postUpdate(user, { projectId: project.id, body: "Keep this one", health: "at_risk" }));

    await deleteUpdate(user, statusUpdate.id);
    const trash = await getTrash(user, project.id);
    const trashed = trash.items.filter((i: any) => i.entity_type === "status_update");
    expect(trashed).toHaveLength(1);
    expect(trashed[0].title).toBe("Keep this one");

    const restore = await patchUpdate(user, { id: statusUpdate.id, restore: true });
    expect(restore.status).toBe(200);
    const { feed } = await jsonBody<any>(await feedHandler(asUser(user, { method: "GET", url: `https://tasketra.com/api/feed?projectId=${project.id}` })));
    const updates = feed.filter((i: any) => i.type === "status_update");
    expect(updates).toHaveLength(1);
    expect(updates[0].body).toBe("Keep this one");
    expect(updates[0].health).toBe("at_risk");
  });

  it("permission: a member who did not post a check-in cannot edit or delete it; the owner can", async () => {
    const owner = await createTestUser("su-perm-owner@example.com");
    const author = await createTestUser("su-perm-author@example.com");
    const other = await createTestUser("su-perm-other@example.com");
    const project = await createTestProject(owner.id);
    await addMember(project.id, author);
    await addMember(project.id, other);

    const { statusUpdate } = await jsonBody<any>(await postUpdate(author, { projectId: project.id, body: "Author's note", health: "on_track" }));

    expect((await patchUpdate(other, { id: statusUpdate.id, body: "Hijacked" })).status).toBe(403);
    expect((await deleteUpdate(other, statusUpdate.id)).status).toBe(403);

    const ownerPatch = await patchUpdate(owner, { id: statusUpdate.id, body: "Owner corrected" });
    expect(ownerPatch.status).toBe(200);
    expect((await jsonBody<any>(ownerPatch)).statusUpdate.body).toBe("Owner corrected");
    expect((await deleteUpdate(owner, statusUpdate.id)).status).toBe(200);
  });

  it("permission: a pre-hotfix check-in (no recorded author) is owner-only, even for members", async () => {
    const owner = await createTestUser("su-legacy-owner@example.com");
    const member = await createTestUser("su-legacy-member@example.com");
    const project = await createTestProject(owner.id);
    await addMember(project.id, member);
    const [legacy] = await db().sql`
      INSERT INTO status_updates (project_id, body, health) VALUES (${project.id}, 'Old note', 'on_track') RETURNING id
    `;

    expect((await patchUpdate(member, { id: legacy.id, body: "Nope" })).status).toBe(403);
    expect((await deleteUpdate(member, legacy.id)).status).toBe(403);
    expect((await patchUpdate(owner, { id: legacy.id, body: "Owner fixed" })).status).toBe(200);
  });

  it("404s corrections from someone without project access at all", async () => {
    const owner = await createTestUser("su-stranger-owner@example.com");
    const stranger = await createTestUser("su-stranger@example.com");
    const project = await createTestProject(owner.id);
    const { statusUpdate } = await jsonBody<any>(await postUpdate(owner, { projectId: project.id, body: "Owner note", health: "on_track" }));

    expect((await patchUpdate(stranger, { id: statusUpdate.id, body: "Nope" })).status).toBe(404);
    expect((await deleteUpdate(stranger, statusUpdate.id)).status).toBe(404);
  });

  it("edit validation: a check-in cannot be left with neither text nor a stated status; health is validated", async () => {
    const user = await createTestUser("su-validate@example.com");
    const project = await createTestProject(user.id);
    const { statusUpdate } = await jsonBody<any>(await postUpdate(user, { projectId: project.id, body: "Note only" }));

    expect((await patchUpdate(user, { id: statusUpdate.id, body: "" })).status).toBe(400);
    expect((await patchUpdate(user, { id: statusUpdate.id, health: "mostly_fine" })).status).toBe(400);

    // Clearing the stated status is fine while text remains.
    const { statusUpdate: withHealth } = await jsonBody<any>(await postUpdate(user, { projectId: project.id, body: "Has status", health: "off_track" }));
    const cleared = await patchUpdate(user, { id: withHealth.id, health: null });
    expect(cleared.status).toBe(200);
    expect((await jsonBody<any>(cleared)).statusUpdate.health).toBeNull();
  });

  it("empty trash permanently removes a deleted check-in", async () => {
    const user = await createTestUser("su-empty@example.com");
    const project = await createTestProject(user.id);
    const { statusUpdate } = await jsonBody<any>(await postUpdate(user, { projectId: project.id, body: "Doomed note", health: "on_track" }));
    await deleteUpdate(user, statusUpdate.id);

    const res = await trashHandler(asUser(user, { method: "DELETE", url: `https://tasketra.com/api/trash?projectId=${project.id}` }));
    expect((await jsonBody<any>(res)).deleted).toBe(1);
    const rows = await db().sql`SELECT id FROM status_updates WHERE project_id = ${project.id}`;
    expect(rows).toHaveLength(0);
  });
});
