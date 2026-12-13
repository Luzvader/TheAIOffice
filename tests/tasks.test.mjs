import test from "node:test";
import assert from "node:assert/strict";
import { createTaskRun } from "../src/tasks.ts";
import proposal from "../examples/plan.json" with { type: "json" };
import policy from "../examples/project.json" with { type: "json" };

function setup(options = {}) {
  const members = new Map(
    ["ines", "leo"].map((userId) => [
      userId,
      {
        userId,
        workspaceId: policy.workspaceId,
        projectId: policy.projectId,
      },
    ]),
  );
  const run = createTaskRun({
    policy,
    proposal,
    sessionId: "ines",
    resolveSession: (id) => members.get(id),
    ...options,
  });
  let sequence = 0;
  const last = (taskId) =>
    run.history("ines").findLast((e) => e.taskId === taskId);
  function send(taskId, action, fields = {}, session = "ines") {
    return run.dispatch(session, {
      schemaVersion: 1,
      commandId: "c-" + ++sequence,
      taskId,
      action,
      expectedVersion: last(taskId)?.version ?? 1,
      ...fields,
    });
  }
  function start(taskId, attemptId = "try-" + taskId) {
    if (last(taskId).state === "draft") send(taskId, "plan");
    send(taskId, "queue");
    send(taskId, "start", { attemptId });
    return { attemptId };
  }
  return { run, members, send, last, start };
}

test("dos oficinas con los mismos puestos tienen límites independientes de los intentos y eventos", () => {
  function office(projectId, agentLimit) {
    return setup({
      policy: { ...policy, projectId, agentLimit },
      proposal: { ...proposal, projectId },
      resolveSession: (userId) => ({
        userId,
        projectId,
        workspaceId: policy.workspaceId,
      }),
    });
  }
  const first = office("portal", 5);
  const initial = first.run.scene("leo");
  assert.throws(() => office("web", 4), /AGENT_LIMIT/);
  const second = office("web", 6);
  assert.deepEqual(second.run.scene("leo"), initial);
  const attempt = first.start("plan");
  first.send("plan", "fail", attempt);
  first.start("plan", "retry");
  assert.ok(first.run.history("ines").length > initial.length);
  assert.equal(first.run.scene("ines").length, 5);
  assert.deepEqual(second.run.scene("leo"), initial);
});

test("un plan válido abre borradores con autor, versión y correlación únicos por ejecución", () => {
  const { run } = setup();
  const events = run.history("leo");
  assert.equal(events.length, 5);
  for (const [i, event] of events.entries()) {
    assert.equal(event.authorId, "ines");
    assert.equal(event.workspaceId, policy.workspaceId);
    assert.equal(event.projectId, policy.projectId);
    assert.equal(event.taskId, proposal.tasks[i].id);
    assert.equal(event.schemaVersion, 1);
    assert.equal(event.version, 1);
    assert.equal(event.state, "draft");
    assert.equal(event.correlationId, events[0].correlationId);
  }
  assert.notEqual(
    events[0].correlationId,
    setup().run.history("ines")[0].correlationId,
  );
  const invalid = structuredClone(proposal);
  invalid.tasks[2].localOnly = false;
  assert.throws(() => setup({ proposal: invalid }), /LOCAL_ONLY/);
});

test("vista y cambios exponen solo los cuatro campos públicos, sin texto ni referencias", () => {
  const plan = structuredClone(proposal);
  plan.tasks[0].goal = "CENTINELA";
  const { run, start, send } = setup({ proposal: plan });
  const initial = run.scene("leo");
  const attempt = start("plan");
  send("plan", "submit", { ...attempt, evidenceId: "centinela" });
  const changes = run.changes("leo", initial.length);
  assert.deepEqual(
    changes,
    ["planned", "queued", "running", "review"].map((state, i) => ({
      desk: 1,
      role: "ceo",
      state,
      version: i + 2,
    })),
  );
  assert.deepEqual(run.scene("leo"), [changes.at(-1), ...initial.slice(1)]);
  assert.deepEqual(run.changes("ines", 9), []);
  assert.doesNotMatch(JSON.stringify(run.changes("leo", 0)), /centinela/i);
  assert.throws(() => run.changes("leo", -1), /INVALID_CURSOR/);
  assert.throws(() => run.changes("leo", 10), /INVALID_CURSOR/);
  initial[2].state = "accepted";
  assert.equal(run.scene("ines")[2].state, "draft");
});

test("se comprueba el alcance incluso al reproducir eventos y comandos ya aceptados", () => {
  const { members, run, send } = setup();
  const command = {
    schemaVersion: 1,
    commandId: "one",
    expectedVersion: 1,
    action: "plan",
    taskId: "plan",
  };
  run.dispatch("ines", command);
  for (const patch of [
    { workspaceId: "other" },
    { projectId: "other" },
    { userId: "otro" },
  ]) {
    members.set("wrong", { ...members.get("ines"), ...patch });
    assert.throws(() => run.scene("wrong"), /FORBIDDEN/);
    assert.throws(() => run.changes("wrong", 0), /FORBIDDEN/);
    assert.throws(() => run.history("wrong"), /FORBIDDEN/);
    assert.throws(() => run.dispatch("wrong", command), /FORBIDDEN/);
  }
  assert.throws(
    () => send("plan", "queue", { authorId: "leo" }),
    /INVALID_COMMAND/,
  );
  assert.throws(
    () => send("plan", "queue", { schemaVersion: 2 }),
    /INVALID_COMMAND/,
  );
  members.delete("ines");
  assert.throws(() => run.dispatch("ines", command), /FORBIDDEN/);
  assert.throws(() => setup({ sessionId: "otro" }), /FORBIDDEN/);
});

test("un bloqueo no admite intentos, ni saltos de fase ni eventos parciales", () => {
  const { send, run, last } = setup();
  assert.throws(() => send("x", "plan"), /UNKNOWN_TASK/);
  assert.throws(() => send("plan", "accept"), /TRANSITION/);
  send("plan", "plan");
  send("plan", "block");
  assert.throws(() => send("plan", "queue"), /TRANSITION/);
  assert.throws(() => send("plan", "start", { attemptId: "a" }), /TRANSITION/);
  assert.equal(run.history("ines").length, 7);
  send("plan", "unblock");
  assert.equal(last("plan").state, "planned");
});

test("repetir el mismo comando devuelve el resultado original y detecta cambios de contenido o actor", () => {
  const { run, send } = setup();
  const key = { commandId: "uno", expectedVersion: 1 };
  const receipt = send("plan", "plan", key);
  send("plan", "queue");
  assert.deepEqual(send("plan", "plan", key), receipt);
  assert.throws(() => send("plan", "cancel", key), /IDEMPOTENCY/);
  assert.throws(() => send("plan", "plan", key, "leo"), /IDEMPOTENCY/);
  assert.equal(run.history("ines").length, 7);
});

test("de dos decisiones sobre la misma versión solo se aplica una", () => {
  const { send, last } = setup();
  send("plan", "plan");
  send("plan", "block", { expectedVersion: 2 });
  assert.throws(() => send("plan", "queue", { expectedVersion: 2 }), /VERSION/);
  assert.equal(last("plan").state, "blocked");
  assert.equal(last("plan").version, 3);
});

test("un intento incierto conserva su identidad y solo se reintenta tras probar que no hubo efecto", () => {
  const { send, last, start } = setup();
  const first = start("plan");
  send("plan", "lost", first);
  assert.equal(last("plan").state, "uncertain");
  assert.throws(() => send("plan", "queue"), /TRANSITION/);
  assert.throws(() => send("plan", "no-effect", first), /INVALID_COMMAND/);
  send("plan", "no-effect", { ...first, evidenceId: "absent" });
  send("plan", "queue");
  assert.throws(() => send("plan", "start", first), /ATTEMPT/);
  send("plan", "start", { attemptId: "new" });
  assert.throws(
    () => send("plan", "submit", { ...first, evidenceId: "outdated" }),
    /ATTEMPT/,
  );
  send("plan", "lost", { attemptId: "new" });
  send("plan", "submit", { attemptId: "new", evidenceId: "recovered" });
  assert.equal(last("plan").state, "review");
});

test("corrección, segunda entrega y revisión independiente antes de cerrar", () => {
  const { send, last, start } = setup();
  send("plan", "plan");
  const attempt = start("audit");
  assert.throws(
    () => send("audit", "submit", { ...attempt, evidenceId: "r" }, "leo"),
    /FORBIDDEN/,
  );
  send("audit", "submit", { ...attempt, evidenceId: "r" });
  assert.throws(() => send("audit", "accept"), /SELF_REVIEW/);
  send("audit", "correct", {}, "leo");
  const retry = start("audit", "retry");
  send("audit", "submit", { ...retry, evidenceId: "revised" });
  send("audit", "accept", {}, "leo");
  assert.equal(last("audit").state, "accepted");
  assert.equal(last("audit").authorId, "leo");
  assert.throws(() => send("audit", "cancel"), /TRANSITION/);
});

test("el superior solo acepta el resultado cuando todos los hijos han sido aceptados", () => {
  const { send, last, start } = setup();
  for (const id of ["plan", "ux", "design", "qa", "audit"]) {
    const attempt = start(id);
    send(id, "submit", { ...attempt, evidenceId: "result-" + id });
  }
  assert.throws(() => send("plan", "accept", {}, "leo"), /CHILDREN/);
  assert.throws(() => send("ux", "accept", {}, "leo"), /CHILDREN/);
  for (const id of ["qa", "design", "audit", "ux", "plan"])
    send(id, "accept", {}, "leo");
  assert.equal(last("plan").state, "accepted");
});

test("el fallo por agotamiento de intentos es definitivo", () => {
  const { send, last, start } = setup({ maxAttempts: 2 });
  send("plan", "plan");
  const attempt = start("audit");
  send("audit", "fail", attempt);
  assert.equal(last("audit").state, "planned");
  send("audit", "fail", start("audit", "second"));
  assert.equal(last("audit").state, "failed");
  assert.throws(() => send("audit", "queue"), /TRANSITION/);
});

test("cancelar un subárbol conserva el resto y espera la confirmación de los intentos activos", () => {
  const { send, run, start, last } = setup();
  send("plan", "plan");
  send("ux", "plan");
  const design = start("design");
  const qa = start("qa");
  send("qa", "lost", qa);
  send("ux", "cancel");
  assert.deepEqual(
    run.scene("leo").map((e) => e.state),
    ["planned", "cancelling", "cancelling", "cancelling", "draft"],
  );
  assert.throws(() => send("qa", "queue"), /TRANSITION/);
  assert.throws(() => send("qa", "confirm-cancel", design), /ATTEMPT/);
  send("qa", "confirm-cancel", qa);
  assert.equal(last("ux").state, "cancelling");
  send("design", "confirm-cancel", design);
  assert.equal(last("ux").state, "cancelled");
  assert.equal(last("plan").state, "planned");
});

test("una respuesta tardía queda registrada sin reactivar la tarea cancelada", () => {
  const { send, last, run, start } = setup();
  const attempt = start("plan");
  const expectedVersion = last("plan").version;
  send("plan", "cancel");
  const result = {
    ...attempt,
    expectedVersion,
    evidenceId: "receipt",
    commandId: "late",
  };
  send("plan", "submit", result);
  assert.equal(last("plan").state, "cancelling");
  send("plan", "confirm-cancel", attempt);
  send("plan", "submit", { ...result, commandId: "later" });
  assert.equal(last("plan").action, "late-result");
  assert.equal(last("plan").state, "cancelled");
  const length = run.history("ines").length;
  send("plan", "submit", result);
  assert.equal(run.history("ines").length, length);
  assert.ok(run.scene("leo").every((item) => item.state === "cancelled"));
});

test("cancelar desde borrador cierra todos los puestos de inmediato", () => {
  const { send, run } = setup();
  send("plan", "cancel");
  assert.ok(run.scene("leo").every((item) => item.state === "cancelled"));
  assert.throws(() => send("ux", "plan"), /TRANSITION/);
});

test("validar el plan exige un límite válido, al creador y a su superior ya planificado", () => {
  for (const maxAttempts of [0, -1, 1.5, "2"]) {
    assert.throws(() => setup({ maxAttempts }), /INVALID_POLICY/);
  }
  assert.throws(() => setup({ policy: null }), /INVALID_POLICY/);
  const { send, run } = setup();
  assert.throws(() => send("plan", "plan", {}, "leo"), /FORBIDDEN/);
  assert.throws(() => send("ux", "plan"), /PARENT/);
  assert.equal(run.changes("leo").length, 5);
});

test("cancelar un superior que ya confirmó espera a su último hijo y conserva los cierres previos", () => {
  const { send, last, start, run } = setup();
  const ceo = start("plan");
  const lead = start("ux");
  const audit = start("audit");
  send("audit", "submit", { ...audit, evidenceId: "report" });
  send("audit", "accept", {}, "leo");
  send("ux", "cancel");
  send("plan", "cancel");
  assert.throws(() => send("plan", "cancel"), /TRANSITION/);
  send("plan", "confirm-cancel", ceo);
  assert.equal(last("plan").state, "cancelling");
  assert.throws(() => send("plan", "confirm-cancel", ceo), /TRANSITION/);
  send("ux", "confirm-cancel", lead);
  assert.equal(last("plan").state, "cancelled");
  assert.equal(last("audit").state, "accepted");
  const versions = new Map();
  for (const item of run.changes("leo")) {
    assert.equal(item.version, (versions.get(item.desk) ?? 0) + 1);
    versions.set(item.desk, item.version);
  }
});

test("agotar intentos detiene el trabajo pendiente y conserva los cierres previos", () => {
  const { send, run, start } = setup({ maxAttempts: 1 });
  const ceo = start("plan");
  const audit = start("audit");
  send("audit", "submit", { ...audit, evidenceId: "report" });
  send("audit", "accept", {}, "leo");
  send("plan", "fail", ceo);
  assert.deepEqual(
    run.scene("leo").map((item) => item.state),
    ["failed", "cancelled", "cancelled", "cancelled", "accepted"],
  );
  assert.throws(() => send("plan", "queue"), /TRANSITION/);
});

test("el superior registra el fallo y espera la conciliación de los hijos en curso", () => {
  const { send, last, start } = setup({ maxAttempts: 1 });
  const ceo = start("plan");
  send("ux", "plan");
  const design = start("design");
  send("design", "lost", design);
  send("plan", "fail", ceo);
  assert.equal(last("plan").action, "fail");
  assert.equal(last("plan").state, "cancelling");
  assert.equal(last("ux").state, "cancelling");
  assert.equal(last("design").state, "cancelling");
  assert.throws(() => send("plan", "confirm-cancel", ceo), /TRANSITION/);
  send("design", "submit", { ...design, evidenceId: "result" });
  assert.equal(last("design").action, "late-result");
  send("design", "confirm-cancel", design);
  assert.equal(last("design").state, "cancelled");
  assert.equal(last("ux").state, "cancelled");
  assert.equal(last("plan").state, "failed");
});

test("otro miembro puede ver y revisar el trabajo pero no controlar el plan ajeno", () => {
  const { send, last, run } = setup();
  const deny = (action, fields = {}) => {
    const before = run.history("leo");
    assert.throws(() => send("plan", action, fields, "leo"), /FORBIDDEN/);
    assert.deepEqual(run.history("leo"), before);
  };
  deny("plan");
  send("plan", "plan");
  deny("cancel");
  deny("block");
  deny("queue");
  send("plan", "block");
  deny("unblock");
  send("plan", "unblock");
  send("plan", "queue");
  deny("start", { attemptId: "unauthorized" });
  assert.equal(last("plan").state, "queued");
});

test("una sesión distinta de la misma persona tampoco permite certificar el trabajo propio", () => {
  const { send, start, members, run } = setup();
  members.set("alias", { ...members.get("ines") });
  const first = start("plan");
  send("plan", "submit", { ...first, evidenceId: "output" });
  assert.throws(() => send("plan", "accept", {}, "alias"), /SELF_REVIEW/);
  const history = run.history("leo");
  assert.throws(() => {
    history[0].state = "accepted";
  }, TypeError);
  history.length = 0;
  assert.equal(run.history("ines").length, 9);
});

test("bloquear un superior pausa el trabajo nuevo de toda la rama hasta desbloquearlo", () => {
  const { send, last } = setup();
  send("plan", "plan");
  send("ux", "plan");
  send("design", "plan");
  send("qa", "plan");
  send("qa", "queue");
  send("plan", "block");
  assert.throws(() => send("audit", "plan"), /ANCESTOR_BLOCKED/);
  assert.throws(() => send("design", "queue"), /ANCESTOR_BLOCKED/);
  assert.throws(
    () => send("qa", "start", { attemptId: "try-qa" }),
    /ANCESTOR_BLOCKED/,
  );
  send("plan", "unblock");
  send("audit", "plan");
  send("design", "queue");
  send("qa", "start", { attemptId: "try-qa" });
  assert.equal(last("qa").state, "running");
});

test("revocar al ejecutor mantiene pendiente la confirmación y no la concede a terceros", () => {
  const { send, run, start, members, last } = setup();
  const attempt = start("plan");
  send("plan", "cancel");
  const command = {
    schemaVersion: 1,
    taskId: "plan",
    action: "confirm-cancel",
    commandId: "confirm",
    expectedVersion: last("plan").version,
    ...attempt,
  };
  members.delete("ines");
  for (const session of ["ines", "leo"])
    assert.throws(() => run.dispatch(session, command), /FORBIDDEN/);
  assert.equal(run.scene("leo")[0].state, "cancelling");
});
