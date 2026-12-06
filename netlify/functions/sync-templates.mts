import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { json } from "../lib/http.ts";
import { canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { withSentry } from "../lib/sentry.ts";

// A person's saved Weekly Sync section arrangements, per audience. Private:
// every query filters on the caller.
//   GET    ?audience=team|executive|sponsor (optional) -> { templates }
//   POST   { audience, name, sections }                 -> { template }
//   PUT    { id, name?, sections? }                     -> { template }
//   DELETE ?id=<uuid>                                   -> { ok: true }

const AUDIENCES = ["team", "executive", "sponsor"];
export const MAX_SYNC_TEMPLATES = 20; // per audience
const MAX_NAME = 60;
const MAX_SECTIONS = 12;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cleanSections(raw: unknown): { order: string[]; off: string[] } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const strings = (v: unknown) =>
    Array.isArray(v) && v.every((x) => typeof x === "string" && x.length <= 40)
      ? (v as string[]).slice(0, MAX_SECTIONS)
      : null;
  const order = strings(r.order);
  const off = strings(r.off);
  if (!order || !off || order.length === 0) return null;
  return { order, off };
}

function row(r: any) {
  return {
    id: r.id as string,
    audience: r.audience as string,
    name: r.name as string,
    sections: cleanSections(r.sections) ?? { order: [], off: [] },
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export default withSentry(async (req: Request) => {
  const userId = await getUserIdFromRequest(req);
  if (!userId) return json({ error: "Not authenticated" }, { status: 401 });
  const database = db();

  // v219: a paused (read-only) workspace can view and export, never write.
  if (req.method !== "GET" && !(await canWrite(database, userId))) {
    return json({ error: READ_ONLY_PAUSED_MESSAGE }, { status: 403 });
  }
  const url = new URL(req.url);

  if (req.method === "GET") {
    const audience = url.searchParams.get("audience");
    if (audience && !AUDIENCES.includes(audience)) {
      return json({ error: "Unknown audience." }, { status: 400 });
    }
    const rows = audience
      ? await database.sql`
          SELECT id, audience, name, sections, created_at, updated_at FROM sync_templates
          WHERE owner_id = ${userId} AND audience = ${audience} ORDER BY created_at DESC
        `
      : await database.sql`
          SELECT id, audience, name, sections, created_at, updated_at FROM sync_templates
          WHERE owner_id = ${userId} ORDER BY created_at DESC
        `;
    return json({ templates: rows.map(row) });
  }

  if (req.method === "POST") {
    const body = (await req.json().catch(() => null)) as any;
    const audience = body?.audience;
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const sections = cleanSections(body?.sections);
    if (!AUDIENCES.includes(audience)) return json({ error: "Unknown audience." }, { status: 400 });
    if (!name || name.length > MAX_NAME) return json({ error: "Give the template a name." }, { status: 400 });
    if (!sections) return json({ error: "That arrangement could not be read." }, { status: 400 });
    const [{ count }] = await database.sql`
      SELECT COUNT(*)::int AS count FROM sync_templates WHERE owner_id = ${userId} AND audience = ${audience}
    `;
    if (count >= MAX_SYNC_TEMPLATES) {
      return json({ error: `You can save up to ${MAX_SYNC_TEMPLATES} templates per report.` }, { status: 400 });
    }
    const [created] = await database.sql`
      INSERT INTO sync_templates (owner_id, audience, name, sections)
      VALUES (${userId}, ${audience}, ${name}, ${JSON.stringify(sections)})
      RETURNING id, audience, name, sections, created_at, updated_at
    `;
    return json({ template: row(created) });
  }

  if (req.method === "PUT") {
    const body = (await req.json().catch(() => null)) as any;
    const id = body?.id;
    if (typeof id !== "string" || !UUID.test(id)) return json({ error: "Not found" }, { status: 404 });
    const [existing] = await database.sql`
      SELECT id FROM sync_templates WHERE id = ${id} AND owner_id = ${userId}
    `;
    if (!existing) return json({ error: "Not found" }, { status: 404 });
    const hasName = typeof body?.name === "string";
    const name = hasName ? body.name.trim() : null;
    if (hasName && (!name || name.length > MAX_NAME)) {
      return json({ error: "Give the template a name." }, { status: 400 });
    }
    const hasSections = body?.sections !== undefined;
    const sections = hasSections ? cleanSections(body.sections) : null;
    if (hasSections && !sections) return json({ error: "That arrangement could not be read." }, { status: 400 });
    if (!hasName && !hasSections) return json({ error: "Nothing to update." }, { status: 400 });
    let final: any;
    if (hasName && hasSections) {
      [final] = await database.sql`
        UPDATE sync_templates SET name = ${name}, sections = ${JSON.stringify(sections)}, updated_at = now()
        WHERE id = ${id} AND owner_id = ${userId}
        RETURNING id, audience, name, sections, created_at, updated_at
      `;
    } else if (hasName) {
      [final] = await database.sql`
        UPDATE sync_templates SET name = ${name}, updated_at = now()
        WHERE id = ${id} AND owner_id = ${userId}
        RETURNING id, audience, name, sections, created_at, updated_at
      `;
    } else {
      [final] = await database.sql`
        UPDATE sync_templates SET sections = ${JSON.stringify(sections)}, updated_at = now()
        WHERE id = ${id} AND owner_id = ${userId}
        RETURNING id, audience, name, sections, created_at, updated_at
      `;
    }
    return json({ template: row(final) });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id || !UUID.test(id)) return json({ error: "Not found" }, { status: 404 });
    const gone = await database.sql`
      DELETE FROM sync_templates WHERE id = ${id} AND owner_id = ${userId} RETURNING id
    `;
    if (gone.length === 0) return json({ error: "Not found" }, { status: 404 });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/sync-templates" };
