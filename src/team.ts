import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { createTaskRun, type TaskEvent } from "./tasks.ts";
import { createPostgresOffice } from "./postgres.ts";
import { createQueue } from "./queue.ts";
import { currentTransaction } from "./migrations.ts";
import { z } from "zod";
import { accessId } from "./access.ts";
import { createOfficePlan } from "./floor-plan.ts";
import type { ProjectRequest } from "./identity.ts";

export const maxTokens = 60;
const perAttempt = 10;
const objection =
  "QA solo acredita el alta válida. Añadir la prueba sin correo y comprobar que se muestra el error.";
const roles = [
  ["plan", null, "ceo", maxTokens, "Entregar el flujo y la revisión"],
  ["ux", "plan", "leader", 40, "Coordinar diseño y pruebas"],
  ["design", "ux", "specialist", 10, "Etiquetar el campo y su error"],
  ["qa", "ux", "specialist", 20, "Probar el alta válida y sin correo"],
  ["audit", "plan", "auditor", 10, "Contrastar las pruebas con los criterios"],
] as const;
type OfficePlan = ReturnType<typeof createOfficePlan>;
type Position = (typeof roles)[number][0];
type Brief = {
  authorId: string;
  reviewerId: string;
  summary: string;
  correlationId: string | null;
  version: number;
  report: unknown;
};

// Ejecutor de ejemplo para el alta móvil. Los casos son locales y reproducibles.
function exercise(task: Position, corrected: boolean) {
  const signup = (email: string) =>
    email.trim() ? "Continuar" : "Falta el correo";
  switch (task) {
    case "plan":
      return "El CEO encarga el alta móvil al equipo de UX.";
    case "ux":
      return "La líder de UX abre dos puestos temporales, Diseño y QA.";
    case "design":
      return "Campo Correo con botón Continuar y mensaje Falta el correo.";
    case "audit":
      return objection;
    case "qa": {
      const positive = signup("prueba@example.invalid");
      if (positive !== "Continuar") throw new Error("INVALID_TEST");
      if (!corrected) return "Alta válida → " + positive;
      const negative = signup("");
      if (negative !== "Falta el correo") throw new Error("INVALID_TEST");
      return "Alta válida → " + positive + ". Alta sin correo → " + negative;
    }
  }
}

function receipt(
  taskId: Position,
  attemptId: string,
  corrected: boolean,
  agentId: string,
  summary: string,
) {
  const result = exercise(taskId, corrected);
  const used = taskId === "qa" || taskId === "audit" ? 7 : 8;
  const evidenceId = createHash("sha256")
    .update(JSON.stringify([attemptId, taskId, agentId, summary, result, used]))
    .digest("hex");
  return { taskId, agentId, attemptId, evidenceId, result, used };
}

// Las cuatro etapas del ejemplo son deterministas. Al reanudar, el motor
// reproduce las decisiones ya guardadas antes de permitir la siguiente.
function simulate(
  scope: { workspaceId: string; projectId: string },
  brief: Brief,
  office: OfficePlan,
) {
  const { authorId, reviewerId, summary, version } = brief;
  const members = [authorId, reviewerId];
  const permissions = ["read", "draft", "review"];
  const run = createTaskRun({
    policy: {
      ...scope,
      members,
      tokenLimit: maxTokens,
      permissions,
      localOnly: true,
      models: [
        {
          id: "sample",
          location: "local",
          efforts: ["low"],
          costPerMillion: 0,
        },
      ],
    },
    proposal: {
      ...scope,
      tasks: roles.map(([id, parentId, role, limit, acceptance]) => ({
        id,
        parentId,
        role,
        limit,
        acceptance,
        goal: summary,
        tokens: perAttempt,
        effort: "low",
        localOnly: true,
        permissions:
          role === "auditor"
            ? ["read", "review"]
            : role === "ceo"
              ? permissions
              : ["read", "draft"],
      })),
    },
    maxAttempts: 2,
    sessionId: authorId,
    resolveSession: (userId) => ({ ...scope, userId }),
  });
  const correlationId =
    brief.correlationId ?? run.history(authorId)[0]!.correlationId;
  const evidence: ReturnType<typeof receipt>[] = [];
  const versions = new Map<string, number>();
  function command(
    taskId: Position,
    action: TaskEvent["action"],
    details: { attemptId?: string; evidenceId?: string } = {},
  ) {
    const expectedVersion = versions.get(taskId) ?? 1;
    const user =
      action === "correct" || action === "accept" ? reviewerId : authorId;
    run.dispatch(user, {
      schemaVersion: 1,
      commandId: taskId + "-" + expectedVersion,
      taskId,
      expectedVersion,
      action,
      ...details,
    });
    versions.set(taskId, expectedVersion + 1);
  }
  function execute(taskId: Position, corrected = false) {
    command(taskId, "queue");
    const attemptId = [correlationId, taskId, versions.get(taskId)].join("-");
    command(taskId, "start", { attemptId });
    const seat = roles.findIndex(([id]) => id === taskId);
    const item = receipt(
      taskId,
      attemptId,
      corrected,
      office.agents[seat]!.id,
      summary,
    );
    command(taskId, "submit", { attemptId, evidenceId: item.evidenceId });
    evidence.push(item);
  }
  for (const [id] of roles) command(id, "plan");
  for (const [id] of roles) execute(id);
  const boundaries = [0, run.history(authorId).length];
  if (version >= 1) {
    command("qa", "correct");
    boundaries.push(run.history(authorId).length);
  }
  if (version >= 2) {
    execute("qa", true);
    boundaries.push(run.history(authorId).length);
  }
  if (version === 3) {
    for (const [id] of [...roles].reverse()) command(id, "accept");
  }

  const events = run.history(authorId).map((e) => ({
    ...e,
    correlationId,
    commandId: e.action === "created" ? correlationId : e.commandId,
  }));
  const next = version + 1;
  return {
    events,
    offset: boundaries[version]!,
    report: {
      officeId: office.id,
      correlationId,
      authorId,
      reviewerId,
      summary,
      version: next,
      state: next === 2 ? "changes" : next === 4 ? "accepted" : "review",
      ...(next >= 2 && { objection }),
      ...(next === 4 && {
        delivery:
          "El CEO entrega el flujo de alta móvil revisado con pruebas de alta válida y sin correo.",
      }),
      used: evidence.reduce((total, row) => total + row.used, 0),
      evidence,
    },
  };
}

const reportSchema = z.strictObject({
  officeId: z.string().regex(/^office-[0-9a-f]{24}$/),
  correlationId: z.uuidv4(),
  authorId: accessId,
  reviewerId: accessId,
  summary: z.string().min(1).max(500),
  version: z.int().min(1).max(4),
  state: z.enum(["review", "changes", "accepted"]),
  objection: z.string().max(500).optional(),
  delivery: z.string().max(500).optional(),
  used: z.int().min(0).max(maxTokens),
  evidence: z
    .array(
      z.strictObject({
        taskId: accessId,
        agentId: z.string().regex(/^agent-[0-9a-f]{24}$/),
        attemptId: z.string().max(128),
        evidenceId: z.string().regex(/^[0-9a-f]{64}$/),
        result: z.string().max(500),
        used: z.int().min(0).max(perAttempt),
      }),
    )
    .min(5)
    .max(6),
});

function reconstruct(
  { workspaceId, projectId }: ProjectRequest,
  brief: Brief,
  office: OfficePlan,
) {
  const snapshot = reportSchema.parse(brief.report);
  const previous = simulate(
    { workspaceId, projectId },
    { ...brief, version: brief.version - 1 },
    office,
  );
  if (!isDeepStrictEqual(snapshot, previous.report))
    throw new Error("INVALID_REPORT");
  return previous;
}

// Leer la ficha, la semilla y todos los justificantes en una misma instantánea.
// Las lecturas usan el resumen publicado, que debe coincidir con las huellas de
// los eventos y de la cola. Nunca proyectar directamente un JSON restaurado.
export async function readReports(
  request: ProjectRequest,
  correlationId?: string,
) {
  const { workspaceId, projectId, db } = request;
  const { rows } = await db.query<
    Brief & {
      seed: string;
      revoked: boolean;
      tasks: unknown;
      events: unknown;
      receipts: unknown;
    }
  >(
    `
    SELECT b.author_id AS "authorId", b.reviewer_id AS "reviewerId",
           b.correlation_id AS "correlationId", b.version, b.revoked, b.report,
           b.report->>'summary' AS summary, o.seed,
      (SELECT jsonb_agg(jsonb_build_array(t.task_id,t.desk,t.role,t.version) ORDER BY t.desk)
       FROM office.tasks t
       WHERE t.workspace_id=b.workspace_id AND t.project_id=b.project_id
         AND t.correlation_id=b.correlation_id) AS tasks,
      (SELECT jsonb_agg(jsonb_build_array(
         e.task_id,e.version,e.author_id,e.command_id,e.action,e.state,
         e.attempt_id,e.evidence_id
       ) ORDER BY e.position)
       FROM office.events e
       WHERE e.workspace_id=b.workspace_id AND e.project_id=b.project_id
         AND e.correlation_id=b.correlation_id) AS events,
      (SELECT jsonb_agg(jsonb_build_array(
         q.attempt_id,q.task_id,q.version,q.user_id,q.tokens,q.state,
         q.resolved_by,q.resolution,q.evidence_id,q.used
       ) ORDER BY q.attempt_id COLLATE "C")
       FROM office.queue_attempts q
       WHERE q.workspace_id=b.workspace_id AND q.project_id=b.project_id
         AND q.correlation_id=b.correlation_id) AS receipts
    FROM office.briefs b LEFT JOIN office.project_offices o USING(workspace_id,project_id)
    WHERE b.workspace_id=$1 AND b.project_id=$2 AND b.version>0
      AND ($3::uuid IS NULL OR b.correlation_id=$3)
    ORDER BY b.shared_at DESC,b.correlation_id`,
    [workspaceId, projectId, correlationId],
  );
  if (!rows.length) {
    if (correlationId) throw new Error("DENIED");
    return [];
  }
  const office = createOfficePlan(workspaceId, projectId, rows[0]!.seed);
  return rows.map((brief) => {
    const { events, report } = reconstruct(request, brief, office);
    const latest = new Map(events.map((event) => [event.desk, event]));
    const tasks = [...latest.values()]
      .sort((a, b) => a.desk - b.desk)
      .map((e) => [e.taskId, e.desk, e.role, e.version]);
    const history = events.map((e) => [
      e.taskId,
      e.version,
      e.authorId,
      e.commandId,
      e.action,
      e.state,
      e.attemptId ?? null,
      e.evidenceId ?? null,
    ]);
    // Cada evento de encolado determina la versión y el titular del intento.
    // Se comparan todas las filas, incluidos intentos inesperados o sin cerrar.
    const queued = events.filter((e) => e.action === "queue");
    const receipts = queued
      .map((event, index) => {
        const item = report.evidence[index]!;
        return [
          item.attemptId,
          event.taskId,
          event.version,
          event.authorId,
          perAttempt,
          "settled",
          event.authorId,
          "settle",
          item.evidenceId,
          item.used,
        ];
      })
      .sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
    if (
      !isDeepStrictEqual(tasks, brief.tasks) ||
      !isDeepStrictEqual(history, brief.events) ||
      !isDeepStrictEqual(receipts, brief.receipts)
    )
      throw new Error("INVALID_EVIDENCE");
    return brief.revoked ? { ...report, state: "revoked" } : report;
  });
}

export async function advanceTeam(
  request: ProjectRequest,
  brief: Brief,
  office: OfficePlan,
) {
  const { workspaceId, projectId, userId, role, db } = request;
  if (brief.version > 0) reconstruct(request, brief, office);
  const { events, offset, report } = simulate(
    { workspaceId, projectId },
    brief,
    office,
  );
  const { correlationId, evidence } = report;
  const config = {
    workspaceId,
    resolveSession: () => ({ workspaceId, userId, role }),
    isActiveUser: (workspace: string, id: string) =>
      workspace === workspaceId && id === userId,
  };
  const transaction = currentTransaction(db);
  const repo = createPostgresOffice(transaction, config);
  const prior = await repo.history(userId, projectId, correlationId);
  if (!isDeepStrictEqual(prior, events.slice(0, offset)))
    throw new Error("INVALID_HISTORY");

  // Un intento solo se autoriza en la versión concreta del plan aprobado.
  const queue = createQueue(transaction, {
    ...config,
    tokensFor: (job) => {
      if (
        job.correlationId !== correlationId ||
        job.attemptId !== [correlationId, job.taskId, job.version].join("-") ||
        !evidence.some(
          (e) => e.attemptId === job.attemptId && e.taskId === job.taskId,
        )
      )
        throw new Error("INVALID_ATTEMPT");
      return perAttempt;
    },
  });
  for (const event of events.slice(offset)) {
    await repo.appendEvents(userId, projectId, [event]);
    if (event.action !== "queue") continue;
    const { taskId, version } = event;
    const attemptId = [correlationId, taskId, version].join("-");
    const { used, evidenceId } = evidence.find(
      (e) => e.attemptId === attemptId,
    )!;
    await queue.enqueue(userId, projectId, {
      correlationId,
      taskId,
      version,
      attemptId,
    });
    const lease = await queue.claim(userId, projectId, attemptId);
    if (lease?.attemptId !== attemptId) throw new Error("QUEUE_BUSY");
    await queue.settle(userId, projectId, {
      attemptId,
      leaseId: lease.leaseId,
      used,
      evidenceId,
    });
  }

  return report;
}
