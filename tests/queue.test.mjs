import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { startCluster } from "./postgres-cluster.mjs";
import { createPostgresOffice } from "../src/postgres.ts";
import { createTaskRun } from "../src/tasks.ts";
import { createQueue, migrateQueue } from "../src/queue.ts";
import policy from "../examples/project.json" with { type: "json" };
import proposal from "../examples/plan.json" with { type: "json" };

let cluster;
before(() => {
  cluster = startCluster();
});
after(() => cluster?.stop());

const owner = "s2";
const manager = "s1";
const admin = "s3";
const project = "portal";
const limits = { workspaceTokens: 100, projectTokens: 100, userTokens: 100 };
const denied = { message: "DENIED" };

function server(pool, workspaceId = "estudio") {
  const sessions = new Map([
    [manager, { workspaceId, userId: "ines", role: "manager" }],
    [owner, { workspaceId, userId: "leo", role: "member" }],
    [admin, { workspaceId, userId: "eli", role: "admin" }],
    ["s4", { workspaceId, userId: "luz", role: "manager" }],
  ]);
  const active = new Set(["ines", "leo", "eli", "luz"]);
  const config = {
    workspaceId,
    resolveSession: (id) => sessions.get(id),
    isActiveUser: (workspace, id) =>
      workspace === workspaceId && active.has(id),
    tokensFor: () => 60,
  };
  const repo = createPostgresOffice(pool, config);
  const queue = createQueue(pool, config);

  async function prepare(projectId = project, amounts = limits) {
    await repo.createProject(manager, projectId);
    await repo.addMember(manager, projectId, "leo");
    await queue.provision(admin, { projectId, userId: "leo", ...amounts });
  }

  async function job(attemptId, projectId = project, sessionId = owner) {
    const actor = await repo.requireProject(sessionId, projectId);
    const scope = { projectId, workspaceId };
    const run = createTaskRun({
      policy: { ...policy, ...scope },
      proposal: { ...proposal, ...scope },
      sessionId,
      resolveSession: (session) => (session === sessionId ? actor : undefined),
    });
    function transition(action, expectedVersion) {
      return run.dispatch(sessionId, {
        schemaVersion: 1,
        commandId: action,
        taskId: "plan",
        action,
        expectedVersion,
      });
    }
    transition("plan", 1);
    const [{ correlationId, taskId, version }] = transition("queue", 2);
    await repo.appendEvents(sessionId, projectId, run.history(sessionId));
    return {
      input: { correlationId, taskId, version, attemptId },
      cancel: () =>
        repo.appendEvents(sessionId, projectId, transition("cancel", version)),
    };
  }
  return { repo, queue, job, prepare, config, sessions, active };
}

async function setup(t, amounts = limits) {
  const pool = cluster.database(t);
  await migrateQueue(pool);
  const context = server(pool);
  await context.prepare(project, amounts);
  return { pool, ...context };
}

function receipt({ attemptId, leaseId }) {
  return { attemptId, leaseId, used: 45, evidenceId: "informe" };
}

async function balances(pool) {
  const { rows } = await pool.query(
    "SELECT available FROM office.queue_quotas ORDER BY project_id, user_id",
  );
  return rows.map(({ available }) => available);
}

test("dos reservas simultáneas de 60 con saldo 100 conceden una y dos cobros de 45 dejan 55", async (t) => {
  const { pool, queue, job } = await setup(t);
  const first = await job("a");
  const second = await job("b");
  const other = server(pool).queue;
  const results = await Promise.allSettled([
    queue.enqueue(owner, project, first.input),
    other.enqueue(owner, project, second.input),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    results.find((r) => r.status === "rejected").reason.message,
    "QUOTA_EXCEEDED",
  );
  assert.deepEqual(await balances(pool), [40, 40, 40]);
  const claims = await Promise.all([
    queue.claim(owner, project),
    other.claim(owner, project),
  ]);
  assert.equal(claims.filter(Boolean).length, 1);
  const confirmation = receipt(claims.find(Boolean));
  await Promise.all([
    queue.settle(owner, project, confirmation),
    other.settle(owner, project, confirmation),
  ]);
  assert.equal(await queue.balance(owner, project), 55);
  assert.deepEqual(await balances(pool), [55, 55, 55]);
  assert.equal((await queue.list(owner, project)).length, 1);
  await assert.rejects(
    queue.settle(owner, project, { ...confirmation, used: 46 }),
    /CONFLICT/,
  );
  await assert.rejects(
    queue.settle(owner, project, { ...confirmation, evidenceId: "otro" }),
    /CONFLICT/,
  );
  assert.deepEqual(await balances(pool), [55, 55, 55]);
});

test("cada límite se aplica por separado y un fallo revierte la operación completa", async (t) => {
  for (const key of Object.keys(limits)) {
    const { queue, job, pool } = await setup(t, { ...limits, [key]: 59 });
    const { input } = await job("a");
    const initial = await balances(pool);
    await assert.rejects(
      queue.enqueue(owner, project, input),
      /QUOTA_EXCEEDED/,
    );
    assert.deepEqual(await balances(pool), initial);
    assert.deepEqual(await queue.list(owner, project), []);
  }
});

test("la clave de intento y la versión de tarea impiden duplicados incluso en paralelo", async (t) => {
  const { queue, job, pool } = await setup(t);
  const { input } = await job("unico");
  const enqueue = (change = {}) =>
    queue.enqueue(owner, project, { ...input, ...change });
  const [a, b] = await Promise.all([enqueue(), enqueue()]);
  assert.deepEqual(a, b);
  assert.equal(a.state, "pending");
  assert.deepEqual(await balances(pool), [40, 40, 40]);
  await assert.rejects(enqueue({ attemptId: "otro" }), /CONFLICT/);
  await assert.rejects(enqueue((await job("unico")).input), /CONFLICT/);
  const confirmation = receipt(await queue.claim(owner, project));
  await queue.settle(owner, project, confirmation);
  assert.equal((await enqueue()).state, "settled");
  await assert.rejects(enqueue({ attemptId: "otro" }), /CONFLICT/);
  assert.equal(await queue.claim(owner, project), null);
  assert.deepEqual(await balances(pool), [55, 55, 55]);
});

test("una restauración conserva lo pendiente y no vuelve a entregar intentos sin confirmar", async (t) => {
  const { pool, queue, job } = await setup(t, {
    workspaceTokens: 200,
    projectTokens: 200,
    userTokens: 200,
  });
  const a = await job("a");
  const b = await job("b");
  await queue.enqueue(owner, project, a.input);
  const claim = await queue.claim(owner, project);
  await queue.enqueue(owner, project, b.input);
  const copy = cluster.database(t, pool);
  await Promise.all([migrateQueue(copy), migrateQueue(copy)]);
  const restarted = server(copy).queue;
  assert.equal((await restarted.claim(owner, project)).attemptId, "b");
  assert.equal(await restarted.claim(owner, project), null);
  await restarted.settle(owner, project, receipt(claim));
  await restarted.settle(owner, project, receipt(claim));
  assert.deepEqual(await balances(copy), [95, 95, 95]);
});

test("caducar no libera saldo y exige conciliación con evidencia del gestor", async (t) => {
  const { queue, job, pool } = await setup(t);
  const { input } = await job("a");
  await queue.enqueue(owner, project, input);
  const claim = await queue.claim(owner, project);
  const resolution = { attemptId: "a", used: 45, evidenceId: "confirmacion" };
  await assert.rejects(queue.reconcile(manager, project, resolution), /STATE/);
  await pool.query(
    "UPDATE office.queue_attempts SET expires_at = clock_timestamp() - interval '1 second'",
  );
  const resumed = server(pool).queue;
  assert.equal((await resumed.list(manager, project))[0].state, "uncertain");
  assert.equal(await resumed.claim(owner, project), null);
  await assert.rejects(resumed.settle(owner, project, receipt(claim)), /STATE/);
  await assert.rejects(resumed.cancel(manager, project, "a"), /STATE/);
  await assert.rejects(resumed.reconcile(owner, project, resolution), denied);
  await assert.rejects(
    resumed.reconcile(manager, project, { ...resolution, evidenceId: "" }),
    /INVALID/,
  );
  await assert.rejects(
    resumed.enqueue(owner, project, { ...input, attemptId: "b" }),
    /CONFLICT/,
  );
  assert.deepEqual(await balances(pool), [40, 40, 40]);
  await Promise.all([
    resumed.reconcile(manager, project, resolution),
    queue.reconcile(manager, project, resolution),
  ]);
  assert.deepEqual(await balances(pool), [55, 55, 55]);
  assert.equal(await resumed.claim(owner, project), null);
});

test("un resultado perdido se concilia sin efecto una sola vez, nunca se vuelve a ejecutar", async (t) => {
  const { queue, job, pool } = await setup(t);
  const { input } = await job("a");
  await queue.enqueue(owner, project, input);
  const { attemptId, leaseId } = await queue.claim(owner, project);
  await queue.lost(owner, project, { attemptId, leaseId });
  assert.equal((await queue.list(owner, project))[0].state, "uncertain");
  assert.equal(await queue.claim(owner, project), null);
  assert.deepEqual(await balances(pool), [40, 40, 40]);
  await queue.reconcile(manager, project, {
    attemptId,
    used: 0,
    evidenceId: "sin-efecto",
  });
  assert.deepEqual(await balances(pool), [100, 100, 100]);
  assert.equal(await queue.claim(owner, project), null);
});

test("revocar al ejecutor impide entregas y solo el gestor concilia los intentos previos", async (t) => {
  const { queue, job, pool, repo } = await setup(t, {
    workspaceTokens: 200,
    projectTokens: 200,
    userTokens: 200,
  });
  await queue.enqueue(owner, project, (await job("a")).input);
  const claim = await queue.claim(owner, project);
  await queue.enqueue(owner, project, (await job("b")).input);
  await repo.removeMember(manager, project, "leo");
  await assert.rejects(queue.claim(owner, project), denied);
  await assert.rejects(queue.list(owner, project), denied);
  await assert.rejects(queue.settle(owner, project, receipt(claim)), denied);
  await repo.addMember(manager, project, "leo");
  assert.equal(await queue.claim(owner, project), null);
  await assert.rejects(queue.settle(owner, project, receipt(claim)), /STATE/);
  await queue.reconcile(manager, project, {
    attemptId: "a",
    used: 45,
    evidenceId: "revisado",
  });
  await Promise.all([
    queue.cancel(manager, project, "b"),
    queue.cancel(manager, project, "b"),
  ]);
  assert.deepEqual(await balances(pool), [155, 155, 155]);
});

test("solo la versión vigente en cola de su autor admite reserva y adjudicación", async (t) => {
  const { queue, job, pool } = await setup(t);
  const { input, cancel } = await job("a");
  await assert.rejects(queue.enqueue(manager, project, input), denied);
  for (const change of [
    { version: 2 },
    { taskId: "ux", version: 1 },
    { taskId: "otro" },
  ]) {
    await assert.rejects(
      queue.enqueue(owner, project, { ...input, ...change }),
      /TASK/,
    );
  }
  await queue.enqueue(owner, project, input);
  await cancel();
  assert.equal(await queue.claim(owner, project), null);
  await queue.cancel(manager, project, input.attemptId);
  assert.deepEqual(await balances(pool), [100, 100, 100]);
});

test("el servidor fija cuotas y gasto, valida cada dato y no permite recargar o suplantar", async (t) => {
  const { queue, job, config, pool, sessions, active } = await setup(t);
  const quotas = { projectId: project, userId: "leo", ...limits };
  await assert.rejects(queue.provision(manager, quotas), denied);
  await assert.rejects(
    queue.provision(admin, { ...quotas, userId: "luz" }),
    denied,
  );
  await assert.rejects(
    queue.provision(admin, { ...quotas, userTokens: 1.5 }),
    /INVALID/,
  );
  const { input } = await job("a");
  await assert.rejects(
    queue.enqueue(owner, project, { ...input, userId: "ines" }),
    /INVALID/,
  );
  await assert.rejects(
    queue.enqueue(owner, project, { ...input, tokens: 1 }),
    /INVALID/,
  );
  for (const tokens of [null, 0, -1, 1.5, 2 ** 31]) {
    const invalid = createQueue(pool, { ...config, tokensFor: () => tokens });
    await assert.rejects(invalid.enqueue(owner, project, input), /POLICY/);
  }
  await queue.enqueue(owner, project, input);
  await queue.provision(admin, quotas);
  await assert.rejects(
    queue.provision(admin, { ...quotas, workspaceTokens: 500 }),
    /CONFLICT/,
  );
  assert.deepEqual(await balances(pool), [40, 40, 40]);
  const changed = createQueue(pool, { ...config, tokensFor: () => 30 });
  await assert.rejects(changed.claim(owner, project), /POLICY/);
  active.delete("leo");
  await assert.rejects(queue.claim(owner, project), denied);
  active.add("leo");
  sessions.get(owner).workspaceId = "otro";
  await assert.rejects(queue.claim(owner, project), denied);
  sessions.get(owner).workspaceId = "estudio";
  const confirmation = receipt(await queue.claim(owner, project));
  for (const used of [-1, 61, 1.5]) {
    await assert.rejects(
      queue.settle(owner, project, { ...confirmation, used }),
      /INVALID/,
    );
  }
  await assert.rejects(
    queue.settle(owner, project, {
      ...confirmation,
      leaseId: crypto.randomUUID(),
    }),
    denied,
  );
  sessions.delete(owner);
  await assert.rejects(queue.settle(owner, project, confirmation), denied);
  assert.deepEqual(await balances(pool), [40, 40, 40]);
});

test("ninguna sesión ajena lee ni confirma el trabajo y las claves se aíslan por proyecto e instalación", async (t) => {
  const { queue, job, pool, repo, prepare } = await setup(t, {
    ...limits,
    userTokens: 150,
    workspaceTokens: 200,
  });
  const other = server(pool, "otra");
  await other.prepare();
  await prepare("web", { ...limits, userTokens: 150, workspaceTokens: 200 });
  await repo.addMember(manager, project, "luz");
  await queue.enqueue(owner, project, (await job("a")).input);
  const confirmation = receipt(await queue.claim(owner, project));
  assert.deepEqual(await queue.list("s4", project), []);
  assert.equal(await queue.claim("s4", project), null);
  await assert.rejects(queue.settle("s4", project, confirmation), denied);
  await assert.rejects(queue.cancel("s4", project, "a"), denied);
  assert.equal("leaseId" in (await queue.list(manager, project))[0], false);
  assert.deepEqual(await queue.list(owner, "web"), []);
  await assert.rejects(queue.settle(owner, "web", confirmation), denied);
  await assert.rejects(
    other.queue.settle(owner, project, confirmation),
    denied,
  );
  await queue.enqueue(owner, "web", (await job("a", "web")).input);
  await other.queue.enqueue(owner, project, (await other.job("a")).input);
  assert.equal(await queue.balance(owner, project), 30);
  assert.equal(await other.queue.balance(owner, project), 40);
});

test("notificar una pérdida tras la caducidad deja bloqueada la adjudicación incluso si cambia el reloj", async (t) => {
  const { queue, job, pool } = await setup(t);
  await queue.enqueue(owner, project, (await job("a")).input);
  const claim = await queue.claim(owner, project);
  const { attemptId, leaseId } = claim;
  await pool.query(
    "UPDATE office.queue_attempts SET expires_at = clock_timestamp() - interval '1 second'",
  );
  await queue.lost(owner, project, { attemptId, leaseId });
  await queue.lost(owner, project, { attemptId, leaseId });
  // Simula un servidor restaurado cuyo reloj indica que aún queda plazo.
  await pool.query(
    "UPDATE office.queue_attempts SET expires_at = clock_timestamp() + interval '1 minute'",
  );
  const restarted = server(pool).queue;
  await assert.rejects(
    restarted.settle(owner, project, receipt(claim)),
    /STATE/,
  );
  assert.equal((await restarted.list(owner, project))[0].state, "uncertain");
  assert.deepEqual(await balances(pool), [40, 40, 40]);
  await restarted.reconcile(manager, project, {
    attemptId,
    used: 45,
    evidenceId: "revisado",
  });
  await assert.rejects(
    restarted.lost(owner, project, { attemptId, leaseId }),
    /STATE/,
  );
});

// El bloqueo en la afiliación permite invalidar la sesión en mitad de la operación.
async function revokeWhileWaiting(pool, userId, start, revoke) {
  const blocker = await pool.connect();
  let pending;
  try {
    await blocker.query("BEGIN");
    await blocker.query(
      "SELECT 1 FROM office.members WHERE user_id=$1 FOR UPDATE",
      [userId],
    );
    pending = Promise.allSettled([start()]);
    const deadline = Date.now() + 5000;
    for (;;) {
      const { rows } = await blocker.query(`
        SELECT 1 FROM pg_locks WHERE NOT granted
          AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`);
      if (rows.length) break;
      assert.ok(
        Date.now() < deadline,
        "la operación debe esperar el bloqueo de la fila",
      );
    }
    revoke();
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
  }
  const [result] = await pending;
  assert.equal(result.status, "rejected");
  assert.equal(result.reason.message, "DENIED");
}

test("revocar o sustituir una sesión mientras espera una adjudicación impide entregar el intento", async (t) => {
  const { pool, queue, job, sessions } = await setup(t);
  await queue.enqueue(owner, project, (await job("a")).input);
  const original = { ...sessions.get(owner) };
  for (const revoke of [
    () => sessions.delete(owner),
    () => (sessions.get(owner).userId = "ines"),
    () => (sessions.get(owner).workspaceId = "otro"),
  ]) {
    await revokeWhileWaiting(
      pool,
      "leo",
      () => queue.claim(owner, project),
      revoke,
    );
    sessions.set(owner, { ...original });
    assert.equal((await queue.list(owner, project))[0].state, "pending");
  }
  assert.equal((await queue.claim(owner, project)).state, "running");
});

test("perder el rol de administrador durante la provisión revierte las cuotas", async (t) => {
  const { pool, queue, sessions } = await setup(t);
  await revokeWhileWaiting(
    pool,
    "ines",
    () =>
      queue.provision(admin, { projectId: project, userId: "ines", ...limits }),
    () => (sessions.get(admin).role = "member"),
  );
  assert.equal(await queue.balance(manager, project), 0);
});

test("el cambio de rol al evaluar la política revierte la reserva antes de confirmar", async (t) => {
  const { pool, config, job, sessions, queue } = await setup(t);
  const changed = createQueue(pool, {
    ...config,
    tokensFor() {
      sessions.get(owner).role = "manager";
      return 60;
    },
  });
  await assert.rejects(
    changed.enqueue(owner, project, (await job("a")).input),
    denied,
  );
  assert.deepEqual(await queue.list(owner, project), []);
  assert.deepEqual(await balances(pool), [100, 100, 100]);
});

for (const observed of ["list", "settle", "enqueue", "claim"]) {
  test(
    "la caducidad observada por " +
      observed +
      " se conserva tras restaurar con un reloj atrasado",
    async (t) => {
      const { queue, job, pool } = await setup(t);
      const { input } = await job("a");
      await queue.enqueue(owner, project, input);
      const claim = await queue.claim(owner, project);
      await pool.query(
        "UPDATE office.queue_attempts SET expires_at = clock_timestamp() - interval '1 second'",
      );
      if (observed === "claim")
        assert.equal(await queue.claim(owner, project), null);
      if (observed === "list")
        assert.equal(
          (await queue.list(manager, project))[0].state,
          "uncertain",
        );
      if (observed === "settle")
        await assert.rejects(
          queue.settle(owner, project, receipt(claim)),
          /STATE/,
        );
      if (observed === "enqueue")
        assert.equal(
          (await queue.enqueue(owner, project, input)).state,
          "uncertain",
        );

      const copy = cluster.database(t, pool);
      await copy.query(
        "UPDATE office.queue_attempts SET expires_at = clock_timestamp() + interval '1 minute'",
      );
      const resumed = server(copy).queue;
      await assert.rejects(
        resumed.settle(owner, project, receipt(claim)),
        /STATE/,
      );
      assert.equal((await resumed.list(owner, project))[0].state, "uncertain");
      assert.deepEqual(await balances(copy), [40, 40, 40]);
      await resumed.reconcile(manager, project, {
        attemptId: "a",
        used: 45,
        evidenceId: "revisado",
      });
      assert.deepEqual(await balances(copy), [55, 55, 55]);
    },
  );
}

test("un cambio de política al adjudicar no revierte otra caducidad observada", async (t) => {
  const { queue, job, pool, config } = await setup(t, {
    workspaceTokens: 200,
    projectTokens: 200,
    userTokens: 200,
  });
  await queue.enqueue(owner, project, (await job("a")).input);
  const first = await queue.claim(owner, project);
  await pool.query(
    "UPDATE office.queue_attempts SET expires_at = clock_timestamp() - interval '1 second'",
  );
  await queue.enqueue(owner, project, (await job("b")).input);
  const changed = createQueue(pool, { ...config, tokensFor: () => 30 });
  await assert.rejects(changed.claim(owner, project, "b"), /POLICY/);

  const copy = cluster.database(t, pool);
  await copy.query(
    "UPDATE office.queue_attempts SET expires_at = clock_timestamp() + interval '1 minute' WHERE attempt_id='a'",
  );
  const resumed = server(copy).queue;
  await assert.rejects(resumed.settle(owner, project, receipt(first)), /STATE/);
  const rows = await resumed.list(owner, project);
  assert.deepEqual(
    rows.map(({ attemptId, state }) => [attemptId, state]),
    [
      ["a", "uncertain"],
      ["b", "pending"],
    ],
  );
  assert.deepEqual(await balances(copy), [80, 80, 80]);
  assert.equal((await resumed.claim(owner, project, "b")).attemptId, "b");
  assert.deepEqual(await balances(copy), [80, 80, 80]);
});

test("una caducidad bloqueada no impide otra adjudicación", async (t) => {
  const { queue, job, pool } = await setup(t, {
    workspaceTokens: 200,
    projectTokens: 200,
    userTokens: 200,
  });
  await queue.enqueue(owner, project, (await job("a")).input);
  await queue.claim(owner, project);
  await pool.query(
    "UPDATE office.queue_attempts SET expires_at = clock_timestamp() - interval '1 second'",
  );
  await queue.enqueue(owner, project, (await job("b")).input);
  const blocker = await pool.connect();
  try {
    await blocker.query("BEGIN");
    await blocker.query(
      "SELECT 1 FROM office.queue_attempts WHERE attempt_id='a' FOR UPDATE",
    );
    await pool.query("SET lock_timeout='2s'");
    assert.equal((await queue.claim(owner, project)).attemptId, "b");
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
  }
  assert.equal(
    (await queue.list(owner, project)).find((row) => row.attemptId === "a")
      .state,
    "uncertain",
  );
});
