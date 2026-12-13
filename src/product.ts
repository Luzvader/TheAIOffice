import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { accessId } from "./access.ts";
import {
  createIdentityHandler,
  migrateIdentity,
  type ProjectRequest,
} from "./identity.ts";
import { migrateQueue } from "./queue.ts";
import { migrateModule } from "./migrations.ts";
import {
  createOfficePlan,
  officeOptions,
  renderOfficePlan,
} from "./floor-plan.ts";
import { advanceTeam, maxTokens, readReports } from "./team.ts";

export async function migrateProduct(pool: Pool) {
  await migrateIdentity(pool);
  await migrateQueue(pool);
  await migrateModule(pool, "product", [
    `
    CREATE TABLE office.project_offices (
      workspace_id text NOT NULL,
      project_id text NOT NULL,
      seed uuid NOT NULL,
      options jsonb NOT NULL DEFAULT '{}',
      PRIMARY KEY (workspace_id,project_id),
      FOREIGN KEY (workspace_id,project_id) REFERENCES office.projects
    );
    CREATE TABLE office.briefs (
      workspace_id text NOT NULL,
      project_id text NOT NULL,
      author_id text NOT NULL,
      reviewer_id text NOT NULL,
      session_hash text NOT NULL,
      preview_id uuid PRIMARY KEY,
      summary text NOT NULL,
      expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '15 minutes',
      shared_at timestamptz,
      correlation_id uuid,
      version integer NOT NULL DEFAULT 0 CHECK(version BETWEEN 0 AND 4),
      revoked boolean NOT NULL DEFAULT false,
      report jsonb,
      UNIQUE (workspace_id,project_id,correlation_id),
      CHECK (author_id <> reviewer_id),
      CHECK ((version=0)=(shared_at IS NULL)),
      CHECK ((version=0)=(correlation_id IS NULL)),
      CHECK ((version=0)=(report IS NULL)),
      FOREIGN KEY (workspace_id,project_id,author_id) REFERENCES office.members,
      FOREIGN KEY (workspace_id,project_id,reviewer_id) REFERENCES office.members,
      FOREIGN KEY (workspace_id,session_hash,author_id)
        REFERENCES office.web_sessions (workspace_id,session_hash,user_id)
    );
    CREATE FUNCTION office.revoke_briefs() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      UPDATE office.briefs SET revoked=true
       WHERE workspace_id=NEW.workspace_id AND project_id=NEW.project_id
         AND NEW.user_id IN (author_id,reviewer_id) AND version<4 AND NOT revoked;
      RETURN NEW;
    END;
    $$;
    CREATE TRIGGER brief_revoke AFTER UPDATE OF active ON office.members
      FOR EACH ROW WHEN (OLD.active AND NOT NEW.active)
      EXECUTE FUNCTION office.revoke_briefs();
  `,
  ]);
}

const preview = z.strictObject({
  threadId: z.uuidv4(),
  summary: z.string().trim().min(1).max(500),
  reviewerId: accessId,
});
const approval = z.strictObject({
  previewId: z.uuidv4(),
  approved: z.literal(true),
});
const transition = z.strictObject({ version: z.int().min(1).max(3) });

const preferencesChange = z.union([
  officeOptions,
  z.strictObject({ reset: z.literal(true) }),
]);

function mergeOptions(
  current: unknown,
  change: z.infer<typeof preferencesChange>,
) {
  if ("reset" in change) return {};
  const initial = officeOptions.parse(current);
  const agents = new Map(initial.agents?.map((agent) => [agent.desk, agent]));
  for (const patch of change.agents ?? []) {
    agents.set(patch.desk, { ...agents.get(patch.desk), ...patch });
  }
  return { ...initial, ...change, agents: [...agents.values()] };
}

async function office(request: ProjectRequest) {
  const { db, workspaceId, projectId, post, input, userId, route, role } =
    request;
  if (post && (role !== "manager" || route !== "office"))
    throw new Error("DENIED");
  if (post || route === "office/access") {
    if (role !== "manager") return { json: { canEdit: false } };
    const manager = await db.query(
      `
      SELECT 1 FROM office.projects WHERE workspace_id=$1 AND project_id=$2 AND manager_id=$3 FOR SHARE`,
      [workspaceId, projectId, userId],
    );
    if (!post) return { json: { canEdit: !!manager.rowCount } };
    if (!manager.rowCount) throw new Error("DENIED");
  }
  const plan = await projectPlan(
    request,
    post ? preferencesChange.parse(input) : undefined,
  );
  return route === "office.svg"
    ? { svg: renderOfficePlan(plan) }
    : { json: plan };
}

async function projectPlan(
  { db, workspaceId, projectId }: ProjectRequest,
  preferences?: z.infer<typeof preferencesChange>,
) {
  const key = [workspaceId, projectId];
  const { rows } = await db.query(
    `SELECT seed,options FROM office.project_offices WHERE workspace_id=$1 AND project_id=$2
      ${preferences ? "FOR UPDATE" : ""}`,
    key,
  );
  // Si dos solicitudes estrenan la oficina, ambas reciben la semilla ganadora.
  const row =
    rows[0] ??
    (
      await db.query(
        `INSERT INTO office.project_offices AS o (workspace_id,project_id,seed)
     VALUES ($1,$2,$3) ON CONFLICT (workspace_id,project_id)
     DO UPDATE SET seed=o.seed RETURNING seed,options`,
        [...key, randomUUID()],
      )
    ).rows[0];
  if (preferences) {
    row.options = mergeOptions(row.options, preferences);
    await db.query(
      "UPDATE office.project_offices SET options=$3 WHERE workspace_id=$1 AND project_id=$2",
      [...key, row.options],
    );
  }
  return createOfficePlan(workspaceId, projectId, row.seed, row.options);
}

async function requireParticipant(
  request: ProjectRequest,
  participant: string,
) {
  const { workspaceId, projectId, db } = request;
  // La baja también bloquea los encargos. Evitar esperar en orden inverso.
  const result = await db.query(
    `
    SELECT 1 FROM office.members WHERE workspace_id=$1 AND project_id=$2 AND user_id=$3
      AND active FOR SHARE NOWAIT`,
    [workspaceId, projectId, participant],
  );
  if (!result.rowCount) throw new Error("DENIED");
}

async function prepare(request: ProjectRequest) {
  const { workspaceId, projectId, userId, sessionHash, db } = request;
  const { threadId, summary, reviewerId } = preview.parse(request.input);
  if (reviewerId === userId) throw new Error("DENIED");
  await requireParticipant(request, reviewerId);
  const previewId = randomUUID();
  // Comprobar la propiedad del hilo sin leer ni copiar un solo mensaje.
  const result = await db.query(
    `
    INSERT INTO office.briefs (workspace_id,project_id,author_id,session_hash,reviewer_id,preview_id,summary)
    SELECT workspace_id,project_id,user_id,session_hash,$6,$7,$8
      FROM office.private_threads
     WHERE workspace_id=$1 AND project_id=$2 AND user_id=$3 AND session_hash=$4 AND thread_id=$5`,
    [
      workspaceId,
      projectId,
      userId,
      sessionHash,
      threadId,
      reviewerId,
      previewId,
      summary,
    ],
  );
  if (!result.rowCount) throw new Error("DENIED");
  return {
    previewId,
    summary,
    reviewerId,
    maxTokens,
    destination: "local",
    resources: [],
    example: "Alta móvil",
  };
}

const fields = `preview_id,correlation_id AS "correlationId",author_id AS "authorId",
  reviewer_id AS "reviewerId",summary,version,report`;
type Brief = Parameters<typeof advanceTeam>[1] & {
  preview_id: string;
};

async function verifiedReport(request: ProjectRequest, id: string | null) {
  const [report] = await readReports(request, z.uuidv4().parse(id));
  return report;
}

async function advance(
  request: ProjectRequest,
  correlationId?: string,
  action?: string,
) {
  const { workspaceId, projectId, userId, db, sessionHash, input } = request;
  const scope = [workspaceId, projectId];
  let brief: Brief | undefined;
  if (!correlationId) {
    const { previewId } = approval.parse(input);
    const { rows } = await db.query<Brief>(
      `
      SELECT ${fields} FROM office.briefs
       WHERE workspace_id=$1 AND project_id=$2 AND preview_id=$3
         AND author_id=$4 AND session_hash=$5 AND NOT revoked FOR UPDATE`,
      [...scope, previewId, userId, sessionHash],
    );
    brief = rows[0];
    if (!brief) throw new Error("DENIED");
    if (brief.version > 0) return verifiedReport(request, brief.correlationId);
    await requireParticipant(request, brief.reviewerId);
  } else {
    const { version } = transition.parse(input);
    const { rows } = await db.query<Brief>(
      `
      SELECT ${fields} FROM office.briefs
       WHERE workspace_id=$1 AND project_id=$2 AND correlation_id=$3 AND NOT revoked FOR UPDATE`,
      [...scope, correlationId],
    );
    brief = rows[0];
    if (!brief || action !== ["", "object", "correct", "accept"][version])
      throw new Error("DENIED");
    const author = version === 2;
    if (userId !== (author ? brief.authorId : brief.reviewerId))
      throw new Error("DENIED");
    if (brief.version === version + 1)
      return verifiedReport(request, brief.correlationId);
    if (brief.version !== version) throw new Error("DENIED");
    await requireParticipant(
      request,
      author ? brief.reviewerId : brief.authorId,
    );
  }
  const report = await advanceTeam(request, brief, await projectPlan(request));
  const result = await db.query(
    `
    UPDATE office.briefs SET report=$4,version=version+1,correlation_id=$5,
      shared_at=coalesce(shared_at,clock_timestamp())
    WHERE workspace_id=$1 AND project_id=$2 AND preview_id=$3
      AND (version>0 OR expires_at>clock_timestamp())`,
    [...scope, brief.preview_id, report, report.correlationId],
  );
  if (!result.rowCount) throw new Error("DENIED");
  // Antes de confirmar, validar el estado persistido con el mismo contrato
  // que las consultas y los reintentos. Un fallo revierte toda la transición.
  return verifiedReport(request, report.correlationId);
}

async function projectRoute(request: ProjectRequest) {
  const { route, post } = request;
  if (route === "office" || route === "office.svg" || route === "office/access")
    return office(request);
  if (route === "previews" && post) return { json: await prepare(request) };
  const match = /^tasks(?:\/([^/]+)(?:\/(object|correct|accept))?)?$/.exec(
    route,
  );
  if (!match) throw new Error("DENIED");
  const correlationId = z.uuidv4().optional().parse(match[1]);
  if (post) {
    if (correlationId && !match[2]) throw new Error("DENIED");
    return { json: await advance(request, correlationId, match[2]) };
  }
  if (match[2]) throw new Error("DENIED");
  const tasks = await readReports(request, correlationId);
  return { json: correlationId ? tasks[0] : { tasks } };
}

export function createProductHandler(
  pool: Pool,
  config: Parameters<typeof createIdentityHandler>[1],
) {
  return createIdentityHandler(pool, config, async (request) => {
    const result = await projectRoute(request);
    // Las esperas de la base de datos pueden haber dejado obsoleto el rol
    // inicial. Comprobarlo antes de confirmar o publicar cualquier resultado.
    await request.verifyRole();
    return result;
  });
}
