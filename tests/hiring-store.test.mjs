import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { startCluster } from "./postgres-cluster.mjs";
import { createPostgresOffice, migrate } from "../src/postgres.ts";
import { currentTransaction, transaction } from "../src/migrations.ts";
import { acceptedProfiles, createTaskRun } from "../src/tasks.ts";
import plan from "../examples/plan.json" with { type: "json" };
import project from "../examples/project.json" with { type: "json" };

let cluster;
before(() => {
  cluster = startCluster();
});
after(() => cluster?.stop());

function office(pool, workspaceId = "estudio") {
  return createPostgresOffice(pool, {
    workspaceId,
    resolveSession: (userId) => ({
      workspaceId,
      userId,
      role: userId === "leo" ? "member" : "manager",
    }),
    isActiveUser: (_, id) => ["ines", "leo", "eli"].includes(id),
  });
}

function profile(id, kind, capability) {
  return {
    id,
    kind,
    capabilities: [capability],
    permissions: ["read"],
    action: kind === "agent" ? "create" : "install",
    location: "local",
    trial: "passed",
  };
}
const catalog = [
  profile("designer", "agent", "layout"),
  profile("contrast", "skill", "check"),
  profile("reader", "plugin", "preview"),
];
const needs = catalog.map(({ capabilities, kind }) => ({
  capability: capabilities[0],
  kind,
}));

function job(projectId, workspaceId = "estudio") {
  const scope = { workspaceId, projectId };
  const policy = {
    ...structuredClone(project),
    ...scope,
    members: ["ines", "leo", "eli"],
    staffing: {
      tokensPerHire: 150,
      catalog: structuredClone(catalog),
      inventory: { ...scope, installed: [] },
    },
  };
  const proposal = { ...structuredClone(plan), ...scope };
  proposal.tasks[1].requires = needs;
  return { policy, proposal };
}

async function setup(t) {
  const pool = cluster.database(t);
  await Promise.all([migrate(pool), migrate(pool)]);
  const repo = office(pool);
  await repo.createProject("ines", "one");
  await repo.addMember("ines", "one", "leo");
  return { pool, repo };
}

function commands(run) {
  let seq = 0;
  return async (taskId, action, fields = {}, user = "ines") => {
    const history = await run.history(user);
    return run.dispatch(user, {
      schemaVersion: 1,
      commandId: "cmd-" + ++seq,
      taskId,
      action,
      expectedVersion: history.findLast((e) => e.taskId === taskId).version,
      ...fields,
    });
  };
}

async function review(send, taskId = "hr") {
  await send(taskId, "plan");
  await send(taskId, "queue");
  const attemptId = "work-" + taskId;
  await send(taskId, "start", { attemptId });
  await send(taskId, "submit", { attemptId, evidenceId: "trial" });
}

async function hire(repo, options = job("one")) {
  const run = await repo.startRun("ines", "one", options);
  const send = commands(run);
  await send("plan", "plan");
  await review(send);
  await send("hr", "accept", {}, "leo");
  return run;
}

test("un proyecto nuevo hereda agente, skill y plugin después de restaurar, sin copiar el equipo", async (t) => {
  const { pool, repo } = await setup(t);
  const a = await hire(repo);
  const history = await a.history("ines");
  assert.deepEqual(
    await repo.history("ines", "one", history[0].correlationId),
    history,
  );
  assert.doesNotMatch(JSON.stringify(history), /designer|contrast|reader/);
  const restored = cluster.database(t, pool);
  await migrate(restored);
  const next = office(restored);
  await next.createProject("eli", "two");
  await assert.rejects(
    next.history("eli", "one", history[0].correlationId),
    /DENIED/,
  );
  const options = job("two");
  options.policy.members = ["eli"];
  options.policy.staffing = { tokensPerHire: 150 };
  const b = await next.startRun("eli", "two", options);
  const staffing = await b.staffing("eli");
  assert.deepEqual(staffing.hires, []);
  assert.equal(staffing.reservedTokens, 8500);
  assert.equal(staffing.assignments.length, 5);
  assert.deepEqual(staffing.assignments[1].resources, [
    "designer",
    "contrast",
    "reader",
  ]);
  assert.deepEqual(await b.inventory("eli"), {
    workspaceId: "estudio",
    projectId: "two",
    installed: ["contrast", "designer", "reader"],
  });
  assert.notEqual(
    (await b.history("eli"))[0].correlationId,
    history[0].correlationId,
  );
  assert.equal(
    (
      await restored.query(
        "SELECT count(*)::int AS n FROM office.hired_resources",
      )
    ).rows[0].n,
    3,
  );
  assert.deepEqual(options.policy.staffing, { tokensPerHire: 150 });
});

test("al restaurar se conserva el perfil sin trasladar permisos, miembros ni historial", async (t) => {
  const { pool, repo } = await setup(t);
  const original = job("one");
  original.policy.staffing.catalog[2].permissions.push("draft");
  const source = await hire(repo, original);
  const [event] = await source.history("ines");
  const restored = cluster.database(t, pool);
  await migrate(restored);
  const next = office(restored);
  await next.createProject("eli", "two");
  await assert.rejects(
    next.history("eli", "one", event.correlationId),
    /DENIED/,
  );
  await assert.rejects(next.requireProject("ines", "two"), /DENIED/);
  const limited = job("two");
  delete limited.policy.staffing;
  limited.policy.members = ["eli"];
  limited.policy.permissions = ["read"];
  for (const task of limited.proposal.tasks) task.permissions = ["read"];
  await assert.rejects(next.startRun("eli", "two", limited), /NO_CAPABILITY/);
  limited.proposal.tasks[1].requires = needs.slice(0, 2);
  const run = await next.startRun("eli", "two", limited);
  assert.deepEqual((await run.inventory("eli")).installed, [
    "contrast",
    "designer",
  ]);
  assert.deepEqual((await run.staffing("eli")).hires, []);
  assert.doesNotMatch(
    JSON.stringify(await run.history("eli")),
    /\b(ines|leo|one)\b|reader/,
  );
});

test("sin configurar RRHH el proyecto nuevo puede usar lo ya aprobado y no contratar", async (t) => {
  const { repo } = await setup(t);
  await hire(repo);
  await repo.createProject("eli", "two");
  const options = job("two");
  delete options.policy.staffing;
  const run = await repo.startRun("eli", "two", options);
  assert.deepEqual((await run.staffing("eli")).hires, []);
  assert.deepEqual((await run.inventory("eli")).installed, [
    "contrast",
    "designer",
    "reader",
  ]);
  const send = commands(run);
  await send("plan", "plan", {}, "eli");
  await send("plan", "queue", {}, "eli");
  await send("plan", "start", { attemptId: "active" }, "eli");
  await send(
    "plan",
    "request-hire",
    { attemptId: "active", requires: [needs[1]] },
    "eli",
  );
  await assert.rejects(
    send(
      "plan",
      "request-hire",
      { attemptId: "active", requires: [{ capability: "new" }] },
      "eli",
    ),
    /NO_CAPABILITY/,
  );
  const staffing = await run.staffing("eli");
  assert.deepEqual(staffing.assignments[0].resources, ["contrast"]);
  assert.equal(staffing.reservedTokens, 8500);
  assert.equal(options.policy.staffing, undefined);
});

test("sin tarifa un catálogo explícito acota la reutilización sin autorizar nuevas altas", async (t) => {
  const { repo } = await setup(t);
  await hire(repo);
  await repo.createProject("eli", "two");
  const options = job("two");
  const settings = options.policy.staffing;
  delete settings.tokensPerHire;
  const run = await repo.startRun("eli", "two", options);
  assert.deepEqual((await run.staffing("eli")).hires, []);
  settings.catalog[0].revision = "v2";
  await assert.rejects(repo.startRun("eli", "two", options), /BUDGET/);
  settings.catalog = [];
  await assert.rejects(repo.startRun("eli", "two", options), /NO_CAPABILITY/);
});

test("un inventario reenviado no valida una revisión nueva del mismo recurso", async (t) => {
  const { repo } = await setup(t);
  const original = await hire(repo);
  const options = job("one");
  const settings = options.policy.staffing;
  settings.inventory = await original.inventory("ines");
  settings.catalog[0].revision = "v2";
  const updated = await repo.startRun("ines", "one", options);
  assert.deepEqual(
    (await updated.staffing("ines")).hires.map((h) => h.resourceId),
    ["designer"],
  );
  assert.deepEqual((await updated.inventory("ines")).installed, [
    "contrast",
    "reader",
  ]);
});

test("los perfiles de nube no agotan el catálogo de un proyecto exclusivamente local", async (t) => {
  const { repo } = await setup(t);
  await hire(repo);
  for (let batch = 0; batch < 25; batch++) {
    const options = job("one");
    const profiles = Array.from({ length: 20 }, (_, i) => {
      const id = "cloud-" + (batch * 20 + i);
      return { ...profile(id, "plugin", id), location: "cloud" };
    });
    options.policy.staffing = { tokensPerHire: 1, catalog: profiles };
    const leader = options.proposal.tasks[1];
    leader.localOnly = false;
    leader.requires = profiles.map(({ id }) => ({ capability: id }));
    const run = await repo.startRun("ines", "one", options);
    const send = commands(run);
    await send("plan", "plan");
    await review(send);
    await send("hr", "accept", {}, "leo");
  }
  await repo.createProject("eli", "two");
  const next = job("two");
  next.policy.localOnly = true;
  next.proposal.tasks[0].localOnly = true;
  next.policy.staffing = { tokensPerHire: 1 };
  const run = await repo.startRun("eli", "two", next);
  assert.deepEqual((await run.inventory("eli")).installed, [
    "contrast",
    "designer",
    "reader",
  ]);
  assert.deepEqual((await run.staffing("eli")).hires, []);
});

test("se aplica la política del destino y la misma referencia con una revisión distinta requiere validación", async (t) => {
  const { repo } = await setup(t);
  await hire(repo);
  await repo.createProject("eli", "two");
  const second = job("two");
  const options = second.policy.staffing;
  options.catalog[0].revision = "v2";
  const updated = await repo.startRun("eli", "two", second);
  assert.deepEqual(
    (await updated.staffing("eli")).hires.map((h) => h.resourceId),
    ["designer"],
  );
  assert.deepEqual(options.inventory.installed, []);
  options.catalog[0].trial = "failed";
  await assert.rejects(repo.startRun("eli", "two", second), /NO_CAPABILITY/);
  options.catalog[0].trial = "passed";
  options.catalog[0].location = "cloud";
  await assert.rejects(repo.startRun("eli", "two", second), /NO_CAPABILITY/);
  options.catalog[0].location = "local";
  options.catalog[0].permissions = ["review"];
  await assert.rejects(repo.startRun("eli", "two", second), /NO_CAPABILITY/);
  options.catalog = [];
  await assert.rejects(repo.startRun("eli", "two", second), /NO_CAPABILITY/);
});

test("los proyectos de otra instalación y los usuarios sin acceso no adquieren el inventario", async (t) => {
  const { pool, repo } = await setup(t);
  await hire(repo);
  const other = office(pool, "other");
  await other.createProject("ines", "one");
  const isolated = await other.startRun("ines", "one", job("one", "other"));
  assert.equal((await isolated.staffing("ines")).hires.length, 3);
  await assert.rejects(other.startRun("ines", "one", job("one")), /FORBIDDEN/);
  await assert.rejects(repo.startRun("eli", "one", job("one")), /DENIED/);
  await repo.createProject("eli", "two");
  await assert.rejects(repo.startRun("eli", "two", job("one")), /FORBIDDEN/);
  const cross = job("two");
  cross.policy.staffing.inventory.projectId = "one";
  await assert.rejects(repo.startRun("eli", "two", cross), /FORBIDDEN/);
});

test("se guardan solo altas revisadas con demanda activa, sin importar recursos locales ni cancelados", async (t) => {
  const { pool, repo } = await setup(t);
  const options = job("one");
  options.policy.staffing.inventory.installed = ["designer"];
  options.proposal.tasks[1].requires = needs.slice(0, 2);
  options.proposal.tasks[2].requires = [needs[2]];
  const run = await repo.startRun("ines", "one", options);
  const send = commands(run);
  await send("plan", "plan");
  await send("design", "cancel");
  await review(send);
  await assert.rejects(send("hr", "accept"), /SELF_REVIEW/);
  await repo.removeMember("ines", "one", "leo");
  await assert.rejects(run.history("leo"), /DENIED/);
  const accept = {
    schemaVersion: 1,
    commandId: "approve",
    action: "accept",
    taskId: "hr",
    expectedVersion: 5,
  };
  await assert.rejects(run.dispatch("leo", accept), /DENIED/);
  await repo.createProject("eli", "two");
  const before = await repo.startRun("eli", "two", job("two"));
  assert.equal((await before.staffing("eli")).hires.length, 3);
  await repo.addMember("ines", "one", "leo");
  const [a, b] = await Promise.all([
    run.dispatch("leo", accept),
    run.dispatch("leo", accept),
  ]);
  assert.deepEqual(a, b);
  const next = await office(pool).startRun("eli", "two", job("two"));
  assert.deepEqual((await next.inventory("eli")).installed, ["contrast"]);
  assert.deepEqual(
    (await next.staffing("eli")).hires.map((h) => h.resourceId),
    ["designer", "reader"],
  );
  assert.equal(
    (await run.history("ines")).filter((e) => e.action === "accept").length,
    1,
  );
});

test("se guarda también el refuerzo pedido en curso y la petición futura no reserva otra alta", async (t) => {
  const { pool, repo } = await setup(t);
  const options = job("one");
  delete options.proposal.tasks[1].requires;
  const run = await repo.startRun("ines", "one", options);
  async function ask(run, user) {
    const send = commands(run);
    await send("plan", "plan", {}, user);
    await send("plan", "queue", {}, user);
    await send("plan", "start", { attemptId: "active" }, user);
    await send(
      "plan",
      "request-hire",
      { attemptId: "active", requires: [needs[2]] },
      user,
    );
    return send;
  }
  const send = await ask(run, "ines");
  await review(send);
  await send("hr", "accept", {}, "leo");
  await repo.createProject("eli", "two");
  const second = job("two");
  delete second.proposal.tasks[1].requires;
  const next = await office(pool).startRun("eli", "two", second);
  await ask(next, "eli");
  const staffing = await next.staffing("eli");
  assert.deepEqual(staffing.assignments[0].resources, ["reader"]);
  assert.deepEqual(staffing.hires, []);
  assert.equal(staffing.reservedTokens, 8500);
});

test("dos ejecuciones concurrentes guardan una sola copia de cada perfil", async (t) => {
  const { pool, repo } = await setup(t);
  const runs = await Promise.all([
    repo.startRun("ines", "one", job("one")),
    repo.startRun("ines", "one", job("one")),
  ]);
  await Promise.all(
    runs.map(async (run) => {
      const send = commands(run);
      await send("plan", "plan");
      await review(send);
      await send("hr", "accept", {}, "leo");
    }),
  );
  const rows = (await pool.query("SELECT * FROM office.hired_resources")).rows;
  assert.equal(rows.length, 3);
  assert.doesNotMatch(
    JSON.stringify(rows),
    /\b(ines|leo|one)\b|goal|acceptance|task_id|correlation_id|evidence_id/,
  );
});

test("un fallo de almacenamiento revierte el evento y el inventario incluso si se insertó otro perfil", async (t) => {
  const { pool, repo } = await setup(t);
  const run = await repo.startRun("ines", "one", job("one"));
  const send = commands(run);
  await send("plan", "plan");
  await review(send);
  const history = await run.history("ines");
  await pool.query(
    "ALTER TABLE office.hired_resources ADD CHECK (resource_id <> 'reader')",
  );
  await assert.rejects(send("hr", "accept", {}, "leo"), { code: "23514" });
  assert.deepEqual(
    await repo.history("ines", "one", history[0].correlationId),
    history,
  );
  assert.equal(
    (await pool.query("SELECT * FROM office.hired_resources")).rows.length,
    0,
  );
  await assert.rejects(run.inventory("ines"), /RUN_INVALIDATED/);
});

test("los recibos y el historial de la oficina no dan acceso al perfil interno", async (t) => {
  const { repo } = await setup(t);
  const run = await repo.startRun("ines", "one", job("one"));
  const send = commands(run);
  await send("plan", "plan");
  await review(send);
  const [receipt] = await send("hr", "accept", {}, "leo");
  assert.equal(acceptedProfiles(receipt), undefined);
  assert.equal(acceptedProfiles((await run.history("leo")).at(-1)), undefined);
});

test("el lote conserva la aprobación original aunque el llamante reutilice su lista", async (t) => {
  const { repo } = await setup(t);
  const run = createTaskRun({
    ...job("one"),
    sessionId: "ines",
    resolveSession: (userId) => ({
      userId,
      workspaceId: "estudio",
      projectId: "one",
    }),
  });
  const send = commands(run);
  await send("plan", "plan");
  await review(send);
  await repo.appendEvents("ines", "one", run.history("ines"));
  const approval = await send("hr", "accept", {}, "leo");
  const pending = repo.appendEvents("leo", "one", approval);
  approval[0] = { ...approval[0] };
  await pending;
  await repo.createProject("eli", "two");
  const next = await repo.startRun("eli", "two", job("two"));
  assert.deepEqual((await next.staffing("eli")).hires, []);
});

test("una sesión que caduca al comprobar la afiliación no confirma el alta", async (t) => {
  const { pool } = await setup(t);
  let expired = false;
  const repo = createPostgresOffice(pool, {
    workspaceId: "estudio",
    resolveSession(userId) {
      if (userId === "leo") {
        if (expired) return undefined;
        queueMicrotask(() => {
          expired = true;
        });
      }
      return { userId, workspaceId: "estudio", role: "member" };
    },
    isActiveUser: () => true,
  });
  const run = await repo.startRun("ines", "one", job("one"));
  const send = commands(run);
  await send("plan", "plan");
  await review(send);
  await assert.rejects(
    run.dispatch("leo", {
      schemaVersion: 1,
      commandId: "approve",
      taskId: "hr",
      action: "accept",
      expectedVersion: 5,
    }),
    /DENIED/,
  );
  assert.deepEqual(
    (await pool.query("SELECT * FROM office.hired_resources")).rows,
    [],
  );
  assert.equal((await run.history("ines")).at(-1).state, "review");
});

function sessionOffice(pool) {
  const workspaceId = "estudio";
  const sessions = new Map([
    ["ines", { workspaceId, userId: "ines", role: "manager" }],
    ["leo", { workspaceId, userId: "leo", role: "member" }],
  ]);
  const config = {
    workspaceId,
    resolveSession: (id) => sessions.get(id),
    isActiveUser: (_, id) => ["ines", "leo", "eli"].includes(id),
  };
  return { repo: createPostgresOffice(pool, config), sessions, config };
}

// Dejar que PostgreSQL bloquee la escritura concreta antes de cambiar la sesión.
async function duringWrite(pool, lock, start, change) {
  const blocker = await pool.connect();
  let pending;
  try {
    await blocker.query("BEGIN");
    await blocker.query(lock);
    pending = Promise.allSettled([start()]);
    const deadline = Date.now() + 5000;
    for (;;) {
      const waiters = await blocker.query(`
        SELECT 1 FROM pg_locks WHERE NOT granted AND mode='RowExclusiveLock'
          AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`);
      if (waiters.rowCount) break;
      assert.ok(Date.now() < deadline, "no se alcanzó la escritura esperada");
    }
    change();
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
  }
  const [result] = await pending;
  if (result.status === "rejected") throw result.reason;
  return result.value;
}

const holdHires = "LOCK TABLE office.hired_resources IN SHARE MODE";

for (const expires of [true, false]) {
  const label = expires ? "caduca durante" : "sigue vigente durante";
  test(`la sesión del revisor ${label} la escritura de perfiles`, async (t) => {
    const { pool, repo: reader } = await setup(t);
    const { repo, sessions } = sessionOffice(pool);
    const run = await repo.startRun("ines", "one", job("one"));
    const send = commands(run);
    await send("plan", "plan");
    await review(send);
    const before = await run.history("ines");
    const approval = duringWrite(
      pool,
      holdHires,
      () => send("hr", "accept", {}, "leo"),
      () => {
        if (expires) sessions.delete("leo");
      },
    );
    const [result] = await Promise.allSettled([approval]);
    const history = await reader.history(
      "ines",
      "one",
      before[0].correlationId,
    );
    const profiles = await pool.query(
      "SELECT resource_id FROM office.hired_resources",
    );
    assert.deepEqual(
      {
        profiles: profiles.rowCount,
        approvals: history.filter(
          (e) => e.role === "hr" && e.action === "accept",
        ).length,
      },
      expires ? { profiles: 0, approvals: 0 } : { profiles: 3, approvals: 1 },
    );
    if (expires) {
      assert.equal(result.status, "rejected");
      assert.equal(result.reason.message, "DENIED");
      assert.deepEqual(history, before);
      await assert.rejects(run.inventory("ines"), /RUN_INVALIDATED/);
    } else {
      assert.equal(result.status, "fulfilled");
      assert.deepEqual(history, [...before, ...result.value]);
      assert.equal((await run.inventory("ines")).installed.length, 3);
    }
  });
}

test("un cambio de rol al guardar un lote revierte también la transacción compartida", async (t) => {
  const { pool, repo } = await setup(t);
  const { sessions, config } = sessionOffice(pool);
  const run = createTaskRun({
    ...job("one"),
    sessionId: "ines",
    resolveSession: (userId) => ({
      userId,
      workspaceId: "estudio",
      projectId: "one",
    }),
  });
  const send = commands(run);
  await send("plan", "plan");
  await review(send);
  const before = run.history("ines");
  await repo.appendEvents("ines", "one", before);
  const events = await send("hr", "accept", {}, "leo");
  await assert.rejects(
    duringWrite(
      pool,
      holdHires,
      () =>
        transaction(pool, async (db) => {
          const shared = createPostgresOffice(currentTransaction(db), config);
          await shared.appendEvents("leo", "one", events);
        }),
      () => {
        sessions.get("leo").role = "manager";
      },
    ),
    /DENIED/,
  );
  assert.deepEqual(
    await repo.history("ines", "one", before[0].correlationId),
    before,
  );
  assert.equal(
    (await pool.query("SELECT * FROM office.hired_resources")).rowCount,
    0,
  );
});

test("sustituir la sesión durante el alta del responsable revierte el proyecto", async (t) => {
  const { pool } = await setup(t);
  const { repo, sessions } = sessionOffice(pool);
  await assert.rejects(
    duringWrite(
      pool,
      "LOCK TABLE office.members IN SHARE MODE",
      () => repo.createProject("ines", "two"),
      () => {
        sessions.get("ines").userId = "eli";
      },
    ),
    /DENIED/,
  );
  sessions.get("ines").userId = "ines";
  await repo.createProject("ines", "two");
});

test("una aceptación de RRHH inventada no se puede adjuntar al historial", async (t) => {
  const { repo } = await setup(t);
  const run = await repo.startRun("ines", "one", job("one"));
  const send = commands(run);
  await send("plan", "plan");
  await review(send);
  const last = (await run.history("ines")).at(-1);
  const forged = {
    ...last,
    version: last.version + 1,
    action: "accept",
    state: "accepted",
    authorId: "leo",
    commandId: "forged",
  };
  delete forged.evidenceId;
  await assert.rejects(
    repo.appendEvents("leo", "one", [forged]),
    /INVALID_EVENT/,
  );
});

test("una restauración conjunta conserva altas y plantas, con permisos por proyecto", async (t) => {
  const { migrateProduct } = await import("../src/product.ts");
  const { migrateVault } = await import("../src/postgres-vault.ts");
  const { createFloorSessions, migrateFloors } = await import(
    "../src/floors.ts"
  );
  const setupModules = async (db) => {
    await migrate(db);
    await migrateProduct(db);
    await migrateVault(db);
    await migrateFloors(db);
    return createFloorSessions(db, "estudio", {
      exchange: async (userId) => ({
        workspaceId: "estudio",
        userId,
        mfa: false,
      }),
      resolveRole: async (_, id) => (id === "ines" ? "manager" : "member"),
    });
  };
  const { repo, pool } = await setup(t);
  const api = await setupModules(pool);
  const manager = await api.login("ines", 60);
  await api.floors(manager, "one", { action: "open", name: "Accesibilidad" });
  const run = await hire(repo);
  const [event] = await run.history("ines");
  await api.logout(manager);
  const restored = cluster.database(t, pool);
  const next = await setupModules(restored);
  const reader = await next.login("leo", 60);
  assert.deepEqual(
    (await next.floors(reader, "one")).floors.map((f) => f.number),
    [0],
  );
  const owner = await next.login("ines", 60);
  assert.deepEqual(
    (await next.floors(owner, "one")).floors.map((f) => f.number),
    [0, 1],
  );
  await next.publish(reader, "one", event.correlationId, (snapshot) => {
    assert.equal(
      JSON.parse(snapshot).find((p) => p.role === "hr").state,
      "accepted",
    );
  });
  const recovered = office(restored);
  await recovered.createProject("eli", "two");
  const second = await recovered.startRun("eli", "two", job("two"));
  assert.deepEqual((await second.staffing("eli")).hires, []);
  await assert.rejects(next.floors(reader, "two"), /DENIED/);
});
