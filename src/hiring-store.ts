import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { migrate as migrateBase, migrateModule } from "./migrations.ts";
import { policySchema, resourceProfile, staffingOptions } from "./office.ts";
import { acceptedProfiles, createTaskRun, type TaskEvent } from "./tasks.ts";

const migrations = [
  `
  CREATE TABLE office.hired_resources (
    workspace_id text NOT NULL,
    resource_id text NOT NULL,
    fingerprint text NOT NULL,
    profile jsonb NOT NULL,
    position bigint GENERATED ALWAYS AS IDENTITY,
    PRIMARY KEY (workspace_id, resource_id, fingerprint),
    CHECK (profile->>'id' = resource_id AND profile->>'trial' = 'passed')
  );
`,
];

export function migrate(pool: Pool, target?: number) {
  if (target !== undefined) return migrateBase(pool, target);
  return migrateModule(pool, "hiring", migrations);
}

type Profile = z.infer<typeof resourceProfile>;

function fingerprint(profile: Profile) {
  const {
    id,
    kind,
    revision,
    capabilities,
    permissions,
    location,
    trial,
    action,
  } = profile;
  const fields = [
    id,
    kind,
    revision,
    [...new Set(capabilities)].sort(),
    [...new Set(permissions)].sort(),
    location,
    trial,
    action,
  ];
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

// Solo reciben altas los eventos originales del motor. El historial y la
// vista de proyecto nunca incluyen el perfil reutilizable.
export async function saveHires(db: PoolClient, event: TaskEvent) {
  const profiles = acceptedProfiles(event);
  if (!profiles) throw new Error("INVALID_EVENT");
  // Orden estable para dos proyectos que incorporen varios perfiles a la vez.
  for (const profile of profiles.sort((a, b) => a.id.localeCompare(b.id))) {
    await db.query(
      `INSERT INTO office.hired_resources(workspace_id, resource_id, fingerprint, profile)
       VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
      [event.workspaceId, profile.id, fingerprint(profile), profile],
    );
  }
}

const runPolicy = policySchema.extend({
  staffing: staffingOptions
    .partial({ catalog: true, inventory: true })
    .optional(),
});

// Política del servidor. Omitir el catálogo utiliza los perfiles aprobados de
// la instalación. Una lista explícita, incluso vacía, limita la selección.
async function loadPolicy(
  db: PoolClient,
  workspaceId: string,
  projectId: string,
  input: unknown,
) {
  const parsed = runPolicy.safeParse(input);
  if (!parsed.success) throw new Error("INVALID_POLICY");
  const policy = parsed.data;
  if (policy.workspaceId !== workspaceId || policy.projectId !== projectId)
    throw new Error("FORBIDDEN");
  const settings = policy.staffing ?? {};
  const inventory = settings.inventory ?? {
    workspaceId,
    projectId,
    installed: [],
  };
  if (
    inventory.workspaceId !== workspaceId ||
    inventory.projectId !== projectId
  )
    throw new Error("FORBIDDEN");
  // Con catálogo explícito se prefiere la revisión exacta. También se busca
  // el ID para detectar inventarios antiguos que solo conservan el nombre.
  const allowed = settings.catalog?.map(fingerprint);
  const { rows } = await db.query<{
    resource_id: string;
    fingerprint: string;
    profile: unknown;
  }>(
    `WITH latest AS (
       SELECT DISTINCT ON (resource_id) resource_id, fingerprint, profile
       FROM office.hired_resources
       WHERE workspace_id=$1 AND ($2::text[] IS NULL OR resource_id=ANY($2))
       ORDER BY resource_id, (fingerprint=ANY($3::text[])) DESC, position DESC
     )
     SELECT * FROM latest WHERE $2 IS NOT NULL OR (
       (NOT $4 OR profile->>'location'='local') AND profile->'permissions' <@ $5::jsonb
     ) ORDER BY resource_id LIMIT 501`,
    [
      workspaceId,
      settings.catalog?.map((p) => p.id) ?? null,
      allowed ?? null,
      policy.localOnly,
      JSON.stringify(policy.permissions),
    ],
  );
  if (rows.length > 500) throw new Error("CATALOG_LIMIT");
  const shared: Profile[] = [];
  const installed = new Set(inventory.installed);
  for (const row of rows) {
    installed.delete(row.resource_id);
    if (allowed && !allowed.includes(row.fingerprint)) continue;
    const checked = resourceProfile.safeParse(row.profile);
    if (
      !checked.success ||
      checked.data.id !== row.resource_id ||
      checked.data.trial !== "passed" ||
      fingerprint(checked.data) !== row.fingerprint
    )
      throw new Error("INVALID_PROFILE");
    const profile = checked.data;
    if (policy.localOnly && profile.location !== "local") continue;
    if (profile.permissions.every((p) => policy.permissions.includes(p)))
      shared.push(profile);
  }
  const catalog = settings.catalog ?? shared;
  const local = { ...settings, catalog, inventory };
  const valid = policySchema.safeParse({ ...policy, staffing: local });
  if (!valid.success) throw new Error("INVALID_POLICY");
  for (const profile of shared) installed.add(profile.id);
  return {
    ...policy,
    staffing: {
      ...local,
      inventory: { ...inventory, installed: [...installed] },
    },
  };
}

export type RunOptions = Pick<
  Parameters<typeof createTaskRun>[0],
  "policy" | "proposal" | "maxAttempts"
>;

// El adaptador de proyectos comprueba la identidad y la afiliación antes de
// cada operación. El motor síncrono solo recibe identificadores ya verificados.
export async function createStoredRun(
  db: PoolClient,
  workspaceId: string,
  projectId: string,
  userId: string,
  options: RunOptions,
) {
  const policy = await loadPolicy(db, workspaceId, projectId, options.policy);
  return createTaskRun({
    policy,
    proposal: options.proposal,
    maxAttempts: options.maxAttempts,
    sessionId: userId,
    resolveSession: (id) => ({ workspaceId, projectId, userId: id }),
  });
}
