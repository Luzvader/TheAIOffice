import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { accessId, createIdentity, type AccessConfig } from "./access.ts";
import { transaction } from "./migrations.ts";

export { migrateQueue } from "./queue-schema.ts";

const ref = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const tokens = z.int32().nonnegative();
const quotas = z.strictObject({
  projectId: accessId,
  userId: accessId,
  workspaceTokens: tokens,
  projectTokens: tokens,
  userTokens: tokens,
});
const job = z.strictObject({
  attemptId: ref,
  correlationId: z.uuidv4().toLowerCase(),
  taskId: accessId,
  version: z.int32().positive(),
});
const lease = { attemptId: ref, leaseId: z.uuidv4().toLowerCase() };
const receipt = { attemptId: ref, used: tokens, evidenceId: ref };
const operation = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("settle"),
    input: z.strictObject({ ...lease, ...receipt }),
  }),
  z.object({ kind: z.literal("lost"), input: z.strictObject(lease) }),
  z.object({ kind: z.literal("reconcile"), input: z.strictObject(receipt) }),
  z.object({
    kind: z.literal("cancel"),
    input: z.strictObject({ attemptId: ref }),
  }),
]);

type Job = z.infer<typeof job>;
type Scope = { workspaceId: string; projectId: string; userId: string };
type Config = AccessConfig & {
  tokensFor: (task: Scope & Job) => number;
};
type Attempt = Job & {
  userId: string;
  state:
    | "pending"
    | "running"
    | "revoked"
    | "uncertain"
    | "settled"
    | "cancelled";
  tokens: number;
  expiresAt: Date | null;
  used: number | null;
  evidenceId: string | null;
};
type Actor = { userId: string; manager: boolean };

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new Error("INVALID_INPUT");
  return result.data;
}

// Una adjudicación caducada nunca vuelve a estar pendiente, ni siquiera al reiniciar.
const fields = `attempt_id AS "attemptId", user_id AS "userId",
    correlation_id AS "correlationId", task_id AS "taskId", version, tokens,
    expires_at AS "expiresAt", used, evidence_id AS "evidenceId",
    CASE WHEN state = 'running' AND expires_at <= clock_timestamp()
      THEN 'uncertain' ELSE state END AS state`;

async function membership(
  db: PoolClient,
  { workspaceId, projectId, userId }: Scope,
) {
  const { rows } = await db.query<{ manager_id: string }>(
    `
    SELECT p.manager_id FROM office.members m
    JOIN office.projects p USING (workspace_id, project_id)
    WHERE workspace_id=$1 AND project_id=$2 AND user_id=$3 AND m.active
    FOR SHARE OF m`,
    [workspaceId, projectId, userId],
  );
  if (!rows[0]) throw new Error("DENIED");
  return rows[0].manager_id;
}

// Todas las operaciones toman los saldos en el mismo orden para evitar interbloqueos.
function accounts({ workspaceId, projectId, userId }: Scope) {
  return [
    [workspaceId, null, null],
    [workspaceId, projectId, null],
    [workspaceId, null, userId],
  ];
}

async function adjust(db: PoolClient, scope: Scope, delta: number) {
  for (const key of accounts(scope)) {
    const { rowCount } = await db.query(
      `
      UPDATE office.queue_quotas SET available = available + $4
      WHERE workspace_id=$1 AND project_id IS NOT DISTINCT FROM $2
        AND user_id IS NOT DISTINCT FROM $3 AND available + $4 >= 0`,
      [...key, delta],
    );
    if (!rowCount) throw new Error("QUOTA_EXCEEDED");
  }
}

export function createQueue(pool: Pool, config: Config) {
  const identify = createIdentity(config);
  const { workspaceId, tokensFor } = config;

  function inProject<T>(
    sessionId: string,
    projectId: string,
    work: (db: PoolClient, actor: Actor) => Promise<T>,
  ) {
    return transaction(pool, async (db) => {
      const actor = identify(sessionId);
      if (!accessId.safeParse(projectId).success) throw new Error("DENIED");
      const managerId = await membership(db, {
        workspaceId,
        projectId,
        userId: actor.userId,
      });
      return work(db, {
        userId: actor.userId,
        manager: actor.role === "manager" && managerId === actor.userId,
      });
    });
  }

  function provision(sessionId: string, input: unknown) {
    return transaction(pool, async (db) => {
      if (identify(sessionId).role !== "admin") throw new Error("DENIED");
      const limits = parse(quotas, input);
      const scope = {
        workspaceId,
        projectId: limits.projectId,
        userId: limits.userId,
      };
      await membership(db, scope);
      const capacities = [
        limits.workspaceTokens,
        limits.projectTokens,
        limits.userTokens,
      ];
      for (const [i, key] of accounts(scope).entries()) {
        const { rowCount } = await db.query(
          `
          INSERT INTO office.queue_quotas AS q (workspace_id,project_id,user_id,capacity,available)
          VALUES ($1,$2,$3,$4,$4)
          ON CONFLICT (workspace_id,project_id,user_id)
          DO UPDATE SET capacity = excluded.capacity WHERE q.capacity = excluded.capacity`,
          [...key, capacities[i]],
        );
        if (!rowCount) throw new Error("QUOTA_CONFLICT");
      }
    });
  }

  function balance(sessionId: string, projectId: string) {
    return inProject(sessionId, projectId, async (db, { userId }) => {
      const { rows } = await db.query<{ available: number }>(
        `
        SELECT available FROM office.queue_quotas WHERE workspace_id=$1 AND user_id=$2`,
        [workspaceId, userId],
      );
      return rows[0]?.available ?? 0;
    });
  }

  function list(sessionId: string, projectId: string) {
    return inProject(sessionId, projectId, async (db, { userId, manager }) => {
      const { rows } = await db.query<Attempt>(
        `
        SELECT ${fields} FROM office.queue_attempts
        WHERE workspace_id=$1 AND project_id=$2 AND (user_id=$3 OR $4)
        ORDER BY enqueued_at, attempt_id`,
        [workspaceId, projectId, userId, manager],
      );
      return rows;
    });
  }

  function enqueue(sessionId: string, projectId: string, input: unknown) {
    return inProject(sessionId, projectId, async (db, { userId }) => {
      const request = parse(job, input);
      const { correlationId, taskId, version, attemptId } = request;
      const task = [workspaceId, projectId, correlationId, taskId, version];
      // Solo un evento de cola vigente del motor autoriza una reserva nueva.
      const current = await db.query<{ author_id: string }>(
        `
        SELECT e.author_id FROM office.tasks t
        JOIN office.events e USING (workspace_id,project_id,correlation_id,task_id,version)
        WHERE workspace_id=$1 AND project_id=$2 AND correlation_id=$3 AND task_id=$4
          AND version=$5 AND e.action='queue' AND e.state='queued'
        FOR UPDATE OF t`,
        task,
      );
      const previous = await db.query<Attempt>(
        `
        SELECT ${fields} FROM office.queue_attempts
        WHERE workspace_id=$1 AND project_id=$2 AND attempt_id=$3`,
        [workspaceId, projectId, attemptId],
      );
      const prior = previous.rows[0];
      if (prior) {
        if (prior.userId !== userId) throw new Error("DENIED");
        if (
          prior.correlationId !== correlationId ||
          prior.taskId !== taskId ||
          prior.version !== version
        )
          throw new Error("IDEMPOTENCY_CONFLICT");
        return prior;
      }
      if (!current.rows[0]) throw new Error("INVALID_TASK");
      if (current.rows[0].author_id !== userId) throw new Error("DENIED");
      const scope = { workspaceId, projectId, userId };
      const amount = tokensFor({ ...scope, ...request });
      if (!tokens.positive().safeParse(amount).success)
        throw new Error("POLICY");
      const { rows } = await db.query<Attempt>(
        `
        INSERT INTO office.queue_attempts (
          workspace_id,project_id,correlation_id,task_id,version,user_id,attempt_id,tokens
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT DO NOTHING RETURNING ${fields}`,
        [...task, userId, attemptId, amount],
      );
      if (!rows[0]) throw new Error("ATTEMPT_CONFLICT");
      await adjust(db, scope, -amount);
      return rows[0];
    });
  }

  function claim(sessionId: string, projectId: string) {
    return inProject(sessionId, projectId, async (db, { userId }) => {
      const { rows } = await db.query<Job & { tokens: number }>(
        `
        SELECT q.attempt_id AS "attemptId", q.correlation_id AS "correlationId",
          q.task_id AS "taskId", q.version, q.tokens
        FROM office.queue_attempts q
        JOIN office.tasks t USING (workspace_id,project_id,correlation_id,task_id,version)
        WHERE workspace_id=$1 AND project_id=$2 AND q.user_id=$3 AND q.state='pending'
        ORDER BY q.enqueued_at, q.attempt_id LIMIT 1 FOR UPDATE OF q,t SKIP LOCKED`,
        [workspaceId, projectId, userId],
      );
      if (!rows[0]) return null;
      const { tokens: reserved, ...request } = rows[0];
      if (
        tokensFor({ workspaceId, projectId, userId, ...request }) !== reserved
      )
        throw new Error("POLICY");
      const result = await db.query<Attempt & { leaseId: string }>(
        `
        UPDATE office.queue_attempts SET state='running',
          lease_id=gen_random_uuid(), expires_at=clock_timestamp()+interval '60 seconds'
        WHERE workspace_id=$1 AND project_id=$2 AND attempt_id=$3
        RETURNING ${fields},lease_id AS "leaseId"`,
        [workspaceId, projectId, request.attemptId],
      );
      return result.rows[0]!;
    });
  }

  function finish(
    sessionId: string,
    projectId: string,
    kind: string,
    input: unknown,
  ) {
    return inProject(sessionId, projectId, async (db, actor) => {
      const op = parse(operation, { kind, input });
      const key = [workspaceId, projectId, op.input.attemptId];
      const { rows } = await db.query<
        Attempt & { leaseId: string | null; resolution: string | null }
      >(
        `
        WITH locked AS MATERIALIZED (
          SELECT * FROM office.queue_attempts
          WHERE workspace_id=$1 AND project_id=$2 AND attempt_id=$3 FOR UPDATE
        )
        SELECT ${fields}, lease_id AS "leaseId",resolution FROM locked`,
        key,
      );
      const attempt = rows[0];
      if (!attempt) throw new Error("DENIED");
      if ("leaseId" in op.input) {
        if (
          attempt.userId !== actor.userId ||
          attempt.leaseId !== op.input.leaseId
        )
          throw new Error("DENIED");
      } else if (!actor.manager) throw new Error("DENIED");

      if (op.kind === "lost") {
        // La caducidad proyecta incertidumbre. Una pérdida confirmada debe persistirla.
        if (attempt.state !== "running" && attempt.state !== "uncertain")
          throw new Error("INVALID_STATE");
        await db.query(
          `UPDATE office.queue_attempts SET state='uncertain'
          WHERE state='running' AND workspace_id=$1 AND project_id=$2 AND attempt_id=$3`,
          key,
        );
        return;
      }

      const { used, evidenceId } =
        op.kind === "cancel" ? { used: 0, evidenceId: null } : op.input;
      if (used > attempt.tokens) throw new Error("INVALID_USAGE");
      if (attempt.resolution) {
        if (
          attempt.resolution !== op.kind ||
          attempt.used !== used ||
          attempt.evidenceId !== evidenceId
        )
          throw new Error("RESOLUTION_CONFLICT");
        return;
      }
      const allowed = {
        settle: ["running"],
        reconcile: ["uncertain"],
        cancel: ["pending", "revoked"],
      };
      if (!allowed[op.kind].includes(attempt.state))
        throw new Error("INVALID_STATE");

      await adjust(
        db,
        { workspaceId, projectId, userId: attempt.userId },
        attempt.tokens - used,
      );
      await db.query(
        `
        UPDATE office.queue_attempts
        SET state=$4, used=$5, evidence_id=$6, resolved_by=$7, resolution=$8
        WHERE workspace_id=$1 AND project_id=$2 AND attempt_id=$3`,
        [
          ...key,
          op.kind === "cancel" ? "cancelled" : "settled",
          used,
          evidenceId,
          actor.userId,
          op.kind,
        ],
      );
    });
  }

  return {
    provision,
    balance,
    list,
    enqueue,
    claim,
    lost: (sessionId: string, projectId: string, input: unknown) =>
      finish(sessionId, projectId, "lost", input),
    settle: (sessionId: string, projectId: string, input: unknown) =>
      finish(sessionId, projectId, "settle", input),
    reconcile: (sessionId: string, projectId: string, input: unknown) =>
      finish(sessionId, projectId, "reconcile", input),
    cancel: (sessionId: string, projectId: string, attemptId: string) =>
      finish(sessionId, projectId, "cancel", { attemptId }),
  };
}
