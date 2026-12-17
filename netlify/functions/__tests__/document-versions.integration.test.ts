import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetTestDb, setupTestDb, teardownTestDb } from "../../lib/__tests__/testDb.ts";
import { storageUsedBytes } from "../../lib/billing.ts";
import { db } from "../../lib/db.ts";
import { asUser, createTestProject, createTestUser } from "./fixtures.ts";
import documents from "../documents.mts";

const blobs = vi.hoisted(() => new Map<string, ArrayBuffer>());
vi.mock("../../lib/blobs.ts", () => ({ documentsStore: () => ({
  get: async (key: string) => blobs.get(key),
  set: async (key: string, bytes: ArrayBuffer) => { blobs.set(key, bytes); },
  delete: async (key: string) => { blobs.delete(key); },
}) }));

const url = "https://tasketra.com/api/documents";
type User = Awaited<ReturnType<typeof createTestUser>>;

function upload(user: User, projectId: string, filename: string, bytes: string, documentId?: string, requestId?: string) {
  const data = new FormData();
  data.append("projectId", projectId);
  data.append("file", new File([bytes], filename));
  if (documentId && requestId) {
    data.append("documentId", documentId);
    data.append("revisionId", requestId);
    data.append("notes", "Updated terms");
  }
  return documents(new Request(url, { method: "POST", headers: { cookie: user.cookie }, body: data }));
}

describe("project document versions", () => {
  beforeAll(setupTestDb, 30000);
  afterAll(teardownTestDb);
  beforeEach(async () => { await resetTestDb(); blobs.clear(); });

  it("preserves original evidence, saves revisions once, and counts their storage", async () => {
    const owner = await createTestUser("version-owner@example.com");
    const project = await createTestProject(owner.id);
    const get = (query: string) => documents(asUser(owner, { method: "GET", url: url + query }));
    const original = await upload(owner, project.id, "Contract.pdf", "original");
    expect(original.status).toBe(201);
    const { document } = await original.json() as { document: { id: string } };
    const requestId = crypto.randomUUID();
    const revised = await upload(owner, project.id, "Contract revised.pdf", "revised", document.id, requestId);
    expect(revised.status).toBe(201);
    expect(await revised.json()).toEqual({ version: 2 });
    expect(await (await upload(owner, project.id, "ignored.pdf", "ignored", document.id, requestId)).json()).toEqual({ version: 2 });
    expect(blobs.size).toBe(2);
    expect(await storageUsedBytes(db(), owner.id)).toBe("originalrevised".length);
    expect(await (await get(`?history=${document.id}`)).json()).toMatchObject({
      versions: [{ version: 2, filename: "Contract revised.pdf", notes: "Updated terms" }, { version: 1, filename: "Contract.pdf" }],
    });
    expect(await (await get(`?id=${document.id}`)).text()).toBe("original");
    expect(await (await get(`?id=${document.id}&version=2`)).text()).toBe("revised");
    expect(await (await get(`?projectId=${project.id}&register=1`)).json()).toMatchObject({
      documents: [{ id: document.id, version: 2, filename: "Contract revised.pdf" }],
    });
    expect(await (await get(`?projectId=${project.id}&metadataOnly=1`)).json()).toMatchObject({
      documents: [{ id: document.id, filename: "Contract.pdf" }],
    });
    await documents(asUser(owner, { method: "DELETE", url: `${url}?id=${document.id}` }));
    expect((await get(`?history=${document.id}`)).status).toBe(404);
    expect((await get(`?id=${document.id}&version=2`)).status).toBe(404);
    expect(await storageUsedBytes(db(), owner.id)).toBe(0);
    await documents(asUser(owner, { method: "PATCH", url, body: { id: document.id, restore: true } }));
    expect(await (await get(`?id=${document.id}&version=2`)).text()).toBe("revised");
  });

  it("shows only active same-project charter and change-request links, pinned to the original version", async () => {
    const owner = await createTestUser("used-in-owner@example.com");
    const outside = await createTestUser("used-in-outsider@example.com");
    const project = await createTestProject(owner.id);
    const other = await createTestProject(outside.id);
    const original = await upload(owner, project.id, "Charter.pdf", "one");
    const file = await upload(owner, project.id, "Contract.pdf", "one");
    const { document: charter } = await original.json() as { document: { id: string } };
    const { document: contract } = await file.json() as { document: { id: string } };
    await db().sql`UPDATE projects SET charter_original_document_id = ${charter.id} WHERE id = ${project.id}`;
    const [change] = await db().sql`
      INSERT INTO change_requests (project_id, title, supporting_document_ids)
      VALUES (${project.id}, 'Vendor scope change', ${JSON.stringify([contract.id, contract.id])}::jsonb)
      RETURNING id
    `;
    await db().sql`
      INSERT INTO change_requests (project_id, title, supporting_document_ids, deleted_at)
      VALUES (${project.id}, 'Removed change', ${JSON.stringify([contract.id])}::jsonb, now()),
             (${other.id}, 'Outside change', ${JSON.stringify([contract.id])}::jsonb, null)
    `;
    expect((await upload(owner, project.id, "Contract version 2.pdf", "two", contract.id, crypto.randomUUID())).status).toBe(201);
    const register = (user: User) => documents(asUser(user, { method: "GET", url: `${url}?projectId=${project.id}&register=1` }));
    const { documents: rows } = await (await register(owner)).json() as { documents: { id: string; version: number; usages: unknown[] }[] };
    expect(rows.find(({ id }) => id === contract.id)).toMatchObject({
      version: 2, usages: [{ kind: "change_request", record_id: change.id, title: "Vendor scope change", version: 1 }],
    });
    expect(rows.find(({ id }) => id === charter.id)?.usages).toEqual([
      { kind: "charter", record_id: project.id, title: "Charter original", version: 1 },
    ]);
    expect((await register(outside)).status).toBe(404);
    await db().sql`UPDATE change_requests SET deleted_at = now() WHERE id = ${change.id}`;
    expect((await (await register(owner)).json() as { documents: { id: string; usages: unknown[] }[] }).documents.find(({ id }) => id === contract.id)?.usages).toEqual([]);
  });

  it("scopes reads and revisions to the parent project and protects the charter original", async () => {
    const owner = await createTestUser("version-other-owner@example.com");
    const outside = await createTestUser("version-outsider@example.com");
    const project = await createTestProject(owner.id);
    const otherProject = await createTestProject(outside.id);
    const original = await upload(owner, project.id, "Charter.pdf", "one");
    const { document } = await original.json() as { document: { id: string } };
    expect((await documents(asUser(outside, { method: "GET", url: `${url}?history=${document.id}` }))).status).toBe(404);
    expect((await upload(outside, otherProject.id, "Other.pdf", "two", document.id, crypto.randomUUID())).status).toBe(404);
    await db().sql`UPDATE projects SET charter_original_document_id = ${document.id} WHERE id = ${project.id}`;
    expect((await upload(owner, project.id, "New charter.pdf", "two", document.id, crypto.randomUUID())).status).toBe(404);
    expect(blobs.size).toBe(1);
  });
});
