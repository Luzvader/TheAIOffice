import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { createTaskRun, type TaskEvent } from "./tasks.ts";
import { createPostgresOffice } from "./postgres.ts";
import { createQueue } from "./queue.ts";
import { currentTransaction } from "./migrations.ts";
import type { createOfficePlan } from "./floor-plan.ts";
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

export async function advanceTeam(
  request: ProjectRequest,
  brief: Brief,
  office: OfficePlan,
) {
  const { workspaceId, projectId, userId, role, db } = request;
  if (brief.version > 0) {
    const previous = simulate(
      { workspaceId, projectId },
      { ...brief, version: brief.version - 1 },
      office,
    );
    if (!isDeepStrictEqual(brief.report, previous.report))
      throw new Error("INVALID_REPORT");
  }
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

  // Los identificadores de prueba y el gasto deben coincidir con liquidaciones
  // reales de la cola simulada, también después de restaurar una copia.
  const { rows } = await db.query(
    `
    SELECT attempt_id AS "attemptId", task_id AS "taskId", evidence_id AS "evidenceId", used
    FROM office.queue_attempts WHERE workspace_id=$1 AND project_id=$2 AND correlation_id=$3
      AND user_id=$4 AND state='settled' ORDER BY attempt_id COLLATE "C"`,
    [workspaceId, projectId, correlationId, brief.authorId],
  );
  const expected = evidence
    .map(({ attemptId, taskId, evidenceId, used }) => ({
      attemptId,
      taskId,
      evidenceId,
      used,
    }))
    .sort((a, b) => (a.attemptId < b.attemptId ? -1 : 1));
  if (!isDeepStrictEqual(rows, expected)) throw new Error("INVALID_EVIDENCE");
  return report;
}
