import type { Config } from "@netlify/functions";
import { db } from "../lib/db.ts";
import { getUserIdFromRequest } from "../lib/auth.ts";
import { hasProjectAccess } from "../lib/ownership.ts";
import { refuseUnlessRole } from "../lib/roles.ts";
import { json } from "../lib/http.ts";
import { logActivity } from "../lib/activity.ts";
import { documentsStore } from "../lib/blobs.ts";
import { withSentry } from "../lib/sentry.ts";
import { canUploadBytes, getUserPlan, isPaidPlan, storageCapBytes, storageUsedBytes, canWrite, READ_ONLY_PAUSED_MESSAGE } from "../lib/billing.ts";
import { requireVerifiedEmail } from "../lib/emailVerification.ts";

// Project documentation uploads (specs, contracts, reference PDFs/images).
// Scoped to a fixed allow-list of common office/document/image types, capped
// at 5MB -- comfortably under Netlify's ~6MB buffered function payload limit
// (base64 JSON would eat ~30% of that in encoding overhead, so uploads use
// multipart/form-data instead to spend the full budget on real file bytes).
// An existing unversioned download continues to refer to the original file,
// so linked records keep their original evidence.

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const MAX_SIZE_BYTES = 5 * 1024 * 1024;

const ALLOWED_TYPES: Record<string, { mime: string; previewable: boolean }> = {
  pdf: { mime: "application/pdf", previewable: true },
  doc: { mime: "application/msword", previewable: false },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", previewable: false },
  xls: { mime: "application/vnd.ms-excel", previewable: false },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", previewable: false },
  jpg: { mime: "image/jpeg", previewable: true },
  jpeg: { mime: "image/jpeg", previewable: true },
  png: { mime: "image/png", previewable: true },
  gif: { mime: "image/gif", previewable: true },
  webp: { mime: "image/webp", previewable: true },
};

function extOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot === -1 ? "" : filename.slice(dot + 1).toLowerCase();
}

// Keeps the display name but strips anything that isn't safe to render or
// use in a Content-Disposition header -- no path separators, no control
// characters. The blob itself is always keyed by document id, never by this.
function sanitizeFilename(filename: string): string {
  const base = filename.split(/[/\\]/).pop() || "file";
  return base.replace(/[^\w.\- ]/g, "_").slice(0, 200) || "file";
}

function fmtGB(bytes: number): string {
  const gb = bytes / (1024 * 1024 * 1024);
  return `${gb % 1 === 0 ? gb : gb.toFixed(1)}GB`;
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
    const historyId = url.searchParams.get("history");
    if (historyId !== null) {
      if (!UUID.test(historyId)) return json({ error: "Invalid file ID." }, { status: 400 });
      const [doc] = await database.sql`SELECT project_id FROM documents WHERE id = ${historyId} AND deleted_at IS NULL`;
      if (!doc || !(await hasProjectAccess(userId, doc.project_id))) return json({ error: "Not found" }, { status: 404 });
      const versions = await database.sql`
        SELECT v.version, v.filename, v.mime_type, v.size_bytes, v.created_at, v.notes, u.email AS uploaded_by_email
        FROM document_versions v LEFT JOIN users u ON u.id = v.uploaded_by
        JOIN documents d ON d.id = v.document_id
        WHERE v.document_id = ${historyId} AND d.deleted_at IS NULL
        UNION ALL
        SELECT 1, d.filename, d.mime_type, d.size_bytes, d.created_at, NULL, u.email
        FROM documents d LEFT JOIN users u ON u.id = d.uploaded_by
        WHERE d.id = ${historyId} AND d.deleted_at IS NULL
        ORDER BY version DESC
      `;
      return json({ versions: versions.map((row) => ({ ...row, previewable: ALLOWED_TYPES[extOf(row.filename)]?.previewable ?? false })) });
    }

    const downloadId = url.searchParams.get("id");
    if (downloadId) {
      const [doc] = await database.sql`
        SELECT id, project_id, filename, mime_type, size_bytes, blob_key
        FROM documents WHERE id = ${downloadId} AND deleted_at IS NULL
      `;
      if (!doc || !(await hasProjectAccess(userId, doc.project_id))) {
        return json({ error: "Not found" }, { status: 404 });
      }
      const version = url.searchParams.get("version");
      if (version !== null && (!/^\d+$/.test(version) || Number(version) < 1 || Number(version) > 2147483647)) {
        return json({ error: "Invalid version." }, { status: 400 });
      }
      const [revision] = version && Number(version) > 1
        ? await database.sql`
          SELECT v.filename, v.mime_type, v.size_bytes, v.blob_key
          FROM document_versions v JOIN documents d ON d.id = v.document_id
          WHERE v.document_id = ${downloadId} AND v.version = ${Number(version)} AND d.deleted_at IS NULL
        `
        : [doc];
      if (!revision) return json({ error: "Not found" }, { status: 404 });
      const store = documentsStore();
      const blob = await store.get(revision.blob_key, { type: "arrayBuffer" });
      if (!blob) return json({ error: "File data missing" }, { status: 404 });

      const ext = extOf(revision.filename);
      const previewable = ALLOWED_TYPES[ext]?.previewable ?? false;
      const disposition = previewable ? "inline" : "attachment";
      return new Response(blob, {
        status: 200,
        headers: {
          "content-type": revision.mime_type,
          "content-disposition": `${disposition}; filename="${sanitizeFilename(revision.filename)}"`,
          "content-length": String(revision.size_bytes),
          "cache-control": "private, max-age=0, must-revalidate",
        },
      });
    }

    const projectId = url.searchParams.get("projectId");
    if (!projectId) return json({ error: "projectId required" }, { status: 400 });
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });

    const rows = url.searchParams.get("register") === "1" ? await database.sql`
      WITH file_usages AS (
        SELECT p.charter_original_document_id::text AS document_id, 'charter' AS kind, p.id AS record_id,
               'Charter original' AS title
        FROM projects p WHERE p.id = ${projectId} AND p.charter_original_document_id IS NOT NULL
        UNION ALL
        SELECT attachment.document_id, 'change_request', c.id, c.title
        FROM change_requests c
        CROSS JOIN LATERAL jsonb_array_elements_text(c.supporting_document_ids) AS attachment(document_id)
        WHERE c.project_id = ${projectId} AND c.deleted_at IS NULL
      ), usage_by_file AS (
        SELECT document_id, jsonb_agg(
          jsonb_build_object('kind', kind, 'record_id', record_id, 'title', title, 'version', 1)
          ORDER BY kind, title, record_id
        ) AS usages
        FROM (SELECT DISTINCT document_id, kind, record_id, title FROM file_usages) links
        GROUP BY document_id
      )
      SELECT d.id, d.latest_version AS version, COALESCE(uq.usages, '[]'::jsonb) AS usages,
             COALESCE(v.filename, d.filename) AS filename, COALESCE(v.mime_type, d.mime_type) AS mime_type,
             COALESCE(v.size_bytes, d.size_bytes) AS size_bytes, COALESCE(v.created_at, d.created_at) AS created_at,
             u.email AS uploaded_by_email
      FROM documents d
      LEFT JOIN document_versions v ON v.document_id = d.id AND v.version = d.latest_version
      LEFT JOIN users u ON u.id = COALESCE(v.uploaded_by, d.uploaded_by)
      LEFT JOIN usage_by_file uq ON uq.document_id = d.id::text
      WHERE d.project_id = ${projectId} AND d.deleted_at IS NULL
      ORDER BY COALESCE(v.created_at, d.created_at) DESC, d.id
    ` : await database.sql`
      SELECT d.id, d.filename, d.mime_type, d.size_bytes, d.created_at, u.email AS uploaded_by_email
      FROM documents d
      JOIN users u ON u.id = d.uploaded_by
      WHERE d.project_id = ${projectId} AND d.deleted_at IS NULL
      ORDER BY d.created_at DESC
    `;
    const documents = rows.map((r: any) => ({
      ...r,
      previewable: ALLOWED_TYPES[extOf(r.filename)]?.previewable ?? false,
    }));

    if (url.searchParams.get("metadataOnly") === "1" || url.searchParams.get("register") === "1") return json({ documents });

    // Storage usage is scoped to the project owner's account (the paying
    // party), not the viewer -- every member of the project sees the same
    // shared number, since they're all drawing against the owner's cap.
    const [project] = await database.sql`SELECT owner_id FROM projects WHERE id = ${projectId}`;
    const plan = await getUserPlan(database, project.owner_id);
    const storage = {
      usedBytes: await storageUsedBytes(database, project.owner_id),
      capBytes: storageCapBytes(plan),
    };
    return json({ documents, storage });
  }

  if (req.method === "POST") {
    const unverified = await requireVerifiedEmail(database, userId);
    if (unverified) return unverified;
    const contentType = req.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return json({ error: "Expected multipart/form-data upload." }, { status: 400 });
    }
    const form = await req.formData().catch(() => null);
    if (!form) return json({ error: "Couldn't read upload." }, { status: 400 });

    const projectId = String(form.get("projectId") || "");
    const file = form.get("file");
    if (!projectId || !(file instanceof File)) {
      return json({ error: "projectId and file are required." }, { status: 400 });
    }
    if (!(await hasProjectAccess(userId, projectId))) return json({ error: "Not found" }, { status: 404 });
    { const refused = await refuseUnlessRole(userId, projectId, "edit_plan"); if (refused) return refused; }

    const revisionOf = String(form.get("documentId") || "");
    const revisionId = String(form.get("revisionId") || "");
    const notes = String(form.get("notes") || "").trim();
    if (revisionOf) {
      if (!UUID.test(revisionOf) || !UUID.test(revisionId) || notes.length > 2000) {
        return json({ error: "Invalid version request or notes longer than 2,000 characters." }, { status: 400 });
      }
      const [parent] = await database.sql`
        SELECT d.id FROM documents d JOIN projects p ON p.id = d.project_id
        WHERE d.id = ${revisionOf} AND d.project_id = ${projectId} AND d.deleted_at IS NULL
          AND p.charter_original_document_id IS DISTINCT FROM d.id
      `;
      if (!parent) return json({ error: "This file is unavailable for a new version." }, { status: 404 });
      const [retry] = await database.sql`SELECT version FROM document_versions WHERE id = ${revisionId} AND document_id = ${revisionOf}`;
      if (retry) return json({ version: retry.version });
    }

    const ext = extOf(file.name);
    const allowed = ALLOWED_TYPES[ext];
    if (!allowed) {
      return json(
        { error: "That file type isn't supported. Allowed: PDF, Word, Excel, and common image files." },
        { status: 400 }
      );
    }
    if (file.size > MAX_SIZE_BYTES) {
      return json({ error: "Files are limited to 5MB." }, { status: 400 });
    }

    if (file.size === 0) return json({ error: "The file is empty." }, { status: 400 });

    const [project] = await database.sql`SELECT owner_id FROM projects WHERE id = ${projectId}`;
    const { ok, capBytes, plan } = await canUploadBytes(database, project.owner_id, file.size);
    if (!ok) {
      return json(
        {
          error: `Storage limit reached (${fmtGB(capBytes)} used across your projects). ${
            isPaidPlan(plan) ? "Delete some files to free up room." : "Upgrade for more room, or delete some files."
          }`,
          upgradeRequired: !isPaidPlan(plan),
        },
        { status: 402 }
      );
    }

    const bytes = await file.arrayBuffer();
    const filename = sanitizeFilename(file.name);

    // Blob key = document id, generated up front so the blob write and the
    // DB row share one id. Blob is written first: if that fails, nothing is
    // left behind; if the DB insert fails after, it's an orphaned blob
    // rather than a DB row pointing at nothing.
    const docId = crypto.randomUUID();
    const store = documentsStore();
    await store.set(docId, bytes);

    if (revisionOf) {
      let published: { version: number } | undefined;
      try {
        [published] = await database.sql<{ version: number }>`
          WITH next AS (
            UPDATE documents d SET latest_version = d.latest_version + 1
            FROM projects p
            WHERE d.id = ${revisionOf} AND d.project_id = ${projectId} AND p.id = d.project_id
              AND d.deleted_at IS NULL AND p.charter_original_document_id IS DISTINCT FROM d.id
            RETURNING d.id, d.latest_version
          )
          INSERT INTO document_versions (id, document_id, version, uploaded_by, filename, mime_type, size_bytes, blob_key, notes)
          SELECT ${revisionId}, id, latest_version, ${userId}, ${filename}, ${allowed.mime}, ${file.size}, ${docId}, ${notes || null}
          FROM next RETURNING version
        `;
      } catch (err) {
        // A duplicate request rolls back the counter increment with the insert.
        await store.delete(docId).catch(() => {});
        if (typeof err === "object" && err && "code" in err && err.code === "23505") {
          const [retry] = await database.sql`SELECT version FROM document_versions WHERE id = ${revisionId} AND document_id = ${revisionOf}`;
          if (retry) return json({ version: retry.version });
          return json({ error: "This version request was already used." }, { status: 409 });
        }
        throw err;
      }
      if (published) {
        await logActivity(database, { projectId, entityType: "document", entityId: revisionOf, entityTitle: filename, action: "updated", summary: `uploaded version ${published.version}` }).catch(() => {});
        return json({ version: published.version }, { status: 201 });
      }
      await store.delete(docId).catch(() => {});
      return json({ error: "This file is unavailable for a new version." }, { status: 409 });
    }

    try {
      const [doc] = await database.sql`
        INSERT INTO documents (id, project_id, uploaded_by, filename, mime_type, size_bytes, blob_key)
        VALUES (${docId}, ${projectId}, ${userId}, ${filename}, ${allowed.mime}, ${file.size}, ${docId})
        RETURNING id, filename, mime_type, size_bytes, created_at
      `;
      await logActivity(database, {
        projectId, entityType: "document", entityId: doc.id, entityTitle: doc.filename, action: "created",
      });
      return json({ document: { ...doc, previewable: allowed.previewable } }, { status: 201 });
    } catch (err) {
      await store.delete(docId).catch(() => {});
      throw err;
    }
  }

  if (req.method === "PATCH") {
    const body = await req.json().catch(() => null) as any;
    const id = body?.id;
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, filename FROM documents WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }

    if (body.restore) {
      await database.sql`UPDATE documents SET deleted_at = NULL WHERE id = ${id}`;
      await logActivity(database, {
        projectId: existing.project_id, entityType: "document", entityId: id, entityTitle: existing.filename, action: "restored",
      });
      return json({ ok: true });
    }

    return json({ error: "Unsupported update." }, { status: 400 });
  }

  if (req.method === "DELETE") {
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id required" }, { status: 400 });
    const [existing] = await database.sql`SELECT project_id, filename FROM documents WHERE id = ${id}`;
    if (!existing || !(await hasProjectAccess(userId, existing.project_id))) {
      return json({ error: "Not found" }, { status: 404 });
    }
    { const refused = await refuseUnlessRole(userId, existing.project_id, "edit_plan"); if (refused) return refused; }
    await database.sql`UPDATE documents SET deleted_at = now() WHERE id = ${id}`;
    await logActivity(database, {
      projectId: existing.project_id, entityType: "document", entityId: id, entityTitle: existing.filename, action: "deleted",
    });
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
});

export const config: Config = { path: "/api/documents" };
