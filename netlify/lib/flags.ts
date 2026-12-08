// R6 (R6-PACKAGE §2.1): the release's two switches live in the
// feature_flags table — one row per concern, seeded 'legacy' by the R6
// migration. Flags are read per request and never cached beyond the
// invocation: a flag that takes minutes to propagate is a rollback that
// isn't one (the same argument §5.4 accepted for session revocation, and
// SR-3.4's per-request rule for membership). Fail-closed to today: a
// missing row, a missing table, or an unrecognised value resolves to
// 'legacy', so deploying the code with the migration unapplied — or the
// rows unseeded — is indistinguishable from the previous release.
//
//   access_mode:       'legacy' | 'v2'           (Flip 1)
//   owner_resolution:  'legacy' | 'member_first' (Flip 2)
//   roles_mode:        'off' | 'on'              (five roles, Dec 2026)
//
// Flips are data steps (one UPDATE through the owner-level route), never
// deploys; environment variables were rejected because Netlify functions
// snapshot env at deploy time, which would make a rollback a redeploy.

export type AccessMode = "legacy" | "v2";
export type OwnerResolution = "legacy" | "member_first";

async function readFlag(database: any, key: string): Promise<string | null> {
  try {
    const [row] = await database.sql`SELECT value FROM feature_flags WHERE key = ${key}`;
    return typeof row?.value === "string" ? row.value : null;
  } catch {
    // Table missing (migration not yet applied) — legacy, by design.
    return null;
  }
}

export async function getAccessMode(database: any): Promise<AccessMode> {
  return (await readFlag(database, "access_mode")) === "v2" ? "v2" : "legacy";
}

export type RolesMode = "off" | "on";

/** Five roles: 'on' only when the row says exactly 'on'. Anything else,
 *  including a missing row or table, is 'off' (today's behaviour). */
export async function getRolesMode(database: any): Promise<RolesMode> {
  return (await readFlag(database, "roles_mode")) === "on" ? "on" : "off";
}

export async function getOwnerResolution(database: any): Promise<OwnerResolution> {
  return (await readFlag(database, "owner_resolution")) === "member_first" ? "member_first" : "legacy";
}

/** Test/drill helper: set a flag. Production flips go through the
 *  owner-level SQL route and the release record, never through app code. */
export async function setFlagForTests(database: any, key: string, value: string): Promise<void> {
  await database.sql`
    INSERT INTO feature_flags (key, value) VALUES (${key}, ${value})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `;
}
