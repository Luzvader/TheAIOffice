import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startCluster } from "./postgres-cluster.mjs";

let cluster, dir, cert, key;
const cli = "examples/host.mjs";
const path = () => join(dir, randomUUID());
before(() => {
  cluster = startCluster();
  dir = mkdtempSync(join(tmpdir(), "office-host-"));
  cert = path();
  key = path();
  execFileSync(
    "openssl",
    [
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
      key,
      "-out",
      cert,
    ],
    { stdio: "ignore" },
  );
});
after(() => {
  cluster?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function settings(pool) {
  return {
    ...process.env,
    PGHOST: pool.options.host,
    PGUSER: pool.options.user,
    PGDATABASE: pool.options.database,
    PGPORT: String(pool.options.port),
    OFFICE_HOST: "127.0.0.1",
    OFFICE_PORT: "0",
    OFFICE_TLS_CERT: cert,
    OFFICE_TLS_KEY: key,
  };
}

function run(env, args, ok = true) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    env,
    encoding: "utf8",
    timeout: 15000,
  });
  assert.equal(result.status, ok ? 0 : 1, args[0]);
  assert.equal(result.stdout, "");
  if (ok) assert.equal(result.stderr, "");
  else assert.match(result.stderr, /^No se pudo [^\n]{1,140}\n$/);
}

function code(env, user) {
  const destination = path();
  run(env, ["code", user, destination]);
  assert.equal(statSync(destination).mode & 0o777, 0o600);
  const value = readFileSync(destination, "utf8");
  assert.ok(/^[A-Za-z0-9_-]{43}$/.test(value));
  return value;
}

async function serve(t, env) {
  const child = spawn(process.execPath, [cli, "serve"], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "",
    errors = "";
  const ended = once(child, "exit");
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (errors += chunk));
  t.after(() => {
    if (child.exitCode === null) child.kill("SIGKILL");
  });
  await Promise.race([
    once(child.stdout, "data", { signal: AbortSignal.timeout(10000) }),
    ended,
  ]);
  const origin = output.trim();
  assert.match(origin, /^https:\/\/127\.0\.0\.1:\d+$/);
  async function stop(signal = "SIGTERM") {
    child.kill(signal);
    assert.deepEqual(await ended, [0, null]);
    assert.equal(output, origin + "\n");
    assert.equal(errors, "");
  }

  async function call(
    route,
    session = {},
    data,
    status = 200,
    headers = {},
    method = data ? "POST" : "GET",
  ) {
    const req = https.request(origin, {
      path: route,
      method,
      agent: false,
      ca: readFileSync(cert),
      signal: AbortSignal.timeout(5000),
      headers: {
        origin,
        "content-type": "application/json",
        "x-office-csrf": session.csrf ?? "login",
        cookie: session.cookie ?? "",
        ...headers,
      },
    });
    const waiting = once(req, "response");
    req.end(JSON.stringify(data));
    const [res] = await waiting;
    const chunks = [];
    for await (const part of res) chunks.push(part);
    assert.equal(res.statusCode, status, route);
    assert.equal(res.headers["cache-control"], "no-store");
    const text = Buffer.concat(chunks).toString();
    if (status === 403 || status === 204 || method === "HEAD")
      return assert.equal(text, "");
    if (route === "/") {
      const csp = res.headers["content-security-policy"];
      assert.match(csp, /script-src 'self'/);
      assert.doesNotMatch(csp, /unsafe-|https:/);
    }
    if (!res.headers["content-type"]?.startsWith("application/json"))
      return text;
    const result = JSON.parse(text);
    if (route === "/login") {
      const cookie = res.headers["set-cookie"][0];
      assert.match(cookie, /Secure; HttpOnly; SameSite=Strict/);
      return { cookie: cookie.split(";")[0], csrf: result.csrf };
    }
    return result;
  }
  return {
    call,
    stop,
    login: (user) => call("/login", {}, { code: code(env, user) }),
  };
}

test("solo IPv4 de bucle local o una dirección privada exacta y socket Unix", async (t) => {
  const { hostAddress, databaseSettings } = await import(
    "../src/private-host.ts"
  );
  assert.equal(hostAddress(), "127.0.0.1");
  for (const host of ["10.1.2.3", "172.16.0.1", "172.31.255.12", "192.168.9.9"])
    assert.equal(hostAddress(host), host);
  for (const host of [
    "",
    "0.0.0.0",
    "::",
    "localhost",
    "172.32.0.1",
    "172.15.0.1",
    "10.999.0.1",
    "127.1",
    "192.0.2.1",
    "::ffff:127.0.0.1",
  ])
    assert.throws(() => hostAddress(host));
  const env = settings(cluster.database(t));
  assert.equal(databaseSettings(env).host, env.PGHOST);
  for (const patch of [
    { PGHOST: "db" },
    { PGHOST: "/tmp,db" },
    { PGDATABASE: "host=db" },
    { PGPORT: "5432,5555" },
    { PGHOSTADDR: "192.0.2.2" },
  ])
    assert.throws(() => databaseSettings({ ...env, ...patch }));
  run({ ...env, OFFICE_TLS_CERT: "" }, ["serve"], false);
});

test("arranque repetible, alta de un uso, roles vigentes y dos proyectos independientes", async (t) => {
  const pool = cluster.database(t);
  const env = settings(pool);
  run(env, ["init"]);
  run(env, ["init"]);
  run(env, ["code", "admin", path()], false);
  run(env, ["code", "ines", cert], false);
  const expired = code(env, "leo");
  await pool.query("UPDATE office.host_codes SET expires_at=now()");
  const { call, login, stop } = await serve(t, env);
  const welcome = await call("/");
  assert.match(welcome, /código/i);
  assert.match(welcome, /href="\/studio"/);
  assert.match(await call("/studio"), /id="sound-toggle"/);
  for (const asset of [
    "/office.mjs",
    "/project-model.mjs",
    "/project-ui.mjs",
    "/audio-panel.mjs",
    "/audio.css",
    "/node_modules/three/build/three.module.js",
  ]) {
    assert.ok((await call(asset)).length, asset);
  }
  for (const path of ["/index.html", "/floors.html", "/local/events"])
    await call(path, {}, undefined, 403);
  await call("/", {}, undefined, 200, {}, "HEAD");
  for (const route of ["/", "/health"]) {
    await call(route, {}, undefined, 403, { host: "127.0.0.1:0" });
    await call(route, {}, undefined, 403, {
      origin: "https://example.invalid",
    });
    await call(route, {}, {}, 403);
  }
  for (const route of [
    "/../README.md",
    "/examples/host.mjs",
    "/package.json",
    "/studio/../.git/config",
    "/projects/portal/office",
  ])
    await call(route, {}, undefined, 403);
  assert.deepEqual(await call("/health"), { ok: true });
  await call("/login", {}, { code: expired }, 403);
  const onceOnly = code(env, "ines");
  await call("/login", {}, { code: onceOnly }, 403, {
    "x-office-csrf": "wrong",
  });
  const manager = await call("/login", {}, { code: onceOnly });
  await call("/login", {}, { code: onceOnly }, 403);
  const member = await login("leo");
  assert.notEqual(manager.csrf, member.csrf);
  const route = "/projects/portal/office";
  assert.deepEqual(await call(route + "/access", manager), { canEdit: true });
  assert.deepEqual(await call(route + "/access", member), { canEdit: false });
  const portal = await call(route, manager, { name: "Estudio" });
  assert.deepEqual(await call(route, member), portal);
  assert.match(await call(route + ".svg", member), /<svg/);
  assert.notEqual((await call("/projects/web/office", member)).id, portal.id);
  await call(route, member, { name: "Cambio" }, 403);
  await pool.query(
    "UPDATE office.host_profiles SET role='member' WHERE user_id='ines'",
  );
  assert.deepEqual(await call(route + "/access", manager), { canEdit: false });
  await call(route, manager, { name: "Cambio" }, 403);
  await pool.query(
    "UPDATE office.members SET active=false WHERE user_id='leo' AND project_id='portal'",
  );
  await stop("SIGINT");
  run(env, ["init"]);
  const again = await serve(t, env);
  await again.call(route, member, undefined, 403);
  await again.call(route, manager, { name: "Cambio" }, 403);
  assert.deepEqual(await again.call(route, manager), portal);
  await again.call("/logout", manager, {}, 204);
  await again.call("/session", manager, undefined, 403);
  await again.stop();
});

test("copia autenticada y restauración atómica sin reactivar accesos ni repetir gastos", async (t) => {
  const source = cluster.database(t);
  const target = cluster.database(t);
  const backupKey = path();
  writeFileSync(backupKey, randomBytes(32), { mode: 0o600 });
  const env = { ...settings(source), OFFICE_BACKUP_KEY: backupKey };
  const restore = { ...env, PGDATABASE: target.options.database };
  run(env, ["init"]);
  const host = await serve(t, env);
  const ines = await host.login("ines");
  const leo = await host.login("leo");
  const project = "/projects/portal";
  const floors = project + "/floors";
  const saved = await host.call(project + "/office", ines, {
    name: "Prisma",
    theme: "grove",
    agents: [{ desk: 3, name: "Mar", look: 2, gender: "woman" }],
  });
  assert.equal(saved.agents[2].gender, "woman");
  const task = {
    action: "delegate",
    floor: 1,
    title: "Teclado",
    id: randomUUID(),
  };
  await host.call(floors, ines, {
    action: "open",
    name: "Diseño",
    member: "leo",
  });
  await host.call(floors, ines, task);
  const initial = await host.call(floors, leo);
  assert.equal(initial.floors[1].items[0].id, task.id);
  assert.equal((await host.call("/projects/web/floors", leo)).floors.length, 1);
  const text = randomUUID();
  const { threadId } = await host.call(
    project + "/threads",
    ines,
    { text },
    201,
  );
  await host.call(project + "/threads/" + threadId, leo, undefined, 403);
  const { previewId } = await host.call(project + "/previews", ines, {
    threadId,
    summary: "Mejora el alta en móvil",
    reviewerId: "leo",
  });
  const approved = { previewId, approved: true };
  const first = await host.call(project + "/tasks", ines, approved);
  const route = project + "/tasks/" + first.correlationId;
  await host.call(route + "/object", leo, { version: 1 });
  await host.call(route + "/correct", ines, { version: 2 });
  const accepted = await host.call(route + "/accept", leo, { version: 3 });
  await host.stop();
  const restart = await serve(t, env);
  assert.deepEqual(await restart.call(floors, leo), initial);
  assert.deepEqual(
    await restart.call(project + "/tasks", ines, approved),
    accepted,
  );
  await restart.stop();
  const pending = code(env, "leo");
  await source.query(
    "INSERT INTO office.vault_challenges SELECT workspace_id,session_hash,user_id,'test',now()+interval '10 minutes' FROM office.web_sessions",
  );
  const archive = path();
  run(env, ["backup", archive]);
  assert.equal(statSync(archive).mode & 0o777, 0o600);
  const sealed = readFileSync(archive);
  assert.ok(!sealed.includes(text));
  assert.ok(!sealed.includes("CREATE TABLE"));
  run(env, ["backup", archive], false);
  assert.deepEqual(readFileSync(archive), sealed);
  const wrong = path();
  writeFileSync(wrong, randomBytes(32), { mode: 0o600 });
  run({ ...restore, OFFICE_BACKUP_KEY: wrong }, ["restore", archive], false);
  const changed = path();
  sealed[42] ^= 1;
  writeFileSync(changed, sealed, { mode: 0o600 });
  run(restore, ["restore", changed], false);
  const empty = async () =>
    assert.equal(
      (await target.query("SELECT to_regnamespace('office') AS schema")).rows[0]
        .schema,
      null,
    );
  await empty();
  await target.query("CREATE TABLE public.reserved(id int)");
  run(restore, ["restore", archive], false);
  await empty();
  await target.query("DROP TABLE public.reserved");
  run(restore, ["restore", archive]);
  run(restore, ["restore", archive], false);
  for (const query of [
    "web_sessions WHERE NOT revoked",
    "host_codes",
    "vault_challenges",
  ])
    assert.equal(
      (await target.query("SELECT 1 FROM office." + query)).rowCount,
      0,
    );
  assert.equal(
    (await target.query("SELECT body FROM office.private_messages")).rows[0]
      .body,
    text,
  );
  const restored = await serve(t, restore);
  await restored.call("/session", ines, undefined, 403);
  await restored.call("/login", {}, { code: pending }, 403);
  await restored.call(floors, leo, undefined, 403);
  const fresh = await restored.login("ines");
  const reader = await restored.login("leo");
  assert.deepEqual(await restored.call(project + "/office", reader), saved);
  assert.deepEqual(await restored.call(project + "/office/access", fresh), {
    canEdit: true,
  });
  assert.deepEqual(await restored.call(project + "/office/access", reader), {
    canEdit: false,
  });
  assert.deepEqual(await restored.call(floors, reader), initial);
  await restored.call(floors, reader, { action: "open", name: "Otro" }, 403);
  await restored.call(floors, reader, {
    action: "start",
    floor: 1,
    id: task.id,
    version: 1,
  });
  assert.equal(
    (await restored.call(floors, fresh)).floors[1].items[0].worker,
    "leo",
  );
  assert.deepEqual(await restored.call(route, fresh), accepted);
  await restored.call(project + "/threads/" + threadId, fresh, undefined, 403);
  assert.equal(
    (
      await target.query(
        "SELECT available FROM office.queue_quotas WHERE user_id='ines'",
      )
    ).rows[0].available,
    55,
  );
  await restored.stop();
});

test("el código debe seguir vigente cuando se obtiene el bloqueo", async (t) => {
  const { initialize, issueCode, localProfiles } = await import(
    "../src/host-profiles.ts"
  );
  const pool = cluster.database(t);
  await initialize(pool);
  let token;
  await issueCode(pool, "leo", (value) => (token = value));
  const lock = await pool.connect();
  try {
    await lock.query(
      "UPDATE office.host_codes SET expires_at=clock_timestamp()+interval '1 second'",
    );
    await lock.query("BEGIN");
    await lock.query("SELECT 1 FROM office.host_codes FOR UPDATE");
    // El otro cliente puede recibir DENIED antes de que este reciba el COMMIT.
    const denied = assert.rejects(
      localProfiles(pool).exchange(token),
      /DENIED/,
    );
    const signal = AbortSignal.timeout(5000);
    for (;;) {
      signal.throwIfAborted();
      const waiters = await lock.query(
        "SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid()=ANY(pg_blocking_pids(pid))",
      );
      if (waiters.rowCount) break;
    }
    await lock.query(
      "SELECT pg_sleep(greatest(0,extract(epoch FROM expires_at-clock_timestamp()))) FROM office.host_codes",
    );
    await lock.query("COMMIT");
    await denied;
  } finally {
    lock.release(true);
  }
});

test("init y serve no añaden tablas a una base ajena", async (t) => {
  const pool = cluster.database(t);
  const env = settings(pool);
  await pool.query("CREATE TABLE public.custom (id integer)");
  for (const action of ["init", "serve"]) {
    run(env, [action], false);
    assert.equal(
      (await pool.query("SELECT to_regnamespace('office') AS schema")).rows[0]
        .schema,
      null,
    );
  }
  await pool.query(
    "DROP TABLE public.custom; CREATE SCHEMA office; CREATE TABLE office.unrelated(id integer)",
  );
  run(env, ["init"], false);
  assert.equal(
    (await pool.query("SELECT to_regclass('office.users') AS users")).rows[0]
      .users,
    null,
  );
});

test("una base sin alta del servidor no produce copias inservibles", async (t) => {
  const pool = cluster.database(t);
  await pool.query(
    "CREATE SCHEMA office; CREATE TABLE office.unrelated(id integer)",
  );
  const file = path();
  writeFileSync(file, randomBytes(32), { mode: 0o600 });
  run(
    { ...settings(pool), OFFICE_BACKUP_KEY: file },
    ["backup", path()],
    false,
  );
});
