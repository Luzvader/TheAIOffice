import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import https from "node:https";
import { startCluster } from "./postgres-cluster.mjs";
import { createPostgresOffice, migrate } from "../src/postgres.ts";
import { createQueue } from "../src/queue.ts";
import { revokeSessions } from "../src/identity.ts";

import { createTaskRun } from "../src/tasks.ts";
import policy from "../examples/project.json" with { type: "json" };
import proposal from "../examples/plan.json" with { type: "json" };

let cluster, pem;
before(() => {
  pem = execFileSync("openssl", [
    "req",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:prime256v1",
    "-nodes",
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=IP:127.0.0.1",
    "-keyout",
    "-",
  ]);
  cluster = startCluster();
});
after(() => cluster?.stop());

const root = "/projects/portal";
const office = root + "/office";
const tasks = root + "/tasks";
const previews = root + "/previews";
const summary = "Mejora el alta en móvil";

async function setup(t, tokens = 100) {
  const { createProductHandler, migrateProduct } = await import(
    "../src/product.ts"
  );
  const pool = cluster.database(t);
  await migrate(pool);
  const roles = new Map([
    ["alma", "manager"],
    ["teo", "member"],
    ["iris", "member"],
    ["chief", "admin"],
  ]);
  function services(workspaceId) {
    const config = {
      workspaceId,
      resolveSession: (userId) => ({
        workspaceId,
        userId,
        role: roles.get(userId),
      }),
      isActiveUser: (w, id) => w === workspaceId && roles.has(id),
    };
    return {
      repo: createPostgresOffice(pool, config),
      queue: createQueue(pool, { ...config, tokensFor: () => 10 }),
    };
  }
  for (const name of ["norte", "sur"]) {
    const { repo } = services(name);
    for (const id of ["portal", "web"]) {
      await repo.createProject("alma", id);
      await repo.addMember("alma", id, "teo");
      await repo.addMember("alma", id, "iris");
    }
  }
  await migrateProduct(pool);
  const { repo, queue } = services("norte");
  for (const userId of ["alma", "teo"])
    await queue.provision("chief", {
      projectId: "portal",
      userId,
      workspaceTokens: tokens,
      projectTokens: tokens,
      userTokens: tokens,
    });

  async function serve(db = pool, workspaceId = "norte") {
    await migrateProduct(db);
    const server = https.createServer({ key: pem, cert: pem });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const { port } = server.address();
    const origin = "https://127.0.0.1:" + port;
    const codes = new Map();
    server.on(
      "request",
      createProductHandler(db, {
        workspaceId,
        origin,
        async exchange(code) {
          const userId = codes.get(code);
          codes.delete(code);
          return { workspaceId, userId, mfa: false };
        },
        async resolveRole(w, id) {
          return w === workspaceId ? roles.get(id) : null;
        },
      }),
    );
    async function call(session, path, data, status = 200) {
      const request = https.request({
        host: "127.0.0.1",
        port,
        path,
        method: data === undefined ? "GET" : "POST",
        ca: pem,
        agent: false,
        signal: AbortSignal.timeout(8000),
        headers: {
          ...(session.cookie && { cookie: session.cookie }),
          origin,
          "content-type": "application/json",
          "x-office-csrf": session.csrf ?? "login",
        },
      });
      const pending = once(request, "response");
      request.end(JSON.stringify(data));
      const [response] = await pending;
      const { headers } = response;
      const parts = [];
      for await (const chunk of response) parts.push(chunk);
      const text = Buffer.concat(parts).toString();
      if (Array.isArray(status)) {
        assert.ok(status.includes(response.statusCode), path);
        status = response.statusCode;
      } else assert.equal(response.statusCode, status, path);
      assert.equal(headers["cache-control"], "no-store");
      if (status === 403) return assert.equal(text, "");
      if (path.endsWith(".svg")) {
        assert.match(headers["content-type"], /^image\/svg\+xml/);
        assert.match(headers["content-security-policy"], /default-src 'none'/);
        return text;
      }
      const body = JSON.parse(text);
      if (path === "/login")
        return {
          cookie: headers["set-cookie"][0].split(";")[0],
          csrf: body.csrf,
        };
      return body;
    }
    function login(user) {
      const code = randomUUID();
      codes.set(code, user);
      return call({}, "/login", { code });
    }
    return { login, call };
  }
  const { login, call } = await serve();
  const [owner, reader, other] = await Promise.all(
    ["alma", "teo", "iris"].map(login),
  );
  async function draft(session = owner, reviewerId = "teo") {
    const { threadId } = await call(
      session,
      root + "/threads",
      { text: "nota-" + randomUUID() },
      201,
    );
    return call(session, previews, { threadId, summary, reviewerId });
  }
  return {
    pool,
    repo,
    queue,
    roles,
    serve,
    login,
    call,
    owner,
    reader,
    other,
    draft,
  };
}

test("un plano por proyecto e instalación, configurable solo por su manager actual", async (t) => {
  const { pool, repo, roles, serve, call, owner, reader } = await setup(t);
  const plans = await Promise.all(
    Array.from({ length: 6 }, () => call(reader, office)),
  );
  for (const plan of plans) assert.deepEqual(plan, plans[0]);
  const home = plans[0];
  const web = await call(owner, "/projects/web/office");
  const south = await serve(pool, "sur");
  const remote = await south.call(await south.login("alma"), office);
  for (const plan of [web, remote]) {
    assert.notEqual(home.id, plan.id);
    for (const agent of home.agents)
      assert.ok(!plan.agents.some((a) => a.id === agent.id));
  }
  const options = {
    name: "Portal & Sur",
    theme: "sea",
    agents: [{ desk: 3, name: "Mar", look: 2 }],
  };
  await call({}, office, undefined, 403);
  await call(reader, office, options, 403);
  await call({ ...owner, csrf: "wrong" }, office, options, 403);
  await call(owner, office, { ...options, seed: randomUUID() }, 403);
  await call(owner, office + ".svg", options, 403);
  roles.set("alma", "member");
  await call(owner, office, options, 403);
  roles.set("alma", "manager");
  roles.set("teo", "manager");
  await call(reader, office, options, 403);
  const edited = await call(owner, office, options);
  assert.equal(edited.id, home.id);
  assert.deepEqual(edited.rooms, home.rooms);
  assert.equal(edited.agents[2].name, "Mar");
  assert.equal(edited.agents[2].id, home.agents[2].id);
  assert.deepEqual(await call(reader, office), edited);
  assert.deepEqual(await call(reader, "/projects/web/office"), web);
  assert.match(await call(reader, office + ".svg"), /Portal &amp; Sur/);
  const restored = await serve(cluster.database(t, pool));
  assert.deepEqual(
    await restored.call(await restored.login("teo"), office),
    edited,
  );
  await repo.removeMember("alma", "portal", "teo");
  await call(reader, office, undefined, 403);
  await call(reader, office + ".svg", undefined, 403);
  assert.deepEqual(await call(reader, "/projects/web/office"), web);
  await revokeSessions(pool, "norte", "alma");
  await call(owner, office, options, 403);
});

test("solo el resumen aprobado sale del hilo y la revisión independiente sobrevive a una restauración", async (t) => {
  const { pool, repo, serve, login, call, queue, owner, reader, other } =
    await setup(t);
  const note = "nota-" + randomUUID();
  const { threadId } = await call(
    owner,
    root + "/threads",
    { text: note },
    201,
  );
  const input = { threadId, summary, reviewerId: "teo" };
  await call(reader, previews, input, 403);
  await call(await login("alma"), previews, input, 403);
  await call(owner, "/projects/web/previews", input, 403);
  await call(owner, previews, { ...input, reviewerId: "alma" }, 403);
  await call(owner, previews, { ...input, reviewerId: "unknown" }, 403);
  await call(owner, previews, { ...input, summary: " " }, 403);
  const preview = await call(owner, previews, input);
  assert.equal(preview.summary, summary);
  assert.equal(preview.reviewerId, "teo");
  assert.equal(preview.maxTokens, 60);
  assert.deepEqual(await call(reader, tasks), { tasks: [] });
  const approval = { previewId: preview.previewId, approved: true };
  await call(owner, tasks, { ...approval, approved: false }, 403);
  await call(owner, tasks, { ...approval, summary: "otra" }, 403);
  await call(owner, "/projects/web/tasks", approval, 403);
  await call(other, tasks, approval, 403);
  await call(await login("alma"), tasks, approval, 403);
  const [run, replay] = await Promise.all([
    call(owner, tasks, approval),
    call(owner, tasks, approval),
  ]);
  assert.deepEqual(replay, run);
  assert.equal(run.state, "review");
  assert.equal(run.version, 1);
  assert.equal(run.summary, summary);
  assert.equal(run.authorId, "alma");
  assert.equal(run.reviewerId, "teo");
  const task = tasks + "/" + run.correlationId;
  assert.deepEqual(await call(reader, task), run);
  const history = await repo.history("teo", "portal", run.correlationId);
  assert.deepEqual(
    history.filter((e) => e.action === "created").map((e) => e.role),
    ["ceo", "leader", "specialist", "specialist", "auditor"],
  );
  assert.deepEqual(await call(reader, "/projects/web/tasks"), { tasks: [] });
  await call(reader, task.replace("portal", "web"), undefined, 403);
  const south = await serve(pool, "sur");
  await south.call(await south.login("teo"), task, undefined, 403);
  await call(reader, task + "/accept", { version: 1 }, 403);
  await call(other, task + "/object", { version: 1 }, 403);
  await call(await login("alma"), task + "/object", { version: 1 }, 403);
  const objection = await call(reader, task + "/object", { version: 1 });
  assert.equal(objection.state, "changes");
  assert.match(objection.objection, /sin correo/);
  await call(reader, task + "/correct", { version: 2 }, 403);
  await call(owner, task + "/correct", { version: 1 }, 403);
  await call(
    owner,
    task + "/correct",
    { version: 2, evidenceId: "inventada" },
    403,
  );
  const restored = await serve(cluster.database(t, pool));
  const corrected = await restored.call(
    await restored.login("alma"),
    task + "/correct",
    { version: 2 },
  );
  assert.equal(corrected.version, 3);
  assert.equal(corrected.state, "review");
  const freshReviewer = await restored.login("teo");
  const accepted = await restored.call(freshReviewer, task + "/accept", {
    version: 3,
  });
  assert.equal(accepted.version, 4);
  assert.equal(accepted.state, "accepted");
  assert.equal(accepted.used, 45);
  assert.match(JSON.stringify(accepted.evidence), /sin correo/);
  await call(owner, task + "/correct", { version: 2 });
  await call(owner, task + "/accept", { version: 3 }, 403);
  const complete = await call(reader, task + "/accept", { version: 3 });
  assert.deepEqual(await call(owner, task), complete);
  assert.deepEqual(await call(reader, tasks), { tasks: [complete] });
  assert.equal(await queue.balance("alma", "portal"), 55);
  const attempts = await queue.list("alma", "portal");
  assert.equal(attempts.length, 6);
  assert.ok(attempts.every((a) => a.state === "settled"));
  const events = await repo.history("teo", "portal", run.correlationId);
  assert.equal(
    events.filter((e) => e.action === "accept" && e.authorId === "teo").length,
    5,
  );
  const visible = JSON.stringify([
    complete,
    events,
    attempts,
    await call(reader, office),
  ]);
  for (const hidden of [note, threadId, preview.previewId, owner.csrf])
    assert.ok(!visible.includes(hidden));
  assert.deepEqual(await call(owner, root + "/threads/" + threadId), {
    messages: [note],
  });
  await call(reader, root + "/threads/" + threadId, undefined, 403);
  await call(reader, task + "/accept", { version: 4 }, 403);
});

test("el saldo insuficiente revierte también encargos y eventos", async (t) => {
  const { pool, owner, call, draft, queue } = await setup(t, 12);
  const { previewId } = await draft();
  await call(owner, tasks, { previewId, approved: true }, 403);
  assert.deepEqual(await call(owner, tasks), { tasks: [] });
  assert.equal((await pool.query("SELECT * FROM office.events")).rowCount, 0);
  assert.deepEqual(await queue.list("alma", "portal"), []);
  assert.equal(await queue.balance("alma", "portal"), 12);
});

test("la baja de cualquiera de los participantes invalida la aprobación pendiente incluso tras la realta", async (t) => {
  const { owner, reader, call, repo, draft, roles } = await setup(t);
  const { previewId } = await draft();
  const run = await call(reader, tasks, {
    previewId: (await draft(reader, "alma")).previewId,
    approved: true,
  });
  const task = tasks + "/" + run.correlationId;
  roles.delete("teo");
  await call(reader, task, undefined, 403);
  roles.set("teo", "member");
  await repo.removeMember("alma", "portal", "teo");
  await call(reader, task, undefined, 403);
  await call(owner, task + "/object", { version: 1 }, 403);
  await repo.addMember("alma", "portal", "teo");
  await call(owner, tasks, { previewId, approved: true }, 403);
  await call(owner, task + "/object", { version: 1 }, 403);
});

test("la evidencia pertenece a los puestos de la oficina aunque cambie su diseño", async (t) => {
  const { owner, reader, call, draft } = await setup(t);
  const { previewId } = await draft();
  const run = await call(owner, tasks, { previewId, approved: true });
  const edited = await call(owner, office, {
    name: "Estudio",
    agents: [{ desk: 4, name: "Eva", look: 1 }],
  });
  const task = tasks + "/" + run.correlationId;
  await call(reader, task + "/object", { version: 1 });
  await call(reader, task + "/object", { version: 1 });
  const report = await call(owner, task + "/correct", { version: 2 });
  assert.equal(report.officeId, edited.id);
  assert.deepEqual(
    report.evidence.map((e) => e.agentId),
    [...edited.agents.map((a) => a.id), edited.agents[3].id],
  );
  assert.deepEqual(report.evidence.slice(0, 5), run.evidence);
});

test("una vista previa caducada nunca consume saldo ni deja eventos", async (t) => {
  const { owner, call, pool, queue, draft } = await setup(t);
  const { previewId } = await draft();
  await pool.query(
    "UPDATE office.briefs SET expires_at=clock_timestamp() WHERE preview_id=$1",
    [previewId],
  );
  await call(owner, tasks, { previewId, approved: true }, 403);
  assert.equal(await queue.balance("alma", "portal"), 100);
  assert.equal((await pool.query("SELECT * FROM office.events")).rowCount, 0);
});

test("se rechazan cambios de evidencia e historial antes de aceptar", async (t) => {
  const { owner, reader, call, pool, draft } = await setup(t);
  const { previewId } = await draft();
  const run = await call(owner, tasks, { previewId, approved: true });
  const task = tasks + "/" + run.correlationId;
  await call(reader, task + "/object", { version: 1 });
  const report = await call(owner, task + "/correct", { version: 2 });
  const { evidenceId, attemptId } = report.evidence.at(-1);
  const updateReceipt = (id) =>
    pool.query(
      "UPDATE office.queue_attempts SET evidence_id=$1 WHERE attempt_id=$2",
      [id, attemptId],
    );
  await updateReceipt(randomUUID());
  await call(owner, task, undefined, 403);
  await call(reader, tasks, undefined, 403);
  await call(owner, task + "/correct", { version: 2 }, 403);
  await call(reader, task + "/accept", { version: 3 }, 403);
  assert.equal(
    (await pool.query("SELECT * FROM office.events WHERE action='accept'"))
      .rowCount,
    0,
  );
  await updateReceipt(evidenceId);
  await pool.query(
    "UPDATE office.events SET evidence_id=$1 WHERE attempt_id=$2 AND action='submit'",
    [randomUUID(), attemptId],
  );
  await call(reader, task + "/accept", { version: 3 }, 403);
  await call(owner, task, undefined, 403);
  await call(owner, tasks, { previewId, approved: true }, 403);
  await pool.query(
    "UPDATE office.events SET evidence_id=$1 WHERE attempt_id=$2 AND action='submit'",
    [evidenceId, attemptId],
  );
  assert.deepEqual(await call(owner, task), report);
});

test("una referencia a la transacción caduca al devolver la conexión", async (t) => {
  const { currentTransaction, transaction } = await import(
    "../src/migrations.ts"
  );
  const pool = cluster.database(t);
  const context = await transaction(pool, async (db) => currentTransaction(db));
  await assert.rejects(
    transaction(context, async () => {}),
    /TRANSACTION_REQUIRED/,
  );
});

test("encargo junto a un trabajo anterior aún en espera", async (t) => {
  const { call, owner, draft, queue, repo } = await setup(t);
  const scope = { workspaceId: "norte", projectId: "portal" };
  const actor = await repo.requireProject("alma", "portal");
  const task = createTaskRun({
    policy: { ...policy, ...scope, members: ["alma", "teo"] },
    proposal: { ...proposal, ...scope },
    sessionId: "alma",
    resolveSession: () => actor,
  });
  const action = (act, n) =>
    task.dispatch("alma", {
      schemaVersion: 1,
      commandId: act,
      taskId: "plan",
      action: act,
      expectedVersion: n,
    });
  action("plan", 1);
  const [{ correlationId, taskId, version }] = action("queue", 2);
  await repo.appendEvents("alma", "portal", task.history("alma"));
  await queue.enqueue("alma", "portal", {
    correlationId,
    taskId,
    version,
    attemptId: "anterior",
  });
  const { previewId } = await draft();
  assert.equal(await queue.balance("alma", "portal"), 90);
  const report = await call(owner, tasks, { previewId, approved: true });
  assert.equal(report.state, "review");
  assert.equal(
    (await queue.list("alma", "portal")).find((a) => a.attemptId === "anterior")
      .state,
    "pending",
  );
});

test("el cambio de rol durante una espera impide que un antiguo manager modifique la oficina", async (t) => {
  const { call, owner, reader, pool, roles } = await setup(t);
  const original = await call(reader, office);
  const blocker = await pool.connect();
  let pending;
  try {
    await blocker.query("BEGIN");
    await blocker.query("SELECT * FROM office.project_offices FOR UPDATE");
    pending = call(owner, office, { name: "Nueva oficina" }, 403);
    for (let i = 0; ; i++) {
      const rows = await pool.query(
        "SELECT pid FROM pg_stat_activity WHERE wait_event_type='Lock' AND datname=current_database() AND query like '%office.project_offices%'",
      );
      if (rows.rowCount) break;
      assert(i < 200);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    roles.set("alma", "member");
    await call(owner, office, { name: "Otra oficina" }, 403);
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
  }
  await pending;
  assert.deepEqual(await call(reader, office), original);
});

test("cambiar el tema conserva la personalización del equipo y de la oficina", async (t) => {
  const { call, owner, reader } = await setup(t);
  await call(owner, office, {
    name: "Estudio",
    agents: [{ desk: 3, name: "María" }],
  });
  await call(owner, office, { theme: "iris" });
  const result = await call(reader, office);
  assert.equal(result.name, "Estudio");
  assert.equal(result.agents[2].name, "María");
  const changed = await call(owner, office, {
    agents: [
      { desk: 3, look: 1 },
      { desk: 1, name: "Lucía" },
    ],
  });
  assert.equal(changed.agents[2].name, "María");
  assert.equal(changed.agents[2].look, 1);
  assert.equal(changed.theme, "iris");
  assert.deepEqual(await call(owner, office, {}), changed);
  const original = await call(owner, office, { reset: true });
  assert.equal(original.name, "Oficina portal");
  assert.equal(original.id, changed.id);
  assert.deepEqual(original.rooms, changed.rooms);
});

test("la versión compartida mantiene coherencia si cambia el resumen de la base al restaurar", async (t) => {
  const { call, owner, reader, draft, pool } = await setup(t);
  const { previewId } = await draft();
  const report = await call(owner, tasks, { previewId, approved: true });
  const task = tasks + "/" + report.correlationId;
  await call(reader, task + "/object", { version: 1 });
  await call(owner, task + "/correct", { version: 2 });
  await pool.query(
    "UPDATE office.briefs SET summary='Otro encargo' WHERE preview_id=$1",
    [previewId],
  );
  await call(reader, task + "/accept", { version: 3 }, 403);
  assert.equal((await call(owner, task)).state, "review");
});

async function revokeWhileBlocked(pool, roles, block, request) {
  const blocker = await pool.connect();
  let pending;
  try {
    await blocker.query("BEGIN");
    await blocker.query(block);
    pending = request().catch((error) => error);
    for (let i = 0; ; i++) {
      const row = await pool.query(
        "SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock' AND datname=current_database() AND $1=ANY(pg_blocking_pids(pid))",
        [blocker.processID],
      );
      if (row.rowCount) break;
      assert(i < 200);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    roles.set("teo", null);
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
  }
  const failure = await pending;
  if (failure) throw failure;
}

test("revocar el rol durante la reserva revierte el gasto, los eventos y el encargo", async (t) => {
  const { call, draft, reader, pool, roles, owner } = await setup(t);
  const { previewId } = await draft(reader, "alma");
  await revokeWhileBlocked(
    pool,
    roles,
    "SELECT * FROM office.queue_quotas FOR UPDATE",
    () => call(reader, tasks, { previewId, approved: true }, 403),
  );
  assert.deepEqual(await call(owner, tasks), { tasks: [] });
  assert.equal(
    (
      await pool.query(
        "SELECT available FROM office.queue_quotas WHERE user_id='teo'",
      )
    ).rows[0].available,
    100,
  );
  assert.equal((await pool.query("SELECT * FROM office.events")).rowCount, 0);
});

test("revocar el rol al guardar una vista previa descarta la escritura", async (t) => {
  const { call, reader, pool, roles } = await setup(t);
  const { threadId } = await call(
    reader,
    root + "/threads",
    { text: "nota-" + randomUUID() },
    201,
  );
  await revokeWhileBlocked(
    pool,
    roles,
    "LOCK office.briefs IN SHARE MODE",
    () =>
      call(reader, previews, { threadId, summary, reviewerId: "alma" }, 403),
  );
  assert.equal((await pool.query("SELECT * FROM office.briefs")).rowCount, 0);
});

test("revocar el rol mientras se revisa deja intacta la última versión", async (t) => {
  const { call, draft, reader, pool, roles, owner } = await setup(t);
  const { previewId } = await draft();
  const report = await call(owner, tasks, { previewId, approved: true });
  const task = tasks + "/" + report.correlationId;
  await revokeWhileBlocked(
    pool,
    roles,
    "SELECT * FROM office.briefs FOR UPDATE",
    () => call(reader, task + "/object", { version: 1 }, 403),
  );
  assert.deepEqual(await call(owner, task), report);
});

test("consultas y reintentos rechazan un informe alterado o ajeno", async (t) => {
  const { call, draft, reader, pool, owner, queue } = await setup(t);
  const { previewId } = await draft();
  const approval = { previewId, approved: true };
  const run = await call(owner, tasks, approval);
  const task = tasks + "/" + run.correlationId;
  const report = await call(reader, task + "/object", { version: 1 });
  const other = await call(owner, tasks, {
    previewId: (await draft()).previewId,
    approved: true,
  });
  const replace = (report) =>
    pool.query("UPDATE office.briefs SET report=$1 WHERE preview_id=$2", [
      report,
      previewId,
    ]);
  for (const changed of [
    { ...report, used: 999 },
    { ...report, used: 1 },
    { ...report, summary: "texto-" + randomUUID() },
    { ...report, evidence: other.evidence },
    { ...report, extra: randomUUID() },
    { ...report, authorId: "iris" },
    other,
  ]) {
    await replace(changed);
    await call(owner, tasks, approval, 403);
    await call(reader, task + "/object", { version: 1 }, 403);
    await call(reader, tasks, undefined, 403);
    await call(reader, task, undefined, 403);
  }
  await replace(report);
  assert.deepEqual(await call(owner, tasks, approval), report);
  assert.deepEqual(
    await call(reader, task + "/object", { version: 1 }),
    report,
  );
  assert.deepEqual(await call(reader, tasks), { tasks: [other, report] });
  assert.equal(await queue.balance("alma", "portal"), 24);
});

test("la lectura y la aceptación exigen todos los intentos liquidados exactamente como en el plan", async (t) => {
  const { call, draft, reader, pool, owner, queue } = await setup(t);
  const { previewId } = await draft();
  const run = await call(owner, tasks, { previewId, approved: true });
  const task = tasks + "/" + run.correlationId;
  await call(reader, task + "/object", { version: 1 });
  const corrected = await call(owner, task + "/correct", { version: 2 });
  const { attemptId, evidenceId } = corrected.evidence.at(-1);
  const original = await pool.query(
    "SELECT version FROM office.queue_attempts WHERE attempt_id=$1",
    [attemptId],
  );
  async function denied() {
    await call(reader, task, undefined, 403);
    await call(owner, tasks, { previewId, approved: true }, 403);
    await call(reader, task + "/accept", { version: 3 }, 403);
    const result = await pool.query(
      "SELECT version FROM office.briefs WHERE preview_id=$1",
      [previewId],
    );
    assert.equal(result.rows[0].version, 3);
    assert.equal(
      (await pool.query("SELECT * FROM office.events WHERE action='accept'"))
        .rowCount,
      0,
    );
  }
  for (const changes of [
    "resolved_by='teo'",
    "resolution='reconcile'",
    "tokens=11",
    "version=1",
    "user_id='teo'",
    "used=8",
    "state='uncertain',used=NULL,evidence_id=NULL,resolution=NULL,resolved_by=NULL",
  ]) {
    await pool.query(
      "UPDATE office.queue_attempts SET " + changes + " WHERE attempt_id=$1",
      [attemptId],
    );
    await denied();
    await pool.query(
      `
      UPDATE office.queue_attempts SET resolved_by='alma',resolution='settle',tokens=10,
        version=$2,user_id='alma',used=7,state='settled',evidence_id=$3 WHERE attempt_id=$1`,
      [attemptId, original.rows[0].version, evidenceId],
    );
  }
  await pool.query(
    `
    INSERT INTO office.queue_attempts(workspace_id,project_id,user_id,attempt_id,correlation_id,task_id,version,tokens)
    VALUES('norte','portal','teo','extra',$1,'qa',1,10)`,
    [run.correlationId],
  );
  await denied();
  await pool.query(
    "DELETE FROM office.queue_attempts WHERE attempt_id='extra'",
  );
  await pool.query(
    "UPDATE office.tasks SET version=version-1 WHERE correlation_id=$1 AND task_id='qa'",
    [run.correlationId],
  );
  await denied();
  await pool.query(
    "UPDATE office.tasks SET version=version+1 WHERE correlation_id=$1 AND task_id='qa'",
    [run.correlationId],
  );
  assert.deepEqual(await call(owner, task), corrected);
  assert.equal(
    (await call(reader, task + "/accept", { version: 3 })).state,
    "accepted",
  );
  assert.equal(await queue.balance("alma", "portal"), 55);
});

test("el estudio solo ofrece editar al manager de este proyecto, también tras cambiar de rol", async (t) => {
  const { call, reader, owner, roles } = await setup(t);
  const route = office + "/access";
  assert.deepEqual(await call(owner, route), { canEdit: true });
  assert.deepEqual(await call(reader, route), { canEdit: false });
  roles.set("teo", "manager");
  assert.deepEqual(await call(reader, route), { canEdit: false });
  roles.set("alma", "member");
  assert.deepEqual(await call(owner, route), { canEdit: false });
  await call(owner, route, {}, 403);
  await call({}, route, undefined, 403);
});

test("la plantilla se conserva al editar, restaurar la base y restablecer la decoración", async (t) => {
  const { call, owner, reader, roles, serve, pool } = await setup(t);
  const old = await call(owner, office, {
    name: "Estudio",
    agents: [{ desk: 2, name: "Paz" }],
  });
  assert.equal(old.agentLimit, 12);
  assert.deepEqual(old.agentTeams, []);
  const web = await call(reader, "/projects/web/office");
  const patch = {
    agentLimit: 15,
    agentTeams: [" Ｗeb ", "WEB", "<QA>"],
    agents: [{ desk: 6, name: "Mar", look: 7, gender: "woman" }],
  };
  await call(reader, office, patch, 403);
  roles.set("teo", "manager");
  await call(reader, office, patch, 403);
  roles.set("teo", "member");
  await call({ ...owner, csrf: "incorrecto" }, office, patch, 403);
  await call(owner, office, { agentTeams: Array(8).fill("QA") }, 403);
  assert.deepEqual(await call(reader, office), old);
  const first = await call(owner, office, patch);
  assert.deepEqual(first.agents.slice(0, 5), old.agents);
  assert.equal(first.agents[5].gender, "woman");
  const teams = ["Web", "Web", "<QA>", ...Array(7).fill("UX")];
  const grown = await call(owner, office, {
    agentTeams: ["weB", ...teams.slice(1)],
  });
  assert.deepEqual(grown.agentTeams, teams);
  assert.deepEqual(grown.agents.slice(0, 8), first.agents);
  const changed = await call(owner, office, {
    agents: [
      { desk: 6, gender: null },
      { desk: 15, name: "Sol" },
    ],
    theme: "iris",
  });
  assert.equal(changed.agentLimit, 15);
  assert.deepEqual(changed.agentTeams, teams);
  assert.equal(changed.agents[5].name, "Mar");
  assert.equal(changed.agents[5].look, 7);
  assert.ok(!("gender" in changed.agents[5]));
  assert.equal(changed.agents[14].name, "Sol");
  const svg = await call(reader, office + ".svg");
  assert.match(svg, /10 estancias · 15 puestos/);
  assert.match(svg, /data-room="hr"/);
  assert.match(svg, /2 salas de descanso/);
  assert.match(svg, /3 salas de reuniones/);
  assert.match(svg, /Líder · &lt;QA&gt;/);
  for (const invalid of [
    { agentLimit: 14 },
    { agentLimit: 101 },
    { agentTeams: [] },
    { agentTeams: ["QA", ...teams.slice(1)] },
    { agents: [{ desk: 16, name: "Luz" }] },
    { agentLimit: 16, agents: [{ desk: 16, look: 1 }] },
  ]) {
    await call(owner, office, { ...invalid, name: "Descartar" }, 403);
  }
  assert.deepEqual(await call(reader, office), changed);
  assert.deepEqual(await call(reader, "/projects/web/office"), web);
  const south = await serve(pool, "sur");
  const isolated = await south.call(await south.login("alma"), office);
  assert.equal(isolated.agents.length, 5);
  assert.equal(isolated.agentLimit, 12);
  const fresh = await serve(cluster.database(t, pool));
  assert.deepEqual(await fresh.call(await fresh.login("teo"), office), changed);
  const reset = await call(owner, office, { reset: true });
  assert.equal(reset.name, "Oficina portal");
  assert.equal(reset.agentLimit, 15);
  assert.deepEqual(reset.agentTeams, teams);
  assert.deepEqual(
    reset.agents.map((a) => a.id),
    changed.agents.map((a) => a.id),
  );
  assert.deepEqual(await call(reader, office), reset);
});

test("dos altas incompatibles conservan solo la primera y los parches independientes se combinan", async (t) => {
  const { call, login, owner, reader } = await setup(t);
  const other = await login("alma");
  const choices = ["QA", "Finanzas"];
  const results = await Promise.all(
    [owner, other].map((session, i) =>
      call(
        session,
        office,
        { name: choices[i], agentTeams: [choices[i]] },
        [200, 403],
      ),
    ),
  );
  assert.equal(results.filter(Boolean).length, 1);
  const saved = await call(reader, office);
  assert.deepEqual(saved, results.find(Boolean));
  assert.deepEqual(saved.agentTeams, [saved.name]);
  await Promise.all([
    call(owner, office, { agents: [{ desk: 6, name: "Paz" }] }),
    call(other, office, {
      agentLimit: 100,
      agentTeams: [...saved.agentTeams, ...Array(94).fill("I+D")],
    }),
  ]);
  const plan = await call(reader, office);
  assert.equal(plan.agents[5].name, "Paz");
  assert.equal(plan.agents[5].id, saved.agents[5].id);
  assert.equal(plan.agentLimit, 100);
  assert.equal(plan.agents.length, 100);
  const limited = await call(owner, office, {
    agents: [{ desk: 100, look: 0 }],
  });
  assert.equal(limited.agents[99].look, 0);
  assert.deepEqual(await call(reader, office), limited);
});

test("los nombres antiguos siguen siendo recuperables sin reescribirlos al abrir o ampliar", async (t) => {
  const { call, owner, reader, pool } = await setup(t);
  const old = await call(reader, office);
  const legacy = {
    theme: "sea",
    agents: [
      { desk: 1, name: "🌙".repeat(10), look: 5 },
      { desk: 2, name: "Paz" },
    ],
  };
  const where = " WHERE workspace_id='norte' AND project_id='portal'";
  await pool.query("UPDATE office.project_offices SET options=$1" + where, [
    legacy,
  ]);
  const opened = await call(reader, office);
  assert.equal(opened.id, old.id);
  assert.equal(opened.agents[0].look, 5);
  assert.equal(opened.agents[0].name, "🌙".repeat(9));
  assert.equal(opened.agents[1].name, "Paz");
  await call(owner, office, legacy, 403);
  const grown = await call(owner, office, { agentTeams: ["Web"] });
  assert.equal(grown.agents[0].name, opened.agents[0].name);
  const { rows } = await pool.query(
    "SELECT options FROM office.project_offices" + where,
  );
  assert.deepEqual(rows[0].options.agents, legacy.agents);
  const fixed = await call(owner, office, {
    agents: [{ desk: 1, name: "Mar" }],
  });
  assert.equal(fixed.agents[0].name, "Mar");
  assert.equal(fixed.agents[0].look, 5);
  assert.equal(fixed.agents[1].name, "Paz");
  assert.deepEqual(fixed.agentTeams, ["Web"]);
  await pool.query("UPDATE office.project_offices SET options=$1" + where, [
    { ...legacy, agentTeams: ["Web"] },
  ]);
  const reset = await call(owner, office, { reset: true });
  assert.deepEqual(reset.agentTeams, ["Web"]);
  assert.deepEqual(reset.agents.slice(0, 5), old.agents);
});
