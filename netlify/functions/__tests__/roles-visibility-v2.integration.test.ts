import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { setupTestDb, teardownTestDb, resetTestDb } from "../../lib/__tests__/testDb.ts";
import { createTestUser, asUser, jsonBody } from "./fixtures.ts";
import { db } from "../../lib/db.ts";
import { setFlagForTests } from "../../lib/flags.ts";
import { hasProjectAccess } from "../../lib/ownership.ts";
import projectsHandler from "../projects.mts";

// Production runs with all three switches flipped (checked in the dashboard
// on Dec 9, 2026): access_mode 'v2', owner_resolution 'member_first',
// roles_mode 'on'. Under v2 a team shares its projects, but only Admins and
// Project managers see every one. Team members, Stakeholders and Guests on
// the team see only the projects they are added to, in lists and when
// opening a project. This pins that promise under production's settings.

const API = "https://tasketra.com/api";
type U = { id: string; email: string; cookie: string };

async function listNames(user: U): Promise<string[]> {
  const res = await projectsHandler(asUser(user, { method: "GET", url: `${API}/projects` }));
  const body = await jsonBody<any>(res);
  return (body.projects as any[]).map((p) => p.name).sort();
}

describe("production settings: who sees which team project", () => {
  beforeAll(async () => { await setupTestDb(); }, 30000);
  afterAll(async () => { await teardownTestDb(); });
  beforeEach(async () => {
    await resetTestDb();
    await setFlagForTests(db(), "access_mode", "v2");
    await setFlagForTests(db(), "owner_resolution", "member_first");
    await setFlagForTests(db(), "roles_mode", "on");
  });

  it("only Admins and Project managers see every team project; everyone else sees what they were added to", async () => {
    const admin = await createTestUser("vis-admin@example.com", { foundingMember: true });
    const [ws] = await db().sql`INSERT INTO workspaces (created_by, name) VALUES (${admin.id}, 'Case team') RETURNING id`;
    const people: Record<string, U> = { admin };
    const join = async (key: string, accessRole: string | null) => {
      const u = await createTestUser(`vis-${key}@example.com`);
      people[key] = u;
      await db().sql`
        INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at, access_role)
        VALUES (${ws.id}, ${u.id}, ${u.email}, ${accessRole === "admin" ? "admin" : "member"}, 'active', now(), ${accessRole})
      `;
    };
    await db().sql`
      INSERT INTO workspace_members (workspace_id, user_id, invited_email, role, status, joined_at, access_role)
      VALUES (${ws.id}, ${admin.id}, ${admin.email}, 'admin', 'active', now(), 'admin')
    `;
    await join("pm", "project_manager");
    await join("before", null); // joined before roles: keeps today's full team view
    await join("member", "team_member");
    await join("stakeholder", "stakeholder");
    await join("guest", "guest");

    const make = async (name: string) => {
      const [p] = await db().sql`INSERT INTO projects (owner_id, name, workspace_id) VALUES (${admin.id}, ${name}, ${ws.id}) RETURNING id`;
      return p.id as string;
    };
    const shared = await make("Shared with them");
    const other = await make("Not shared");
    for (const key of ["member", "stakeholder", "guest"]) {
      const role = key === "member" ? "team_member" : key;
      await db().sql`
        INSERT INTO project_members (project_id, user_id, invited_email, status, access_role, access_expires_at)
        VALUES (${shared}, ${people[key].id}, ${people[key].email}, 'active', ${role}, ${key === "guest" ? new Date(Date.now() + 86400000) : null})
      `;
    }

    for (const key of ["admin", "pm", "before"]) {
      expect(await listNames(people[key])).toEqual(["Not shared", "Shared with them"]);
      expect(await hasProjectAccess(people[key].id, other)).toBe(true);
    }
    for (const key of ["member", "stakeholder", "guest"]) {
      expect(await listNames(people[key])).toEqual(["Shared with them"]);
      expect(await hasProjectAccess(people[key].id, shared)).toBe(true);
      expect(await hasProjectAccess(people[key].id, other)).toBe(false);
    }

    // A guest whose access has ended drops out of the list and the project.
    await db().sql`UPDATE project_members SET access_expires_at = now() - interval '1 minute' WHERE user_id = ${people.guest.id}`;
    expect(await listNames(people.guest)).toEqual([]);
    expect(await hasProjectAccess(people.guest.id, shared)).toBe(false);
  });
});
