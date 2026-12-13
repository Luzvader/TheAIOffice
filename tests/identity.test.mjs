import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import http from "node:http";
import https from "node:https";
import { createInterface } from "node:readline";
import { startCluster } from "./postgres-cluster.mjs";
import { createPostgresOffice, migrate } from "../src/postgres.ts";
import { createTaskRun } from "../src/tasks.ts";
import { mergeScene } from "../src/view/office.mjs";
import proposal from "../examples/plan.json" with { type: "json" };
import policy from "../examples/project.json" with { type: "json" };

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

const workspaceId = "estudio";
const threads = "/projects/portal/threads";
const alice = { workspaceId, userId: "alice", mfa: false };
const bob = { workspaceId, userId: "bob", mfa: false };
const admin = { workspaceId, userId: "chief", mfa: true };

function taskRun() {
  const scope = { workspaceId, projectId: "portal" };
  return createTaskRun({
    policy: { ...policy, ...scope, members: ["alice", "bob"] },
    proposal: { ...proposal, ...scope },
    sessionId: "alice",
    resolveSession: () => ({ ...scope, userId: "alice" }),
  });
}

async function setup(t) {
  const identity = await import("../src/identity.ts");
  const pool = cluster.database(t);
  await migrate(pool);
  const roles = new Map([
    ["alice", "manager"],
    ["bob", "member"],
    ["chief", "admin"],
  ]);
  const repo = createPostgresOffice(pool, {
    workspaceId,
    resolveSession: (userId) => ({
      workspaceId,
      userId,
      role: roles.get(userId),
    }),
    isActiveUser: (w, id) => w === workspaceId && roles.has(id),
  });
  for (const project of ["portal", "web"]) {
    await repo.createProject("alice", project);
    await repo.addMember("alice", project, "bob");
  }

  const codes = new Map();
  function issue(claims) {
    const code = randomUUID();
    codes.set(code, claims);
    return code;
  }
  async function serve(db = pool, options = {}, insecure = false) {
    await identity.migrateIdentity(db);
    const transport = insecure ? http : https;
    const server = transport.createServer({ key: pem, cert: pem });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const close = () => {
      server.closeAllConnections();
      server.close();
    };
    t.after(close);
    const host = "127.0.0.1:" + server.address().port;
    const origin = "https://" + host;
    server.on(
      "request",
      identity.createIdentityHandler(db, {
        workspaceId,
        origin,
        async exchange(code) {
          const claims = codes.get(code);
          codes.delete(code);
          return claims;
        },
        async resolveRole(w, id) {
          return w === workspaceId ? roles.get(id) : null;
        },
        ...options,
      }),
    );
    async function open(path, session = {}, data, headers = {}) {
      const request = transport.request({
        host: "127.0.0.1",
        port: server.address().port,
        ca: pem,
        path,
        method: data === undefined ? "GET" : "POST",
        headers: {
          ...(session.cookie && { cookie: session.cookie }),
          ...(data !== undefined && {
            origin,
            "content-type": "application/json",
            "x-office-csrf": session.csrf ?? "login",
          }),
          ...headers,
        },
        agent: false,
        signal: AbortSignal.timeout(6000),
      });
      const response = once(request, "response");
      request.end(data === undefined ? undefined : JSON.stringify(data));
      return (await response)[0];
    }
    async function call(status, ...args) {
      const response = await open(...args);
      assert.equal(response.statusCode, status);
      let text = "";
      for await (const chunk of response) text += chunk;
      assert.equal(response.headers["cache-control"], "no-store");
      if (status === 403) {
        assert.equal(response.headers["set-cookie"], undefined);
        assert.equal(text, "");
      }
      return { headers: response.headers, body: text && JSON.parse(text) };
    }
    async function login(claims) {
      const code = issue(claims);
      const { headers, body } = await call(200, "/login", {}, { code });
      const [cookie] = headers["set-cookie"];
      assert.match(cookie, /^__Host-office=[a-zA-Z0-9_-]{43};/);
      for (const part of ["Secure", "HttpOnly", "SameSite=Strict", "Path=/"])
        assert.ok(cookie.split("; ").includes(part));
      assert.doesNotMatch(cookie, /Domain=/i);
      assert.match(cookie, /Max-Age=\d+/);
      assert.deepEqual(Object.keys(body), ["csrf"]);
      return { cookie: cookie.split(";")[0], csrf: body.csrf, code };
    }
    async function events(path, session) {
      const response = await open(path, session);
      assert.equal(response.statusCode, 200);
      assert.match(response.headers["content-type"], /^text\/event-stream/);
      const stream = createInterface({ input: response })[
        Symbol.asyncIterator
      ]();
      return async () => {
        const { done, value } = await stream.next();
        if (done) return null;
        assert.match(value, /^data: /);
        assert.equal((await stream.next()).value, "");
        return JSON.parse(value.slice(6));
      };
    }
    return { login, call, events, close };
  }
  return { pool, roles, serve, issue, repo, ...identity };
}

test("el inicio requiere TLS, origen propio, cabecera y código consumido por el proveedor", async (t) => {
  const { serve, issue, pool, createIdentityHandler } = await setup(t);
  assert.throws(() =>
    createIdentityHandler(pool, { workspaceId, origin: "http://localhost" }),
  );
  const clear = await serve(pool, {}, true);
  const payload = { code: issue(alice) };
  await clear.call(403, "/login", {}, payload, {
    "x-forwarded-proto": "https",
  });
  const { call, login } = await serve();
  for (const headers of [
    { origin: "https://other.invalid" },
    { origin: "" },
    { host: "127.0.0.1:0" },
    { "x-office-csrf": "" },
    { "content-type": "text/plain" },
  ])
    await call(403, "/login", {}, payload, headers);
  for (const body of [
    alice,
    { ...payload, ...admin },
    { ...payload, role: "admin" },
    { code: issue({ ...alice, workspaceId: "other" }) },
    { code: issue({ ...bob, userId: "nobody" }) },
  ])
    await call(403, "/login", {}, body);
  const session = await login(alice);
  await call(403, "/login", {}, { code: session.code });
  await call(403, "/session");
  await call(403, "/session", {
    cookie: session.cookie + "; " + session.cookie,
  });
  const data = (await pool.query("SELECT * FROM office.web_sessions")).rows;
  assert.equal(data.length, 1);
  const stored = JSON.stringify(data);
  for (const token of [
    session.cookie.split("=")[1],
    session.csrf,
    session.code,
  ])
    assert.ok(!stored.includes(token));
});

test("el administrador necesita MFA real incluso tras un cambio de rol", async (t) => {
  const { serve, issue, roles } = await setup(t);
  const { call, login } = await serve();
  for (const mfa of [false, undefined, "true", 1]) {
    const code = issue({ ...admin, mfa });
    await call(403, "/login", {}, { code, mfa: true });
    await call(403, "/login", {}, { code });
  }
  const chief = await login(admin);
  await call(200, "/session", chief);
  await call(403, threads, chief);
  const member = await login(bob);
  roles.set("bob", "admin");
  await call(403, threads, member);
  roles.delete("chief");
  await call(403, "/session", chief);
});

test("dos clientes recuperan solo sus mensajes tras reiniciar y restaurar", async (t) => {
  const { pool, serve } = await setup(t);
  const server = await serve();
  const a = await server.login(alice),
    b = await server.login(bob);
  const id = (await server.call(201, threads, a, { text: "uno" })).body
    .threadId;
  const other = (await server.call(201, threads, b, { text: "tres" })).body
    .threadId;
  const path = threads + "/" + id;
  await server.call(204, path + "/messages", a, { text: "dos" });
  server.close();
  for (const db of [pool, cluster.database(t, pool)]) {
    const { call, login } = await serve(db);
    assert.deepEqual((await call(200, "/session", a)).body, { csrf: a.csrf });
    assert.deepEqual((await call(200, threads, a)).body, { threads: [id] });
    assert.deepEqual((await call(200, path, a)).body, {
      messages: ["uno", "dos"],
    });
    assert.deepEqual((await call(200, threads, b)).body, { threads: [other] });
    assert.deepEqual((await call(200, threads + "/" + other, b)).body, {
      messages: ["tres"],
    });
    for (const stranger of [b, await login(alice), {}]) {
      await call(403, path, stranger);
      await call(403, path + "/messages", stranger, { text: "ajeno" });
    }
    await call(403, path.replace("portal", "web"), a);
    await call(403, path.replace("portal", "web") + "/messages", a, {
      text: "ajeno",
    });
  }
  const otherServer = await serve(pool, { workspaceId: "other" });
  await otherServer.call(403, "/session", a);
  await otherServer.call(403, path, a);
});

test("las mutaciones comprueban CSRF, origen, tamaño y esquema antes de escribir", async (t) => {
  const { serve } = await setup(t);
  const { login, call } = await serve();
  const a = await login(alice),
    b = await login(bob);
  for (const headers of [
    { "x-office-csrf": b.csrf },
    { "x-office-csrf": "" },
    { origin: "https://other.invalid" },
  ]) {
    await call(403, threads, a, { text: "x" }, headers);
    await call(403, "/logout", a, {}, headers);
  }
  for (const payload of [
    { text: "x", userId: "bob" },
    { text: "x", workspaceId: "other" },
    { text: "   " },
    { text: "x".repeat(20000) },
  ])
    await call(403, threads, a, payload);
  assert.deepEqual((await call(200, threads, a)).body, { threads: [] });
  await call(403, threads + "?userId=bob", a);
  await call(403, "/projects/other/threads", a, { text: "x" });
});

test("la proyección en vivo solo publica puestos y se corta al perder el proyecto", async (t) => {
  const { serve, repo } = await setup(t);
  const { call, login, events } = await serve();
  const b = await login(bob);
  const run = taskRun();
  const initial = run.history("alice");
  const path = "/projects/portal/runs/" + initial[0].correlationId + "/events";
  const next = await events(path, b);
  assert.deepEqual(await next(), []);
  await repo.appendEvents("alice", "portal", initial);
  assert.deepEqual(mergeScene(await next()), run.scene("alice"));
  await repo.appendEvents(
    "alice",
    "portal",
    run.dispatch("alice", {
      schemaVersion: 1,
      commandId: "uno",
      action: "plan",
      taskId: "plan",
      expectedVersion: 1,
    }),
  );
  assert.deepEqual(mergeScene(await next()), run.scene("alice"));
  const thread = (await call(201, threads, b, { text: "solo mio" })).body
    .threadId;
  await repo.removeMember("alice", "portal", "bob");
  assert.equal(await next(), null);
  await call(403, path, b);
  await call(403, threads + "/" + thread, b);
  await call(403, threads + "/" + thread + "/messages", b, { text: "x" });
  await call(200, "/projects/web/threads", b);
});

test("cerrar y revocar desde otra instancia invalida cookies y termina eventos abiertos", async (t) => {
  const { serve, pool, revokeSessions } = await setup(t);
  const { call, login, events } = await serve();
  const other = await serve();
  const path = "/projects/portal/runs/" + randomUUID() + "/events";
  const a = await login(alice),
    second = await login(alice),
    b = await login(bob);
  const next = await events(path, a);
  await next();
  const result = await other.call(204, "/logout", a, {});
  assert.match(result.headers["set-cookie"][0], /Max-Age=0/);
  assert.equal(await next(), null);
  await call(403, "/session", a);
  await call(403, path, a);
  const stream = await events(path, second);
  await stream();
  await revokeSessions(pool, "other", "alice");
  await call(200, threads, second);
  await revokeSessions(pool, workspaceId, "alice");
  assert.equal(await stream(), null);
  await call(403, "/session", second);
  await call(200, "/session", b);
});

test("el vencimiento corta la conexión aunque el cliente conserve la cookie", async (t) => {
  const { serve, pool } = await setup(t);
  const { login, call, events } = await serve(pool, { ttlSeconds: 1 });
  const session = await login(bob);
  const next = await events(
    "/projects/web/runs/" + randomUUID() + "/events",
    session,
  );
  assert.deepEqual(await next(), []);
  assert.equal(await next(), null);
  await call(403, "/session", session);
  await call(403, threads, session, { text: "x" });
});

test("renovar en el mismo navegador rota la cookie y anula el acceso anterior", async (t) => {
  const { serve, issue } = await setup(t);
  const { login, call } = await serve();
  const first = await login(alice);
  const fresh = await call(
    200,
    "/login",
    first,
    { code: issue(alice) },
    { "x-office-csrf": "login" },
  );
  assert.notEqual(fresh.body.csrf, first.csrf);
  await call(403, "/session", first);
  await call(403, "/logout", first, {});
  await call(403, threads + "/bad", first);
  await call(403, threads + "/" + randomUUID(), first, { text: "x" });
  await call(403, "/projects/web/runs/" + randomUUID(), first);
});

test("una baja y realta rápidas exigen una nueva suscripción", async (t) => {
  const { serve, repo, roles } = await setup(t);
  const { login, events, call } = await serve();
  const member = await login(bob);
  const run = taskRun();
  const initial = run.history("alice");
  const path = "/projects/portal/runs/" + initial[0].correlationId + "/events";
  const next = await events(path, member);
  assert.deepEqual(await next(), []);
  await repo.removeMember("alice", "portal", "bob");
  await repo.addMember("alice", "portal", "bob");
  await call(200, threads, member);
  await repo.appendEvents("alice", "portal", initial);
  assert.equal(await next(), null);
  const fresh = await events(path, member);
  assert.deepEqual(await fresh(), run.scene("alice"));
  roles.delete("bob");
  assert.equal(await fresh(), null);
});

test("un estado corrupto de la base no se publica como parte de la escena", async (t) => {
  const { serve, repo, pool } = await setup(t);
  const { login, call } = await serve();
  const member = await login(bob);
  const run = taskRun();
  const initial = run.history("alice");
  await repo.appendEvents("alice", "portal", initial);
  await pool.query("UPDATE office.events SET state='invalid'");
  await call(
    403,
    "/projects/portal/runs/" + initial[0].correlationId + "/events",
    member,
  );
});

test("caducar durante una espera SQL cancela lecturas, escrituras y eventos", async (t) => {
  const { serve, pool } = await setup(t);
  const { login, call } = await serve(pool, { ttlSeconds: 1 });
  const session = await login(bob);
  const { body } = await call(201, threads, session, { text: "inicial" });
  const path = threads + "/" + body.threadId;
  const lock = await pool.connect();
  let requests;
  try {
    await lock.query("BEGIN");
    await lock.query(
      "LOCK TABLE office.events, office.private_messages IN ACCESS EXCLUSIVE MODE",
    );
    requests = Promise.allSettled([
      call(403, "/projects/portal/runs/" + randomUUID() + "/events", session),
      call(403, path, session),
      call(403, path + "/messages", session, { text: "tarde" }),
    ]);
    for (let attempt = 0; ; attempt++) {
      const { rows } = await pool.query(`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname=current_database() AND wait_event_type='Lock'`);
      if (rows[0].waiting === 3) break;
      assert.ok(attempt < 70, "las tres operaciones deben estar bloqueadas");
      await wait(10);
    }
    await wait(1050);
  } finally {
    await lock.query("ROLLBACK");
    lock.release();
  }
  for (const result of await requests) {
    if (result.status === "rejected") throw result.reason;
  }
  assert.deepEqual(
    (await pool.query("SELECT body FROM office.private_messages")).rows,
    [{ body: "inicial" }],
  );
});

test("un proveedor bloqueado no retiene la sesión durante una revocación", async (t) => {
  const { serve, pool, revokeSessions } = await setup(t);
  const entered = Promise.withResolvers();
  const role = Promise.withResolvers();
  let pending = false;
  const { login, call } = await serve(pool, {
    async resolveRole() {
      if (!pending) return "member";
      entered.resolve();
      return role.promise;
    },
  });
  const session = await login(bob);
  pending = true;
  const request = call(403, threads, session);
  await entered.promise;
  const revoke = revokeSessions(pool, workspaceId, "bob");
  const immediate = await Promise.race([
    revoke.then(() => true),
    wait(600).then(() => false),
  ]);
  role.resolve("member");
  await revoke;
  await request;
  assert.equal(immediate, true);
});

test("el plazo del rol deniega el inicio aunque el proveedor no responda", async (t) => {
  const { serve, pool, issue } = await setup(t);
  let deadline;
  const { call } = await serve(pool, {
    async resolveRole(_workspace, _user, signal) {
      deadline = signal;
      return new Promise(() => {});
    },
  });
  await call(403, "/login", {}, { code: issue(alice) });
  assert.equal(deadline.aborted, true);
  assert.equal(
    (await pool.query("SELECT 1 FROM office.web_sessions")).rowCount,
    0,
  );
});
test("HTTPS filters floors, rejects forged commands and shares only the approved task", async (t) => {
  const { pool, serve, repo } = await setup(t);
  const { migrateFloors } = await import("../src/floors.ts");
  await migrateFloors(pool);
  const { login, call } = await serve();
  const a = await login(alice),
    b = await login(bob);
  const path = "/projects/portal/floors";
  const send = (status, who, data) => call(status, path, who, data);
  const everyone = await send(200, b);
  assert.equal(everyone.headers["x-office-csrf"], b.csrf);
  const updated = await login(alice);
  const page = await send(200, updated);
  assert.equal(page.headers["x-office-csrf"], updated.csrf);
  assert.notEqual(
    page.headers["x-office-csrf"],
    everyone.headers["x-office-csrf"],
  );
  assert.equal(
    (
      await send(
        403,
        { ...updated, csrf: b.csrf },
        { action: "open", name: "Stale" },
      )
    ).headers["x-office-csrf"],
    undefined,
  );
  assert.deepEqual(
    everyone.body.floors.map((f) => f.number),
    [0],
  );
  const cmd = { action: "open", name: "UX" };
  await send(403, { ...a, csrf: b.csrf }, cmd);
  await send(403, b, cmd);
  await send(403, a, { ...cmd, role: "manager" });
  await send(200, a, cmd);
  await send(200, a, {
    action: "delegate",
    floor: 1,
    title: "Small screens",
    id: randomUUID(),
  });
  assert.deepEqual((await send(200, b)).body, everyone.body);
  await send(200, a, {
    action: "grant",
    member: "bob",
    floor: 1,
    rights: ["work"],
  });
  const [item] = (await send(200, b)).body.floors[1].items;
  assert.equal(item.title, "Small screens");
  const start = { action: "start", floor: 1, id: item.id, version: 1 };
  await send(200, b, start);
  await send(409, b, start);
  assert.equal((await send(200, a)).body.floors[1].items[0].worker, "bob");
  await repo.removeMember("alice", "portal", "bob");
  await send(403, b);
});

for (const method of ["GET", "POST"]) {
  test(`HTTPS floors ${method} refuses a member revoked while waiting on the project`, async (t) => {
    const { pool, serve, roles } = await setup(t);
    const { migrateFloors } = await import("../src/floors.ts");
    await migrateFloors(pool);
    const { login, call } = await serve();
    const manager = await login(alice);
    const member = await login(bob);
    const path = "/projects/portal/floors";
    await call(200, path, manager, {
      action: "open",
      name: "Design",
      member: "bob",
    });
    const before = await call(200, path, member);
    assert.ok(before.body.floors[1].rights.includes("create"));
    const id = randomUUID();
    const command =
      method === "POST"
        ? { action: "create", floor: 1, title: "Blocked", id }
        : undefined;
    const blocker = await pool.connect();
    let pending;
    try {
      await blocker.query("BEGIN");
      await blocker.query(
        "SELECT 1 FROM office.projects WHERE workspace_id=$1 AND project_id=$2 FOR UPDATE",
        [workspaceId, "portal"],
      );
      pending = Promise.allSettled([call(403, path, member, command)]);
      // Wait until the first role lookup has completed and this request is blocked.
      const deadline = Date.now() + 4000;
      for (;;) {
        const lock =
          await blocker.query(`SELECT 1 FROM pg_locks WHERE NOT granted
       AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`);
        if (lock.rowCount) break;
        assert.ok(
          Date.now() < deadline,
          "expected the project lock to block the request",
        );
        await wait(10);
      }
      roles.delete("bob");
    } finally {
      await blocker.query("ROLLBACK");
      blocker.release();
    }
    const [result] = await pending;
    const stored = await pool.query(
      "SELECT 1 FROM office.floor_items WHERE id=$1",
      [id],
    );
    assert.equal(stored.rowCount, 0);
    if (result.status === "rejected") throw result.reason;
    assert.equal(result.value.headers["x-office-csrf"], undefined);
  });
}
