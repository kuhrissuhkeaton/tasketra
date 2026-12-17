import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupTestDb, teardownTestDb } from "../../lib/__tests__/testDb.ts";
import { db } from "../../lib/db.ts";
import { asUser, createTestProject, createTestUser, jsonBody } from "./fixtures.ts";
import handler from "../raid-queue.mts";

const url = "https://tasketra.com/api/raid-queue";

describe("workspace risk and decision queue", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });

  it("includes each open register and omits inaccessible, closed, resolved, and deleted items", async () => {
    const owner = await createTestUser("queue-owner@example.com");
    const outsider = await createTestUser("queue-outsider@example.com");
    const alpha = await createTestProject(owner.id, "Alpha");
    const bravo = await createTestProject(owner.id, "Bravo");
    const empty = await createTestProject(owner.id, "Empty");
    const hidden = await createTestProject(outsider.id, "Hidden");
    const closed = await createTestProject(owner.id, "Closed");
    const database = db();
    await database.sql`UPDATE projects SET closed_at = now() WHERE id = ${closed.id}`;
    await database.sql`INSERT INTO risks (project_id, title, probability, impact, next_review_date)
      VALUES (${alpha.id}, 'Scope change', 'high', 'high', '2026-12-17')`;
    await database.sql`INSERT INTO issues (project_id, title, severity, status, deleted_at) VALUES
      (${bravo.id}, 'Vendor delay', 'high', 'open', null),
      (${alpha.id}, 'Fixed issue', 'high', 'resolved', null),
      (${alpha.id}, 'Deleted issue', 'high', 'open', now()),
      (${hidden.id}, 'Private issue', 'high', 'open', null),
      (${closed.id}, 'Closed project issue', 'high', 'open', null)`;
    await database.sql`INSERT INTO assumptions (project_id, statement, check_by)
      VALUES (${alpha.id}, 'Staff available', '2026-12-20')`;
    await database.sql`INSERT INTO dependencies (project_id, title, owner_name, needed_by)
      VALUES (${bravo.id}, 'Security review', 'Sam', '2026-12-18')`;
    await database.sql`INSERT INTO decision_requests (project_id, title, context, options, public_token)
      VALUES (${bravo.id}, 'Approve pilot', 'Private context', '["Yes", "No"]'::jsonb, ${crypto.randomUUID()})`;

    expect((await handler(new Request(url))).status).toBe(401);
    const response = await handler(asUser(owner, { method: "GET", url }));
    expect(response.status).toBe(200);
    const result = await jsonBody<{
      projects: { id: string; name: string }[];
      items: { title: string; kind: string; priority: boolean; due_date: string | null; owner: string | null }[];
    }>(response);
    expect(result.projects).toEqual([alpha, bravo, empty]);
    expect(result.items.map(({ title }) => title).sort()).toEqual(["Approve pilot", "Scope change", "Security review", "Staff available", "Vendor delay"]);
    expect(result.items.find((item) => item.kind === "risk")).toMatchObject({ priority: true, due_date: expect.stringContaining("2026-12-17") });
    expect(result.items.find((item) => item.kind === "dependency")).toMatchObject({ owner: "Sam", priority: true });
    expect(result.items.find((item) => item.kind === "decision")).not.toHaveProperty("public_token");
  });
});
