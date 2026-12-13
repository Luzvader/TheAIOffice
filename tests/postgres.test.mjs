import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { startCluster } from "./postgres-cluster.mjs";
import { createPostgresOffice, migrate } from "../src/postgres.ts";
import { createTaskRun } from "../src/tasks.ts";
import proposal from "../examples/plan.json" with { type: "json" };
import policy from "../examples/project.json" with { type: "json" };

let cluster;
before(() => {
  cluster = startCluster();
});
after(() => cluster?.stop());

function setup(pool, workspaceId = "estudio") {
  const sessions = new Map([
    ["s1", { workspaceId, userId: "ines", role: "manager" }],
    ["s2", { workspaceId, userId: "leo", role: "member" }],
    ["s3", { workspaceId, userId: "eli", role: "manager" }],
    ["s4", { workspaceId, userId: "luz", role: "admin" }],
  ]);
  const active = new Set([...sessions.values()].map(({ userId }) => userId));
  const repo = createPostgresOffice(pool, {
    workspaceId,
    resolveSession: (id) => sessions.get(id),
    isActiveUser: (workspace, id) =>
      workspace === workspaceId && active.has(id),
  });
  return { repo, sessions, active };
}

async function taskRun(repo, sessionId, projectId) {
  const actor = await repo.requireProject(sessionId, projectId);
  const scope = { projectId, workspaceId: actor.workspaceId };
  return createTaskRun({
    policy: { ...policy, ...scope },
    proposal: { ...proposal, ...scope },
    sessionId,
    resolveSession: (session) => (session === sessionId ? actor : undefined),
  });
}

const denied = { message: "DENIED" };

test("una petición durante el intento y la nueva tarea de RRHH conservan su ejecución en PostgreSQL", async (t) => {
  const pool = cluster.database(t);
  await migrate(pool);
  const { repo } = setup(pool);
  await repo.createProject("s1", "portal");
  const actor = await repo.requireProject("s1", "portal");
  const staffing = {
    inventory: { workspaceId: "estudio", projectId: "portal", installed: [] },
    tokensPerHire: 120,
    catalog: [
      {
        id: "reader",
        kind: "plugin",
        capabilities: ["preview"],
        action: "install",
        permissions: ["read"],
        location: "local",
        trial: "passed",
      },
    ],
  };
  const run = createTaskRun({
    policy: { ...policy, staffing },
    proposal,
    sessionId: "s1",
    resolveSession: () => actor,
  });
  const initial = run.history("s1");
  await repo.appendEvents("s1", "portal", initial);
  for (const [i, action] of [
    "plan",
    "queue",
    "start",
    "request-hire",
  ].entries()) {
    const next = run.dispatch("s1", {
      schemaVersion: 1,
      taskId: "plan",
      commandId: "command-" + i,
      expectedVersion: i + 1,
      action,
      ...(i >= 2 && { attemptId: "active" }),
      ...(action === "request-hire" && {
        requires: [{ capability: "preview" }],
      }),
    });
    await repo.appendEvents("s1", "portal", next);
  }
  const history = await repo.history("s1", "portal", initial[0].correlationId);
  assert.deepEqual(history, run.history("s1"));
  assert.equal(history.at(-1).role, "hr");
  assert.doesNotMatch(JSON.stringify(history), /reader|preview/);
});

test("se conserva el rol de RRHH al recuperar los eventos de un proyecto", async (t) => {
  const pool = cluster.database(t);
  await migrate(pool);
  const { repo } = setup(pool);
  await repo.createProject("s1", "portal");
  const run = await taskRun(repo, "s1", "portal");
  const events = run.history("s1");
  const hr = { ...events[1], taskId: "hr", role: "hr", desk: 6 };
  await repo.appendEvents("s1", "portal", [...events, hr]);
  assert.deepEqual(
    (await repo.history("s1", "portal", hr.correlationId)).at(-1),
    hr,
  );
});

test("dos instalaciones limpias y migraciones concurrentes convergen sin repetir versiones", async (t) => {
  for (let i = 0; i < 2; i++) {
    const pool = cluster.database(t);
    await Promise.all([migrate(pool), migrate(pool)]);
    await migrate(pool);
    const { rows } = await pool.query(
      "SELECT version FROM office.migrations ORDER BY version",
    );
    assert.deepEqual(rows, [{ version: 1 }, { version: 2 }]);
    await setup(pool).repo.createProject("s1", "portal");
  }
});

test("la actualización conserva dos proyectos y la restauración conserva eventos y bajas", async (t) => {
  const pool = cluster.database(t);
  await migrate(pool, 1);
  const { repo } = setup(pool);
  const projects = ["portal", "web"];
  for (const id of projects) {
    await repo.createProject("s1", id);
    await repo.addMember("s1", id, "leo");
  }
  await migrate(pool);
  const histories = new Map();
  for (const id of projects) {
    const run = await taskRun(repo, "s2", id);
    const events = run.history("s2");
    await repo.appendEvents("s2", id, events);
    const cancelled = run.dispatch("s2", {
      schemaVersion: 1,
      commandId: "cancelar",
      taskId: "plan",
      expectedVersion: 1,
      action: "cancel",
    });
    await repo.appendEvents("s2", id, cancelled);
    histories.set(id, run.history("s2"));
  }
  await repo.removeMember("s1", "portal", "leo");

  const restored = cluster.database(t, pool);
  await migrate(restored);
  const copy = setup(restored).repo;
  for (const [id, events] of histories) {
    const correlation = events[0].correlationId;
    assert.deepEqual(await copy.history("s1", id, correlation), events);
    if (id === "portal")
      await assert.rejects(copy.history("s2", id, correlation), denied);
    else assert.deepEqual(await copy.history("s2", id, correlation), events);
  }
  await copy.addMember("s1", "portal", "leo");
  assert.equal((await copy.requireProject("s2", "portal")).userId, "leo");
});

test("una migración fallida revierte el DDL y se rechazan retrocesos o huellas alteradas", async (t) => {
  const pool = cluster.database(t);
  await migrate(pool, 1);
  for (const target of [0, 1.5, 3])
    await assert.rejects(migrate(pool, target), /INVALID_MIGRATION_TARGET/);
  await pool.query("CREATE TABLE office.events ()");
  await assert.rejects(migrate(pool), { code: "42P07" });
  const result = await pool.query(
    "SELECT version, to_regclass('office.tasks') AS tasks FROM office.migrations",
  );
  assert.deepEqual(result.rows, [{ version: 1, tasks: null }]);
  await pool.query("DROP TABLE office.events");
  await migrate(pool);
  await assert.rejects(migrate(pool, 1), /MIGRATION/);
  await pool.query(
    "UPDATE office.migrations SET checksum = 'changed' WHERE version = 1",
  );
  await assert.rejects(migrate(pool), /MIGRATION/);
});

test("solo el gestor del proyecto administra miembros y se revalida cada sesión", async (t) => {
  const pool = cluster.database(t);
  await migrate(pool);
  const { repo, sessions, active } = setup(pool);
  await assert.rejects(repo.createProject("s4", "portal"), denied);
  await assert.rejects(repo.createProject("s1", "a' OR true--"), denied);
  await repo.createProject("s1", "portal");
  await assert.rejects(repo.createProject("s3", "portal"), denied);
  await assert.rejects(repo.addMember("s1", "portal", "ausente"), denied);
  await repo.addMember("s1", "portal", "eli");
  await assert.rejects(repo.addMember("s3", "portal", "leo"), denied);
  await assert.rejects(repo.removeMember("s1", "portal", "ines"), denied);
  await assert.rejects(repo.removeMember("s1", "portal", "leo"), denied);
  await repo.addMember("s1", "portal", "leo");
  await repo.addMember("s1", "portal", "ines");
  await assert.rejects(repo.requireProject("s2", { id: "portal" }), denied);
  const check = () => repo.requireProject("s2", "portal");
  assert.deepEqual(await check(), {
    workspaceId: "estudio",
    projectId: "portal",
    userId: "leo",
  });
  active.delete("leo");
  await assert.rejects(check(), denied);
  active.add("leo");
  sessions.get("s1").role = "member";
  await assert.rejects(repo.removeMember("s1", "portal", "leo"), denied);
  sessions.get("s2").workspaceId = "otra";
  await assert.rejects(check(), denied);
  sessions.delete("s2");
  await assert.rejects(check(), denied);
  await assert.rejects(
    repo.requireProject({ role: "manager" }, "portal"),
    denied,
  );
});

test("los mismos ID de ejecución y tarea quedan separados por proyecto e instalación", async (t) => {
  const pool = cluster.database(t);
  await migrate(pool);
  const { repo } = setup(pool);
  const other = setup(pool, "otra").repo;
  const correlation = "e9cfc5b2-da50-4355-9c34-5ab5528743b3";
  for (const [store, project] of [
    [repo, "portal"],
    [repo, "web"],
    [other, "portal"],
  ]) {
    await store.createProject("s1", project);
    const run = await taskRun(store, "s1", project);
    const events = run.history("s1").map((event) => ({
      ...event,
      correlationId: correlation,
      commandId: correlation,
    }));
    await store.appendEvents("s1", project, events);
  }
  await repo.addMember("s1", "portal", "leo");
  const events = await repo.history("s2", "portal", correlation);
  assert.equal(events.length, 5);
  for (const event of events) {
    assert.equal(event.workspaceId, "estudio");
    assert.equal(event.projectId, "portal");
  }
  await assert.rejects(repo.history("s2", "web", correlation), denied);
  await assert.rejects(other.history("s2", "portal", correlation), denied);
  await assert.rejects(repo.appendEvents("s1", "web", events), denied);
  await assert.rejects(other.appendEvents("s1", "portal", events), denied);
  await assert.rejects(repo.appendEvents("s2", "portal", events), denied);
  await repo.removeMember("s1", "portal", "leo");
  await assert.rejects(repo.history("s2", "portal", correlation), denied);
  await assert.rejects(repo.appendEvents("s2", "portal", events), denied);
});

test("un lote inválido o concurrente no deja versiones parciales ni texto privado", async (t) => {
  const pool = cluster.database(t);
  await migrate(pool);
  const { repo } = setup(pool);
  await repo.createProject("s1", "portal");
  const run = await taskRun(repo, "s1", "portal");
  const events = run.history("s1");
  const append = (batch) => repo.appendEvents("s1", "portal", batch);
  const read = () => repo.history("s1", "portal", events[0].correlationId);
  await assert.rejects(
    append([{ ...events[0], note: "centinela" }]),
    /INVALID_EVENT/,
  );
  await assert.rejects(
    repo.history("s1", "portal", "otro"),
    /INVALID_CORRELATION/,
  );
  await assert.rejects(
    append([{ ...events[0], state: "accepted" }]),
    /INVALID_EVENT/,
  );
  await assert.rejects(append([...events, events[0]]), /VERSION_CONFLICT/);
  assert.deepEqual(await read(), []);
  await append(events);
  const planned = run.dispatch("s1", {
    schemaVersion: 1,
    commandId: "uno",
    action: "plan",
    taskId: "plan",
    expectedVersion: 1,
  });
  await assert.rejects(
    append([{ ...planned[0], version: 3 }]),
    /VERSION_CONFLICT/,
  );
  const results = await Promise.allSettled([append(planned), append(planned)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(
    results.find((r) => r.status === "rejected").reason.message,
    /VERSION_CONFLICT/,
  );
  for (const [action, expectedVersion, fields] of [
    ["queue", 2, {}],
    ["start", 3, { attemptId: "intento" }],
    ["submit", 4, { attemptId: "intento", evidenceId: "informe" }],
  ]) {
    await append(
      run.dispatch("s1", {
        schemaVersion: 1,
        commandId: action,
        taskId: "plan",
        action,
        expectedVersion,
        ...fields,
      }),
    );
  }
  assert.deepEqual(await read(), run.history("s1"));
});

test("PostgreSQL rechaza relaciones cruzadas incluso en SQL directo", async (t) => {
  const pool = cluster.database(t);
  await migrate(pool);
  const { repo } = setup(pool);
  const other = setup(pool, "otra").repo;
  await repo.createProject("s1", "portal");
  await repo.createProject("s1", "web");
  await repo.addMember("s1", "web", "leo");
  await other.createProject("s1", "portal");
  await other.addMember("s1", "portal", "eli");
  const run = await taskRun(repo, "s1", "portal");
  await repo.appendEvents("s1", "portal", run.history("s1"));
  for (const statement of [
    "INSERT INTO office.members (workspace_id, project_id, user_id) VALUES ('estudio', 'portal', 'eli')",
    "UPDATE office.projects SET manager_id = 'leo' WHERE workspace_id = 'estudio' AND project_id = 'portal'",
    "UPDATE office.events SET author_id = 'leo'",
    "UPDATE office.events SET author_id = 'eli'",
    "UPDATE office.events SET project_id = 'web'",
    "UPDATE office.events SET workspace_id = 'otra'",
  ])
    await assert.rejects(pool.query(statement), { code: "23503" });
});

test("cada evento debe pertenecer al autor y al proyecto vigentes al guardar", async (t) => {
  const pool = cluster.database(t);
  await migrate(pool);
  const { repo } = setup(pool);
  for (const project of ["portal", "web"]) {
    await repo.createProject("s1", project);
    await repo.addMember("s1", project, "leo");
  }
  const run = await taskRun(repo, "s2", "portal");
  const events = run.history("s2");
  const append = (batch) => repo.appendEvents("s2", "portal", batch);
  const read = () => repo.history("s1", "portal", events[0].correlationId);
  for (const change of [{ authorId: "ines" }, { projectId: "web" }]) {
    const mixed = [events[0], { ...events[1], ...change }];
    await assert.rejects(append(mixed), denied);
    assert.deepEqual(await read(), []);
  }
  await append(events);
  const planned = run.dispatch("s2", {
    schemaVersion: 1,
    commandId: "planificar",
    taskId: "plan",
    expectedVersion: 1,
    action: "plan",
  });
  await repo.removeMember("s1", "portal", "leo");
  await assert.rejects(append(planned), denied);
  assert.deepEqual(await read(), events);
  assert.equal((await repo.requireProject("s2", "web")).userId, "leo");
  await repo.addMember("s1", "portal", "leo");
  await append(planned);
  assert.deepEqual(await read(), run.history("s2"));
});

test("las migraciones de módulos conviven y rechazan cambios de versiones aplicadas", async (t) => {
  const { migrateModule } = await import("../src/migrations.ts");
  const pool = cluster.database(t);
  const a = "CREATE TABLE office.sample_a (id int)";
  const b = "CREATE TABLE office.sample_b (id int)";
  await Promise.all([
    migrateModule(pool, "a", [a]),
    migrateModule(pool, "b", [b]),
    migrateModule(pool, "a", [a]),
  ]);
  const next = "INSERT INTO office.sample_a VALUES (1)";
  await migrateModule(pool, "a", [a, next]);
  await migrateModule(pool, "a", [a, next]);
  await assert.rejects(migrateModule(pool, "a", [a]), /MIGRATION_MISMATCH/);
  await assert.rejects(migrateModule(pool, "b", [a]), /MIGRATION_MISMATCH/);
  await assert.rejects(migrateModule(pool, "b", [b, next, a]), {
    code: "42P07",
  });
  await migrateModule(pool, "b", [b]);
  assert.deepEqual((await pool.query("SELECT id FROM office.sample_a")).rows, [
    { id: 1 },
  ]);
});
