import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { planWork } from "../src/office.ts";
import { createTaskRun } from "../src/tasks.ts";
import { mergeScene } from "../src/view/office.mjs";
import project from "../examples/project.json" with { type: "json" };
import plan from "../examples/plan.json" with { type: "json" };

function candidate(id, kind, ...capabilities) {
  return {
    id,
    kind,
    capabilities,
    action: kind === "agent" ? "create" : "install",
    permissions: ["read"],
    location: "local",
    trial: "passed",
  };
}

function fixture() {
  const proposal = structuredClone(plan);
  const [, leader, design, qa] = proposal.tasks;
  const staffing = {
    inventory: { workspaceId: "estudio", projectId: "portal", installed: [] },
    tokensPerHire: 150,
    catalog: [
      candidate("designer", "agent", "layout"),
      candidate("access", "skill", "contrast"),
      candidate("reader", "plugin", "preview"),
    ],
  };
  const policy = { ...structuredClone(project), staffing };
  return {
    policy,
    proposal,
    staffing,
    leader,
    design,
    qa,
    simulate: () => planWork(policy, "ines", proposal),
    run: () =>
      createTaskRun({
        policy,
        proposal,
        sessionId: "ines",
        resolveSession: (userId) => ({
          userId,
          workspaceId: "estudio",
          projectId: "portal",
        }),
      }),
  };
}

test("el CEO usa primero lo instalado, aunque el catálogo ofrezca otra opción", () => {
  const { leader, staffing, simulate } = fixture();
  staffing.catalog.push(candidate("current", "plugin", "contrast", "preview"));
  staffing.inventory.installed = ["current"];
  leader.requires = [{ capability: "contrast" }, { capability: "preview" }];
  const { hires, assignments, reservedTokens } = simulate();
  assert.deepEqual(hires, []);
  assert.deepEqual(assignments[1].resources, ["current"]);
  assert.equal(assignments.length, 5);
  assert.equal(reservedTokens, 8500);
});

test("el CEO crea un perfil y activa una skill y un plugin solo para los requisitos pendientes", () => {
  const { leader, simulate, staffing } = fixture();
  leader.requires = [
    { capability: "layout", kind: "agent" },
    { capability: "contrast", kind: "skill" },
    { capability: "preview", kind: "plugin" },
  ];
  const { hires, assignments, reservedTokens, scene } = simulate();
  assert.deepEqual(
    hires.map((h) => [h.requestedBy, h.taskId, h.action, h.kind, h.resourceId]),
    [
      ["plan", "ux", "create", "agent", "designer"],
      ["plan", "ux", "install", "skill", "access"],
      ["plan", "ux", "install", "plugin", "reader"],
    ],
  );
  const hr = assignments[1];
  assert.equal(hr.role, "hr");
  assert.equal(hr.parentId, "plan");
  assert.equal(hr.localOnly, true);
  assert.deepEqual(hr.permissions, []);
  assert.equal(hr.tokens, 450);
  assert.equal(reservedTokens, 8950);
  assert.deepEqual(assignments[2].resources, ["designer", "access", "reader"]);
  assert.deepEqual(scene[1], { desk: 2, role: "hr", state: "planned" });
  assert.deepEqual(staffing.inventory.installed, []);
});

test("dos líderes escalan al CEO y comparten el refuerzo sin cambiar la cadena de mando", () => {
  const { leader, design, proposal, staffing, simulate } = fixture();
  staffing.inventory.installed = ["access"];
  design.requires = [{ capability: "contrast" }, { capability: "preview" }];
  leader.limit -= 1500;
  proposal.tasks.splice(
    3,
    1,
    { ...leader, id: "dev", tokens: 200, limit: 1500 },
    { ...design, id: "build", parentId: "dev", tokens: 1300, limit: 1300 },
  );
  const { assignments, hires } = simulate();
  assert.equal(hires.length, 1);
  assert.equal(hires[0].requestedBy, "ux");
  assert.equal(hires[0].taskId, "design");
  assert.equal(hires[0].resourceId, "reader");
  assert.equal(assignments.find((t) => t.role === "hr").parentId, "plan");
  for (const [id, parentId] of [
    ["design", "ux"],
    ["build", "dev"],
  ]) {
    const task = assignments.find((t) => t.id === id);
    assert.deepEqual(task.resources, ["access", "reader"]);
    assert.equal(task.parentId, parentId);
  }
});

test("un líder puede solicitar una incorporación sin controlar el catálogo ni suplantar otro equipo", () => {
  const { design, proposal, simulate } = fixture();
  design.requires = [{ capability: "layout", requestedBy: "dev" }];
  assert.throws(simulate, /INVALID_PLAN/);
  design.requires = [{ capability: "layout" }];
  design.resources = ["designer"];
  assert.throws(simulate, /INVALID_PLAN/);
  delete design.resources;
  proposal.tasks.push({ ...design, id: "team-hr", role: "hr" });
  assert.throws(simulate, /INVALID_PLAN|HIERARCHY/);
});

test("sin catálogo no se inventan capacidades y el CEO no se contrata a sí mismo", () => {
  const { policy, proposal, design, simulate } = fixture();
  design.requires = [{ capability: "layout" }];
  delete policy.staffing;
  assert.throws(simulate, /NO_CAPABILITY/);
  proposal.tasks[0].requires = design.requires;
  assert.throws(simulate, /INVALID_PLAN|HIERARCHY/);
});

test("no hay alta parcial si falta una capacidad o falla la prueba", () => {
  const { design, simulate, staffing } = fixture();
  design.requires = [{ capability: "layout" }, { capability: "preview" }];
  staffing.catalog[2].trial = "failed";
  assert.throws(simulate, /NO_CAPABILITY/);
  assert.deepEqual(staffing.inventory.installed, []);
  staffing.catalog.push(candidate("other", "plugin", "preview"));
  assert.equal(simulate().hires[1].resourceId, "other");
});

test("las restricciones de tipo, ubicación y permisos también se aplican a lo instalado", () => {
  const { design, simulate, staffing } = fixture();
  design.requires = [{ capability: "preview", kind: "plugin" }];
  staffing.catalog.push(candidate("wrong", "skill", "preview"));
  staffing.inventory.installed = ["reader", "wrong"];
  staffing.catalog[2].location = "cloud";
  assert.throws(simulate, /NO_CAPABILITY/);
  staffing.catalog[2].location = "local";
  staffing.catalog[2].permissions.push("review");
  assert.throws(simulate, /NO_CAPABILITY/);
});

test("el inventario no se reutiliza fuera de su proyecto o instalación ni con IDs ambiguos", () => {
  const { design, staffing, simulate } = fixture();
  design.requires = [{ capability: "layout" }];
  for (const key of ["workspaceId", "projectId"]) {
    staffing.inventory[key] = "otro";
    assert.throws(simulate, /FORBIDDEN/);
    staffing.inventory[key] = project[key];
  }
  staffing.catalog.push(staffing.catalog[0]);
  assert.throws(simulate, /INVALID_POLICY/);
});

test("RRHH necesita saldo del CEO, un puesto libre y un modelo local compatible", () => {
  const { design, policy, staffing, proposal, simulate } = fixture();
  design.requires = [{ capability: "layout" }];
  staffing.tokensPerHire = 501;
  assert.throws(simulate, /BUDGET/);
  staffing.tokensPerHire = 500;
  proposal.tasks[3].id = "hr";
  const { assignments } = simulate();
  assert.equal(new Set(assignments.map((t) => t.id)).size, 6);
  proposal.tasks[3].effort = "medium";
  policy.models[0].efforts = ["medium"];
  assert.throws(simulate, /NO_MODEL/);
  policy.models[0].efforts.push("low");
  policy.agentLimit = 100;
  proposal.tasks[0].limit += 95;
  for (let i = 0; i < 95; i++) {
    proposal.tasks.push({
      ...proposal.tasks[4],
      id: "audit-" + i,
      tokens: 1,
      limit: 1,
    });
  }
  assert.throws(simulate, /AGENT_LIMIT/);
});

test("una líder pide refuerzo al CEO para su equipo incluso antes de crear puestos", () => {
  const { leader, proposal, simulate } = fixture();
  proposal.tasks.splice(2, 2);
  leader.teamRequest = [{ capability: "preview", kind: "plugin" }];
  const { hires, assignments } = simulate();
  assert.equal(hires[0].requestedBy, "ux");
  assert.equal(hires[0].taskId, "ux");
  assert.equal(assignments[1].parentId, "plan");
  assert.deepEqual(assignments[2].resources, ["reader"]);
  proposal.tasks[2].teamRequest = leader.teamRequest;
  assert.throws(simulate, /INVALID_PLAN|HIERARCHY/);
});

test("una incorporación pendiente no retrasa trabajo ya cubierto", () => {
  const f = fixture();
  f.staffing.catalog[0].capabilities.push("preview");
  f.staffing.inventory.installed = ["reader"];
  f.design.requires = [{ capability: "layout" }];
  f.qa.requires = [{ capability: "preview" }];
  const run = f.run();
  const send = commands(run);
  for (const id of ["plan", "ux", "qa"]) send(id, "plan");
  send("qa", "queue");
  assert.deepEqual(
    f.simulate().assignments.find((t) => t.id === "qa").resources,
    ["reader"],
  );
});

test("se prioriza una sola incorporación que cubre varias necesidades dentro del saldo", () => {
  const { staffing, design, qa, simulate } = fixture();
  staffing.tokensPerHire = 300;
  staffing.catalog.push(candidate("combined", "agent", "layout", "preview"));
  design.requires = [{ capability: "layout" }];
  qa.requires = [{ capability: "preview" }];
  assert.deepEqual(
    simulate().hires.map((h) => h.resourceId),
    ["combined"],
  );
});

test("si se cancela un puesto solo se activan los recursos que siguen haciendo falta", () => {
  const f = fixture();
  f.design.requires = [{ capability: "layout" }, { capability: "preview" }];
  f.qa.requires = [{ capability: "preview" }];
  const run = f.run();
  const send = commands(run);
  send("plan", "plan");
  send("design", "cancel");
  send("hr", "plan");
  send("hr", "queue");
  send("hr", "start", { attemptId: "trial" });
  send("hr", "submit", { attemptId: "trial", evidenceId: "passed" });
  send("hr", "accept", {}, "leo");
  assert.deepEqual(run.inventory("ines").installed, ["reader"]);
  send("qa", "cancel");
  assert.deepEqual(run.inventory("ines").installed, ["reader"]);
});

function commands(run) {
  let seq = 0;
  return (taskId, action, fields = {}, user = "ines") =>
    run.dispatch(user, {
      schemaVersion: 1,
      commandId: "cmd-" + ++seq,
      action,
      taskId,
      expectedVersion: run.history(user).findLast((e) => e.taskId === taskId)
        .version,
      ...fields,
    });
}

test("el refuerzo vuelve al líder solo tras revisión y se reutiliza en el siguiente plan", () => {
  const f = fixture();
  f.design.requires = [{ capability: "layout" }];
  f.qa.requires = f.design.requires;
  const run = f.run();
  const send = commands(run);
  const scene = mergeScene(run.scene("leo"));
  assert.deepEqual(scene[1], {
    desk: 2,
    role: "hr",
    state: "draft",
    version: 1,
  });
  assert.doesNotMatch(JSON.stringify(run.history("leo")), /layout|designer/);
  send("plan", "plan");
  send("ux", "plan");
  send("audit", "plan");
  send("audit", "queue");
  for (const id of ["design", "qa"]) {
    send(id, "plan");
    assert.throws(() => send(id, "queue"), /HIRING_PENDING/);
  }
  send("hr", "plan");
  send("hr", "queue");
  send("hr", "start", { attemptId: "screen" });
  send("hr", "submit", { attemptId: "screen", evidenceId: "trial" });
  assert.throws(() => send("hr", "accept"), /SELF_REVIEW/);
  assert.deepEqual(run.inventory("ines").installed, []);
  send("hr", "accept", {}, "leo");
  for (const id of ["design", "qa"]) send(id, "queue");
  assert.throws(() => run.inventory("leo"), /FORBIDDEN/);
  f.staffing.inventory = run.inventory("ines");
  assert.deepEqual(f.staffing.inventory.installed, ["designer"]);
  assert.deepEqual(f.simulate().hires, []);
  f.staffing.inventory.installed.length = 0;
  assert.deepEqual(run.inventory("ines").installed, ["designer"]);
});

test("cancelar la incorporación no habilita al equipo ni a sus descendientes", () => {
  const f = fixture();
  f.leader.requires = [{ capability: "layout" }];
  const run = f.run();
  const send = commands(run);
  for (const id of ["plan", "ux", "design"]) send(id, "plan");
  send("hr", "cancel");
  for (const id of ["ux", "design"])
    assert.throws(() => send(id, "queue"), /HIRING_PENDING/);
  assert.deepEqual(run.inventory("ines").installed, []);
});

function startWork(send, id) {
  send(id, "plan");
  send(id, "queue");
  const attempt = { attemptId: "try-" + id };
  send(id, "start", attempt);
  return attempt;
}

function request(attempt, capability, targetId) {
  return {
    ...attempt,
    requires: [{ capability }],
    ...(targetId && { targetId }),
  };
}

function approveHire(send, id) {
  const attempt = startWork(send, id);
  send(id, "submit", { ...attempt, evidenceId: "trial-" + id });
  send(id, "accept", {}, "leo");
}

test("un lote de RRHH necesita un solo puesto aunque incorpore varios recursos", () => {
  const { policy, staffing, leader, simulate } = fixture();
  leader.requires = [
    { capability: "layout" },
    { capability: "contrast" },
    { capability: "preview" },
  ];
  policy.agentLimit = 6;
  const full = simulate();
  assert.equal(full.assignments.length, 6);
  assert.equal(full.hires.length, 3);
  assert.equal(full.scene.filter((s) => s.role === "hr").length, 1);
  policy.agentLimit = 5;
  delete staffing.tokensPerHire;
  assert.throws(simulate, /AGENT_LIMIT/);
  staffing.inventory.installed = ["designer", "access", "reader"];
  assert.deepEqual(simulate().hires, []);
  assert.equal(simulate().reservedTokens, 8500);
});

for (const [message, invalid] of [
  ["LOCAL_ONLY", { localOnly: false }],
  ["PERMISSION", { permissions: ["read", "review"] }],
  ["HIERARCHY", { parentId: "plan" }],
  ["DUPLICATE", { id: "ux" }],
]) {
  test(`en una oficina llena el catálogo no cambia el error ${message}`, () => {
    for (const requester of ["design", "leader"]) {
      const f = fixture();
      f.policy.agentLimit = 5;
      Object.assign(f.design, invalid);
      f[requester].requires = [{ capability: "layout", kind: "agent" }];

      // La petición también puede preceder al puesto que invalida el plan.
      const designer = f.staffing.catalog[0];
      f.staffing.catalog = [];
      assert.throws(f.simulate, { message });
      f.staffing.catalog = [designer];
      assert.throws(f.simulate, { message });
      f.staffing.inventory.installed = [designer.id];
      assert.throws(f.simulate, { message });
    }
  });
}

test("la falta de plaza para RRHH se detecta incluso antes del presupuesto inicial", () => {
  const { policy, staffing, design, simulate } = fixture();
  policy.agentLimit = 5;
  policy.tokenLimit = 1;
  design.requires = [{ capability: "layout" }];
  assert.throws(simulate, /AGENT_LIMIT/);
  staffing.inventory.installed = ["designer"];
  assert.throws(simulate, /BUDGET/);
});

test("al cancelar, RRHH vuelve a espera sin perder el historial ni descontar el gasto", () => {
  const f = fixture();
  f.policy.agentLimit = 6;
  f.design.requires = [{ capability: "layout" }];
  const run = f.run();
  const send = commands(run);
  const ceo = startWork(send, "plan");
  assert.equal(run.staffing("ines").activeAgents, 6);
  send("hr", "cancel");
  const scene = run.scene("ines");
  assert.equal(run.staffing("ines").activeAgents, 5);
  assert.equal(scene[1].state, "cancelled");
  assert.equal(run.staffing("ines").reservedTokens, 8650);
  const [, next] = send("plan", "request-hire", request(ceo, "preview"));
  assert.equal(next.desk, 7);
  assert.deepEqual(run.scene("ines")[1], scene[1]);
  assert.equal(run.staffing("ines").activeAgents, 6);
  approveHire(send, next.taskId);
  assert.equal(run.staffing("ines").activeAgents, 5);
  assert.equal(run.staffing("ines").reservedTokens, 8800);
});

test("la plaza queda ocupada mientras se confirma la cancelación y se libera también al agotar intentos", () => {
  const f = fixture();
  f.policy.agentLimit = 6;
  f.design.requires = [{ capability: "layout" }];
  const run = f.run();
  const send = commands(run);
  const ceo = startWork(send, "plan");
  const ticket = startWork(send, "hr");
  send("hr", "cancel");
  assert.equal(run.staffing("ines").activeAgents, 6);
  assert.equal(run.scene("ines")[1].state, "cancelling");
  send("hr", "confirm-cancel", ticket);
  assert.equal(run.staffing("ines").activeAgents, 5);
  const [, next] = send("plan", "request-hire", request(ceo, "preview"));
  send(next.taskId, "plan");
  for (let i = 0; i < 3; i++) {
    const attempt = { attemptId: "attempt-" + i };
    send(next.taskId, "queue");
    send(next.taskId, "start", attempt);
    assert.equal(run.staffing("ines").activeAgents, 6);
    send(next.taskId, "fail", attempt);
  }
  assert.equal(run.scene("ines").at(-1).state, "failed");
  assert.equal(run.staffing("ines").activeAgents, 5);
});

test("sin plazas la líder conserva el intento y puede usar una skill instalada", () => {
  const f = fixture();
  f.policy.agentLimit = 5;
  f.staffing.inventory.installed.push("access");
  f.staffing.tokensPerHire = 501;
  const run = f.run();
  f.policy.agentLimit = 100;
  const send = commands(run);
  send("plan", "plan");
  const attempt = startWork(send, "ux");
  const snapshot = () => [
    run.history("ines"),
    run.scene("ines"),
    run.staffing("ines"),
    run.inventory("ines"),
  ];
  const before = snapshot();
  const ask = (capability) =>
    send("ux", "request-hire", {
      ...request(attempt, capability),
      commandId: "resource",
    });
  assert.throws(() => ask("preview"), /AGENT_LIMIT/);
  assert.deepEqual(snapshot(), before);
  const receipt = ask("contrast");
  assert.equal(receipt.length, 1);
  assert.equal(receipt[0].attemptId, attempt.attemptId);
  assert.equal(run.staffing("ines").reservedTokens, 8500);
  assert.equal(
    send("ux", "submit", { ...attempt, evidenceId: "ok" })[0].state,
    "review",
  );
});

test("la plaza doce de RRHH se comparte hasta terminar la última solicitud", () => {
  const f = fixture();
  const tasks = f.proposal.tasks;
  while (tasks.length < 11)
    tasks.push({
      ...tasks[4],
      id: "audit-" + tasks.length,
      tokens: 1,
      limit: 1,
    });
  const run = f.run();
  const send = commands(run);
  const ceo = startWork(send, "plan");
  const ux = startWork(send, "ux");
  const count = () => run.staffing("ines").activeAgents;
  assert.equal(count(), 11);
  const [, hr] = send("plan", "request-hire", request(ceo, "layout"));
  assert.equal(hr.desk, 12);
  assert.equal(count(), 12);
  assert.equal(send("ux", "request-hire", request(ux, "layout")).length, 1);
  const [, preview] = send("plan", "request-hire", request(ceo, "preview"));
  assert.notEqual(preview.desk, hr.desk);
  assert.equal(count(), 12);
  approveHire(send, hr.taskId);
  assert.equal(count(), 12);
  assert.equal(send("plan", "request-hire", request(ceo, "layout")).length, 1);
  approveHire(send, preview.taskId);
  assert.equal(count(), 11);
  assert.equal(send("ux", "request-hire", request(ux, "preview")).length, 1);
  assert.equal(count(), 11);
  assert.equal(run.scene("leo").length, 13);
  assert.deepEqual(run.inventory("ines").installed, ["designer", "reader"]);
});

test("una clave por gestión hasta cien, sin reciclar puestos ni gastar tras el rechazo", () => {
  const f = fixture();
  f.policy.agentLimit = 6;
  f.staffing.tokensPerHire = 1;
  const run = f.run();
  const send = commands(run);
  const ceo = startWork(send, "plan");
  const hire = () => send("plan", "request-hire", request(ceo, "layout"));
  for (let desk = 6; desk <= 100; desk++) {
    const [, batch] = hire();
    assert.equal(batch.desk, desk);
    send(batch.taskId, "cancel");
  }
  const before = run.staffing("ines");
  const history = run.history("ines");
  assert.throws(hire, /AGENT_LIMIT/);
  assert.deepEqual(run.history("ines"), history);
  assert.deepEqual(run.staffing("ines"), before);
  assert.equal(before.activeAgents, 5);
});

test("el CEO contrata en plena ejecución sin reiniciar intentos ni renumerar puestos", () => {
  const run = fixture().run();
  const send = commands(run);
  const ceo = startWork(send, "plan");
  const audit = startWork(send, "audit");
  send("audit", "submit", { ...audit, evidenceId: "audit-ok" });
  send("audit", "accept", {}, "leo");
  const before = run.history("ines");
  const scene = run.scene("leo");
  const cmd = {
    ...request(ceo, "layout"),
    commandId: "once",
    expectedVersion: 4,
  };
  const events = send("plan", "request-hire", cmd);
  assert.deepEqual(
    events.map((e) => [e.taskId, e.action, e.state, e.desk]),
    [
      ["plan", "request-hire", "running", 1],
      ["hr", "created", "draft", 6],
    ],
  );
  assert.equal(events[0].attemptId, ceo.attemptId);
  assert.deepEqual(send("plan", "request-hire", cmd), events);
  assert.throws(
    () =>
      send("plan", "request-hire", {
        ...cmd,
        requires: [{ capability: "contrast" }],
      }),
    /IDEMPOTENCY_CONFLICT/,
  );
  assert.throws(
    () =>
      send("plan", "request-hire", {
        ...request(ceo, "preview"),
        expectedVersion: 4,
      }),
    /VERSION_CONFLICT/,
  );
  assert.deepEqual(run.history("ines"), [...before, ...events]);
  assert.ok(
    run
      .history("ines")
      .every((e) => e.correlationId === before[0].correlationId),
  );
  assert.deepEqual(run.scene("leo").slice(1, 5), scene.slice(1));
  assert.deepEqual(
    mergeScene(scene, run.changes("leo", before.length)),
    run.scene("leo"),
  );
  assert.doesNotMatch(JSON.stringify(run.history("leo")), /layout|designer/);

  const delivery = { ...ceo, evidenceId: "result" };
  assert.throws(() => send("plan", "submit", delivery), /HIRING_PENDING/);
  startWork(send, "ux");
  approveHire(send, "hr");
  assert.deepEqual(run.inventory("ines").installed, ["designer"]);
  assert.equal(send("plan", "submit", delivery)[0].attemptId, ceo.attemptId);
  assert.equal(run.staffing("ines").reservedTokens, 8650);
});

test("la líder eleva al CEO una necesidad de un especialista en curso y solo espera ese encargo", () => {
  const run = fixture().run();
  const send = commands(run);
  send("plan", "plan");
  const ux = startWork(send, "ux");
  const design = startWork(send, "design");
  send("ux", "request-hire", request(ux, "preview", "design"));
  const staffing = run.staffing("ines");
  assert.equal(staffing.assignments.at(-1).parentId, "plan");
  assert.equal(staffing.assignments.at(-1).model, "local-base");
  assert.deepEqual(staffing.hires, [
    {
      taskId: "design",
      requestedBy: "ux",
      hiringId: "hr",
      action: "install",
      kind: "plugin",
      resourceId: "reader",
    },
  ]);
  assert.throws(() => run.staffing("leo"), /FORBIDDEN/);
  staffing.assignments.at(-1).tokens = 0;
  staffing.hires[0].resourceId = "fake";
  const delivery = { ...design, evidenceId: "ready" };
  assert.throws(() => send("design", "submit", delivery), /HIRING_PENDING/);
  const qa = startWork(send, "qa");
  send("qa", "submit", { ...qa, evidenceId: "cases" });
  approveHire(send, "hr");
  assert.equal(send("design", "submit", delivery)[0].state, "review");
  assert.deepEqual(run.inventory("ines").installed, ["reader"]);
  assert.equal(run.staffing("ines").reservedTokens, 8650);
});

test("se comparten altas pendientes y aceptadas y se revisa cada incorporación por separado", () => {
  const f = fixture();
  f.design.requires = [{ capability: "layout" }];
  const run = f.run();
  const send = commands(run);
  const ceo = startWork(send, "plan");
  const ux = startWork(send, "ux");
  send("plan", "request-hire", request(ceo, "layout"));
  send("ux", "request-hire", request(ux, "contrast"));
  send("ux", "request-hire", request(ux, "contrast"));
  assert.equal(run.staffing("ines").reservedTokens, 8800);
  assert.deepEqual(
    run.staffing("ines").hires.map((h) => h.hiringId),
    ["hr", "hr-1"],
  );
  approveHire(send, "hr-1");
  assert.deepEqual(run.inventory("ines").installed, ["access"]);
  assert.throws(
    () => send("plan", "submit", { ...ceo, evidenceId: "early" }),
    /HIRING_PENDING/,
  );
  send("ux", "request-hire", request(ux, "contrast"));
  send("ux", "submit", { ...ux, evidenceId: "result" });
  approveHire(send, "hr");
  send("plan", "request-hire", request(ceo, "preview"));
  approveHire(send, "hr-2");
  assert.equal(run.staffing("ines").reservedTokens, 8950);
  assert.deepEqual(run.inventory("ines").installed, [
    "access",
    "designer",
    "reader",
  ]);
});

test("se rechazan sin efectos peticiones ajenas, de otros puestos o fuera del intento activo", () => {
  const run = fixture().run();
  const send = commands(run);
  startWork(send, "plan");
  const ux = startWork(send, "ux");
  const design = startWork(send, "design");
  const before = run.history("ines");
  const cmd = request(ux, "layout");
  assert.throws(
    () => send("design", "request-hire", request(design, "layout")),
    /HIERARCHY/,
  );
  assert.throws(
    () => send("ux", "request-hire", { ...cmd, targetId: "audit" }),
    /HIERARCHY/,
  );
  assert.throws(
    () => send("ux", "request-hire", { ...cmd, requestedBy: "plan" }),
    /INVALID_COMMAND/,
  );
  assert.throws(
    () => send("ux", "request-hire", { ...cmd, attemptId: "old" }),
    /ATTEMPT/,
  );
  assert.throws(() => send("ux", "request-hire", cmd, "leo"), /FORBIDDEN/);
  assert.deepEqual(run.history("ines"), before);
  send("ux", "lost", ux);
  assert.throws(() => send("ux", "request-hire", cmd), /TRANSITION/);
  send("ux", "cancel");
  assert.throws(() => send("ux", "request-hire", cmd), /TRANSITION/);
  assert.deepEqual(run.inventory("ines").installed, []);
});

test("una petición rechazada conserva el saldo, la versión y los límites del destinatario", () => {
  const f = fixture();
  f.staffing.tokensPerHire = 300;
  f.staffing.catalog[0].permissions = ["draft"];
  f.staffing.catalog[1].location = "cloud";
  const run = f.run();
  f.staffing.catalog[0].permissions = [];
  const send = commands(run);
  send("plan", "plan");
  const ux = startWork(send, "ux");
  const before = run.history("ines");
  for (const cap of ["contrast", "layout", "unknown"])
    assert.throws(
      () => send("ux", "request-hire", request(ux, cap, "qa")),
      /NO_CAPABILITY/,
    );
  assert.throws(
    () =>
      send("ux", "request-hire", {
        ...ux,
        requires: [{ capability: "layout" }, { capability: "preview" }],
      }),
    /BUDGET/,
  );
  assert.deepEqual(run.history("ines"), before);
  send("ux", "request-hire", request(ux, "layout"));
  assert.throws(
    () => send("ux", "request-hire", request(ux, "preview")),
    /BUDGET/,
  );
  assert.equal(run.staffing("ines").reservedTokens, 8800);
  assert.equal(run.scene("ines").length, 6);
});

test("cancelar la solicitud no da acceso y un alta nueva puede sustituirla sin reiniciar", () => {
  const f = fixture();
  f.proposal.tasks.splice(1);
  const run = f.run();
  const send = commands(run);
  const ceo = startWork(send, "plan");
  const cmd = request(ceo, "preview");
  send("plan", "request-hire", cmd);
  send("hr", "cancel");
  assert.deepEqual(run.inventory("ines").installed, []);
  assert.throws(
    () => send("plan", "submit", { ...ceo, evidenceId: "early" }),
    /HIRING_PENDING/,
  );
  send("plan", "request-hire", cmd);
  approveHire(send, "hr-1");
  send("plan", "submit", { ...ceo, evidenceId: "final" });
  assert.equal(send("plan", "accept", {}, "leo")[0].state, "accepted");
  assert.deepEqual(run.inventory("ines").installed, ["reader"]);
});

test("si se cancela al solicitante durante el alta, RRHH solo conserva la demanda activa", () => {
  const run = fixture().run();
  const send = commands(run);
  const ceo = startWork(send, "plan");
  const ux = startWork(send, "ux");
  send("ux", "request-hire", {
    ...ux,
    requires: [{ capability: "layout" }, { capability: "preview" }],
  });
  send("plan", "request-hire", request(ceo, "preview"));
  send("ux", "cancel");
  approveHire(send, "hr");
  assert.deepEqual(run.inventory("ines").installed, ["reader"]);
});

test("una alternativa compatible sustituye el recurso descartado sin reiniciar al solicitante", () => {
  const f = fixture();
  f.staffing.catalog.push(candidate("combined", "agent", "layout", "preview"));
  const run = f.run();
  const send = commands(run);
  const ceo = startWork(send, "plan");
  send("plan", "request-hire", request(ceo, "layout"));
  send("hr", "cancel");
  send("plan", "request-hire", {
    ...ceo,
    requires: [{ capability: "layout" }, { capability: "preview" }],
  });
  approveHire(send, "hr-1");
  assert.deepEqual(run.inventory("ines").installed, ["combined"]);
  send("plan", "submit", { ...ceo, evidenceId: "ready" });
  assert.deepEqual(run.staffing("ines").assignments[0].resources, ["combined"]);
});

test("el reemplazo de un alta inicial respeta tipo, permisos y dependencias heredadas", () => {
  const f = fixture();
  f.leader.requires = [{ capability: "layout", kind: "agent" }];
  f.staffing.catalog.push(candidate("multi", "plugin", "layout", "preview"));
  f.staffing.catalog.push(candidate("combined", "agent", "layout", "contrast"));
  const run = f.run();
  const send = commands(run);
  const ceo = startWork(send, "plan");
  send("ux", "plan");
  send("design", "plan");
  send("hr", "cancel");
  send("plan", "request-hire", {
    ...ceo,
    requires: [
      { capability: "preview", kind: "plugin" },
      { capability: "layout", kind: "plugin" },
    ],
  });
  approveHire(send, "hr-1");
  assert.throws(() => send("design", "queue"), /HIRING_PENDING/);
  send("plan", "request-hire", {
    ...ceo,
    targetId: "ux",
    requires: [
      { capability: "layout", kind: "agent" },
      { capability: "contrast", kind: "agent" },
    ],
  });
  approveHire(send, "hr-2");
  send("ux", "queue");
  send("design", "queue");
  assert.deepEqual(
    run.staffing("ines").assignments.find((a) => a.id === "ux").resources,
    ["combined"],
  );
});

test("una adjudicación ya en cola se conserva y el líder puede ayudar en cuanto arranca", () => {
  const run = fixture().run();
  const send = commands(run);
  send("plan", "plan");
  const ux = startWork(send, "ux");
  send("qa", "plan");
  send("qa", "queue");
  const before = run.history("ines");
  const cmd = request(ux, "preview", "qa");
  assert.throws(() => send("ux", "request-hire", cmd), /TRANSITION/);
  assert.deepEqual(run.history("ines"), before);
  const qa = { attemptId: "qa-attempt" };
  send("qa", "start", qa);
  send("ux", "request-hire", cmd);
  approveHire(send, "hr");
  send("qa", "submit", { ...qa, evidenceId: "done" });
});

test("la demo recorre las dos vías, la delegación y la reutilización sin proveedor", () => {
  const output = execFileSync(process.execPath, ["examples/hiring.mjs"], {
    encoding: "utf8",
    env: {},
  });
  assert.match(output, /CEO → RRHH/);
  assert.match(output, /UX → CEO → RRHH/);
  assert.match(output, /Diseño en cola/);
  assert.match(output, /UX en curso → CEO → RRHH/);
  assert.match(output, /mismo intento/);
  assert.match(output, /0 nuevas incorporaciones/);
});
