import type { PoolClient } from "pg";
import { z } from "zod";
import { accessId, createIdentity, type AccessConfig } from "./access.ts";
import { createStoredRun, saveHires, type RunOptions } from "./hiring-store.ts";
import { taskRole } from "./office.ts";
import { taskCommand, type TaskEvent } from "./tasks.ts";
import { transaction, type Database } from "./migrations.ts";

export { migrate } from "./hiring-store.ts";

const ref = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const correlation = z.uuidv4();
const event = z.strictObject({
  schemaVersion: z.literal(1),
  workspaceId: accessId,
  projectId: accessId,
  authorId: accessId,
  taskId: accessId,
  correlationId: correlation,
  commandId: ref,
  version: z.int32().positive(),
  desk: z.int().min(1).max(100),
  role: taskRole,
  state: z.enum([
    "draft",
    "planned",
    "blocked",
    "queued",
    "running",
    "review",
    "uncertain",
    "accepted",
    "failed",
    "cancelled",
    "cancelling",
  ]),
  action: z.union([
    z.literal("created"),
    z.literal("late-result"),
    ...taskCommand.options.map((command) => command.shape.action),
  ]),
  attemptId: ref.optional(),
  evidenceId: ref.optional(),
}) satisfies z.ZodType<TaskEvent>;

export const sceneDesk = event.pick({
  desk: true,
  role: true,
  state: true,
  version: true,
});

async function activate(
  db: PoolClient,
  workspaceId: string,
  projectId: string,
  userId: string,
) {
  await db.query(
    "INSERT INTO office.users (workspace_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
    [workspaceId, userId],
  );
  await db.query(
    `INSERT INTO office.members (workspace_id, project_id, user_id)
    VALUES ($1, $2, $3) ON CONFLICT (workspace_id, project_id, user_id)
    DO UPDATE SET active = true`,
    [workspaceId, projectId, userId],
  );
}

async function append(db: PoolClient, e: TaskEvent) {
  const task = [
    e.workspaceId,
    e.projectId,
    e.correlationId,
    e.taskId,
    e.version,
  ];
  if (
    (e.version === 1) !== (e.action === "created") ||
    (e.action === "created" &&
      (e.state !== "draft" || e.commandId !== e.correlationId))
  )
    throw new Error("INVALID_EVENT");
  const result = await db.query(
    e.version === 1
      ? `INSERT INTO office.tasks (workspace_id, project_id, correlation_id, task_id, version, desk, role)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`
      : `UPDATE office.tasks SET version = $5
         WHERE workspace_id = $1 AND project_id = $2 AND correlation_id = $3 AND task_id = $4
           AND version = $5 - 1 AND desk = $6 AND role = $7`,
    [...task, e.desk, e.role],
  );
  if (result.rowCount !== 1) throw new Error("VERSION_CONFLICT");
  await db.query(
    `INSERT INTO office.events (
    workspace_id, project_id, correlation_id, task_id, version, author_id,
    command_id, action, state, attempt_id, evidence_id
  ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      ...task,
      e.authorId,
      e.commandId,
      e.action,
      e.state,
      e.attemptId,
      e.evidenceId,
    ],
  );
}

export function createPostgresOffice(pool: Database, config: AccessConfig) {
  const identify = createIdentity(config);
  const { workspaceId, isActiveUser } = config;

  function inSession<T>(
    sessionId: string,
    work: (
      db: PoolClient,
      actor: ReturnType<typeof identify>,
      revalidate: () => void,
    ) => Promise<T>,
  ) {
    return transaction(pool, async (db) => {
      const actor = identify(sessionId);
      function revalidate() {
        const current = identify(sessionId);
        if (current.userId !== actor.userId || current.role !== actor.role)
          throw new Error("DENIED");
      }
      const result = await work(db, actor, revalidate);
      // Si la sesión cambió durante la escritura, el propietario de la
      // transacción debe revertir juntos los eventos y las incorporaciones.
      revalidate();
      return result;
    });
  }

  function createProject(sessionId: string, projectId: string) {
    return inSession(sessionId, async (db, actor) => {
      if (actor.role !== "manager" || !accessId.safeParse(projectId).success)
        throw new Error("DENIED");
      const result = await db.query(
        `INSERT INTO office.projects (workspace_id, project_id, manager_id)
        VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
        [workspaceId, projectId, actor.userId],
      );
      if (!result.rowCount) throw new Error("DENIED");
      await activate(db, workspaceId, projectId, actor.userId);
    });
  }

  // El bloqueo compartido mantiene la afiliación hasta cerrar la operación.
  function inProject<T>(
    sessionId: string,
    projectId: string,
    work: (db: PoolClient, userId: string) => Promise<T>,
    managerOnly = false,
  ) {
    return inSession(sessionId, async (db, actor, revalidate) => {
      if (!accessId.safeParse(projectId).success) throw new Error("DENIED");
      const { rows } = await db.query(
        `SELECT p.manager_id FROM office.members m
        JOIN office.projects p USING (workspace_id, project_id)
        WHERE workspace_id = $1 AND project_id = $2 AND m.user_id = $3 AND m.active
        FOR SHARE OF m`,
        [workspaceId, projectId, actor.userId],
      );
      // La sesión puede caducar mientras esperamos el bloqueo de afiliación.
      revalidate();
      if (
        !rows.length ||
        (managerOnly &&
          (actor.role !== "manager" || actor.userId !== rows[0].manager_id))
      )
        throw new Error("DENIED");
      return work(db, actor.userId);
    });
  }

  function requireProject(sessionId: string, projectId: string) {
    return inProject(sessionId, projectId, async (_, userId) => ({
      workspaceId,
      projectId,
      userId,
    }));
  }

  function addMember(sessionId: string, projectId: string, userId: string) {
    return inProject(
      sessionId,
      projectId,
      async (db, manager) => {
        if (
          !accessId.safeParse(userId).success ||
          isActiveUser(workspaceId, userId) !== true
        )
          throw new Error("DENIED");
        if (manager !== userId)
          await activate(db, workspaceId, projectId, userId);
      },
      true,
    );
  }

  function removeMember(sessionId: string, projectId: string, userId: string) {
    return inProject(
      sessionId,
      projectId,
      async (db, manager) => {
        if (!accessId.safeParse(userId).success || manager === userId)
          throw new Error("DENIED");
        const result = await db.query(
          `UPDATE office.members SET active = false
        WHERE workspace_id = $1 AND project_id = $2 AND user_id = $3 AND active`,
          [workspaceId, projectId, userId],
        );
        if (!result.rowCount) throw new Error("DENIED");
      },
      true,
    );
  }

  // Solo lotes del motor de tareas del servidor. Nunca aceptar eventos del cliente.
  async function saveBatch(
    db: PoolClient,
    userId: string,
    projectId: string,
    events: readonly TaskEvent[],
  ) {
    const batch = z.array(event).min(1).safeParse(events);
    if (!batch.success) throw new Error("INVALID_EVENT");
    const run = batch.data[0]?.correlationId;
    for (const [i, e] of batch.data.entries()) {
      if (
        e.workspaceId !== workspaceId ||
        e.projectId !== projectId ||
        e.authorId !== userId ||
        e.correlationId !== run
      )
        throw new Error("DENIED");
      await append(db, e);
      // Zod clona el evento. El original identifica la aprobación del motor.
      if (e.role === "hr" && (e.action === "accept" || e.state === "accepted"))
        await saveHires(db, events[i]!);
    }
  }

  function appendEvents(
    sessionId: string,
    projectId: string,
    events: readonly TaskEvent[],
  ) {
    // Los eventos del motor son inmutables, pero el llamante puede reutilizar la lista.
    const batch = Array.isArray(events) ? [...events] : events;
    return inProject(sessionId, projectId, (db, userId) =>
      saveBatch(db, userId, projectId, batch),
    );
  }

  async function startRun(
    sessionId: string,
    projectId: string,
    options: RunOptions,
  ) {
    const run = await inProject(sessionId, projectId, async (db, userId) => {
      const engine = await createStoredRun(
        db,
        workspaceId,
        projectId,
        userId,
        options,
      );
      await saveBatch(db, userId, projectId, engine.history(userId));
      return engine;
    });

    // No exponer cambios de memoria hasta confirmar la transacción. Si una
    // escritura falla, la instancia no vuelve a servir resultados sin confirmar.
    let serial = Promise.resolve();
    let invalid = false;
    const saved = new WeakSet<TaskEvent>();
    function access<T>(
      session: string,
      work: (db: PoolClient, userId: string) => Promise<T>,
    ) {
      const result = serial.then(async () => {
        if (invalid) throw new Error("RUN_INVALIDATED");
        const value = await inProject(session, projectId, work);
        invalid = false;
        return value;
      });
      serial = result.then(
        () => {},
        () => {},
      );
      return result;
    }

    return {
      dispatch(session: string, input: unknown) {
        return access(session, async (db, userId) => {
          const events = run.dispatch(userId, input);
          const first = events[0]!;
          if (!saved.has(first)) {
            invalid = true;
            await saveBatch(db, userId, projectId, events);
            saved.add(first);
          }
          return structuredClone(events);
        });
      },
      inventory: (session: string) =>
        access(session, async (_, userId) => run.inventory(userId)),
      staffing: (session: string) =>
        access(session, async (_, userId) => run.staffing(userId)),
      history: (session: string) =>
        access(session, async (_, userId) =>
          structuredClone(run.history(userId)),
        ),
      scene: (session: string) =>
        access(session, async (_, userId) => run.scene(userId)),
      changes: (session: string, cursor = 0) =>
        access(session, async (_, userId) => run.changes(userId, cursor)),
    };
  }

  function history(
    sessionId: string,
    projectId: string,
    correlationId: string,
  ) {
    return inProject(sessionId, projectId, async (db) => {
      if (!correlation.safeParse(correlationId).success)
        throw new Error("INVALID_CORRELATION");
      const { rows } = await db.query<{ event: TaskEvent }>(
        `
        SELECT jsonb_strip_nulls(jsonb_build_object(
          'schemaVersion', 1, 'workspaceId', workspace_id, 'projectId', project_id,
          'correlationId', correlation_id, 'taskId', task_id, 'desk', t.desk,
          'role', t.role, 'state', e.state, 'version', e.version, 'action', e.action,
          'authorId', e.author_id, 'commandId', e.command_id,
          'attemptId', e.attempt_id, 'evidenceId', e.evidence_id
        )) AS event
        FROM office.events e
        JOIN office.tasks t USING (workspace_id, project_id, correlation_id, task_id)
        WHERE workspace_id = $1 AND project_id = $2 AND correlation_id = $3
        ORDER BY e.position`,
        [workspaceId, projectId, correlationId],
      );
      return rows.map((row) => row.event);
    });
  }

  return {
    createProject,
    requireProject,
    addMember,
    removeMember,
    appendEvents,
    startRun,
    history,
  };
}
