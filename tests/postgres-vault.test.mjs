import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  generateKeyPairSync,
  generateKeySync,
  randomBytes,
  randomUUID,
  sign,
} from "node:crypto";
import { startCluster } from "./postgres-cluster.mjs";
import {
  createSessions,
  migrateIdentity,
  revokeSessions,
} from "../src/sessions.ts";

let cluster;
before(() => {
  cluster = startCluster();
});
after(() => cluster?.stop());

const denied = { message: "DENIED" };
const master = () => generateKeySync("aes", { length: 256 });
const sample = () => randomBytes(32).toString("hex");

async function setup(t, pool = cluster.database(t), workspaceId = "studio") {
  await migrateIdentity(pool);
  const permissions = new Map([
    ["ana", { role: "member", permissions: [] }],
    ["leo", { role: "manager", permissions: ["api:use"] }],
    ["eva", { role: "member", permissions: ["api:read-all"] }],
    ["max", { role: "admin", permissions: [] }],
  ]);
  const sessions = createSessions(pool, workspaceId, {
    async exchange(userId) {
      return { workspaceId, userId, mfa: userId === "max" };
    },
    async resolveRole(_, user) {
      return permissions.get(user)?.role;
    },
  });
  const [ana, leo, eva, max] = await Promise.all(
    [...permissions.keys()].map((user) => sessions.login(user, 900)),
  );
  const { createPostgresVault, migrateVault } = await import(
    "../src/postgres-vault.ts"
  );
  await migrateVault(pool);
  const keys = new Map([
    [1, master()],
    [2, master()],
  ]);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const codes = new Map();
  function code(userId, change = {}) {
    const value = sample();
    codes.set(value, {
      workspaceId,
      userId,
      mfa: userId === "max",
      authenticatedAt: Date.now(),
      ...change,
    });
    return value;
  }
  const config = {
    workspaceId,
    recoveryKey: publicKey,
    keyFor: (workspace, version) =>
      workspace === workspaceId ? keys.get(version) : undefined,
    accessFor: (workspace, user) =>
      workspace === workspaceId ? permissions.get(user) : undefined,
    async reauthenticate(value) {
      const claims = codes.get(value);
      codes.delete(value);
      return claims;
    },
  };
  const vault = createPostgresVault(pool, config);
  const reopen = (db = pool, override = {}) =>
    createPostgresVault(db, { ...config, ...override });
  async function proof(token, action, id) {
    const message = await vault.challenge(token, action, id);
    return { message, signature: sign(null, Buffer.from(message), privateKey) };
  }
  return {
    pool,
    keys,
    code,
    vault,
    ana,
    leo,
    eva,
    max,
    proof,
    permissions,
    sessions,
    reopen,
    migrateVault,
  };
}

test("antes de parar PostgreSQL se han cerrado todos los clientes de la prueba", async (t) => {
  const pool = cluster.database(t);
  const connected = new Set();
  const closed = new Set();
  const removed = new Set();
  pool.on("connect", (client) => {
    connected.add(client);
    client.once("end", () => closed.add(client));
  });
  pool.on("remove", (client) => removed.add(client));
  // Este hook se ejecuta después de la limpieza registrada por database().
  t.after(() => {
    assert.equal(connected.size, 3);
    assert.equal(removed.size, connected.size);
    assert.equal(closed.size, connected.size);
  });
  const clients = await Promise.all([
    pool.connect(),
    pool.connect(),
    pool.connect(),
  ]);
  for (const client of clients) client.release();
});

test("dos usuarios conservan sus referencias y valores cifrados al reiniciar y restaurar", async (t) => {
  const { pool, vault, ana, leo, code, keys, reopen, proof, migrateVault } =
    await setup(t);
  const value = sample();
  const a = await vault.seal(ana, value);
  const b = await vault.seal(leo, value);
  assert.deepEqual(a, { id: a.id, ownerId: "ana" });
  assert.deepEqual(await reopen().list(ana), [a]);
  assert.deepEqual(await vault.list(leo), [b]);
  await assert.rejects(vault.reveal(leo, a.id, code("leo")), denied);
  await assert.rejects(vault.reveal(ana, b.id, code("ana")), denied);
  const {
    rows: [first, second],
  } = await pool.query("SELECT * FROM office.vault_entries");
  assert.notDeepEqual(first.iv, second.iv);
  assert.notDeepEqual(first.ciphertext, second.ciphertext);
  const { host, user, database, port } = pool.options;
  const dump = execFileSync(
    "pg_dump",
    ["-h", host, "-p", String(port), "-U", user, "-w", database],
    { encoding: "utf8" },
  );
  for (const secret of [
    value,
    Buffer.from(value).toString("hex"),
    ana,
    keys.get(1).export().toString("hex"),
  ])
    assert.equal(dump.includes(secret), false);
  const pending = await proof(leo, "list");
  const copy = cluster.database(t, pool);
  await migrateVault(copy);
  await copy.query(
    "UPDATE office.web_sessions SET revoked=true WHERE workspace_id='studio'; DELETE FROM office.vault_challenges WHERE workspace_id='studio'",
  );
  await assert.rejects(reopen(copy).list(leo, pending), denied);
  const fresh = await setup(t, copy);
  await assert.rejects(reopen(copy).list(fresh.leo, pending), denied);
  for (const [user, token, entry] of [
    ["ana", fresh.ana, a],
    ["leo", fresh.leo, b],
  ]) {
    assert.deepEqual(await reopen(copy).list(token), [entry]);
    assert.ok(
      (await reopen(copy).reveal(token, entry.id, code(user))) === value,
    );
  }
  for (const key of [
    undefined,
    master(),
    generateKeySync("aes", { length: 128 }),
  ]) {
    const unavailable = reopen(copy, { keyFor: () => key });
    await assert.rejects(
      unavailable.reveal(fresh.ana, a.id, code("ana")),
      denied,
    );
    await assert.rejects(unavailable.seal(fresh.ana, value), denied);
  }
});

test("el acceso global por rol o permiso se revalida y nunca atraviesa instalaciones", async (t) => {
  const { pool, vault, ana, leo, max, eva, code, permissions } = await setup(t);
  const other = await setup(t, pool, "other");
  const value = sample();
  const a = await vault.seal(ana, value);
  await vault.seal(leo, sample());
  assert.deepEqual(await other.vault.list(other.max), []);
  await assert.rejects(
    other.vault.reveal(other.max, a.id, other.code("max")),
    denied,
  );
  await assert.rejects(vault.list(other.max), denied);
  for (const [user, token] of [
    ["max", max],
    ["eva", eva],
  ]) {
    assert.equal((await vault.list(token)).length, 2);
    assert.ok((await vault.reveal(token, a.id, code(user))) === value);
    permissions.set(user, { role: "member", permissions: [] });
    assert.deepEqual(await vault.list(token), []);
    await assert.rejects(vault.reveal(token, a.id, code(user)), denied);
  }
  for (const invalid of [
    { role: "admin", permissions: [] },
    { role: "member", permissions: "api:read-all" },
    null,
  ]) {
    permissions.set("leo", invalid);
    await assert.rejects(vault.list(leo), denied);
  }
});

test("todas las revelaciones exigen reautenticación reciente del mismo actor y MFA administrativo", async (t) => {
  const { vault, ana, leo, eva, max, code, proof } = await setup(t);
  const a = await vault.seal(ana, sample());
  for (const [user, token] of [
    ["ana", ana],
    ["leo", leo],
    ["eva", eva],
    ["max", max],
  ]) {
    const recovery = () =>
      token === leo ? proof(leo, "reveal", a.id) : undefined;
    for (const invalid of [
      undefined,
      true,
      code(user, { authenticatedAt: Date.now() - 65_000 }),
      code(user, { authenticatedAt: Date.now() + 60_000 }),
      code(user, { workspaceId: "other" }),
      code("other"),
    ]) {
      await assert.rejects(
        vault.reveal(token, a.id, invalid, await recovery()),
        denied,
      );
    }
    const once = code(user);
    await vault.reveal(token, a.id, once, await recovery());
    await assert.rejects(
      vault.reveal(token, a.id, once, await recovery()),
      denied,
    );
  }
  await assert.rejects(
    vault.reveal(max, a.id, code("max", { mfa: false })),
    denied,
  );
});

test("la prueba de recuperación solo vale para una operación, sesión, persona, instalación y referencia", async (t) => {
  const { pool, vault, ana, leo, code, proof, sessions } = await setup(t);
  const a = await vault.seal(ana, sample());
  const b = await vault.seal(ana, sample());
  const second = await sessions.login("leo", 900);
  const other = await setup(t, pool, "other");
  const listing = await proof(leo, "list");
  await assert.rejects(vault.list(second, listing), denied);
  await assert.rejects(vault.list(ana, listing), denied);
  await assert.rejects(other.vault.list(other.leo, listing), denied);
  await assert.rejects(vault.reveal(leo, a.id, code("leo"), listing), denied);
  assert.equal((await vault.list(leo, listing)).length, 2);
  await assert.rejects(vault.list(leo, listing), denied);
  const access = await proof(leo, "reveal", a.id);
  await assert.rejects(vault.reveal(leo, b.id, code("leo"), access), denied);
  await assert.rejects(vault.list(leo, access), denied);
  await assert.rejects(
    vault.reveal(leo, a.id, code("leo"), {
      ...access,
      signature: randomBytes(64),
    }),
    denied,
  );
  await pool.query(
    "UPDATE office.vault_challenges SET expires_at=clock_timestamp()-interval '1 second'",
  );
  await assert.rejects(vault.reveal(leo, a.id, code("leo"), access), denied);
  assert.deepEqual(await vault.list(leo), []);
});

test("dos servidores concurrentes solo pueden consumir la misma prueba una vez", async (t) => {
  const { pool, vault, ana, leo, code, proof, reopen } = await setup(t);
  const value = sample();
  const a = await vault.seal(ana, value);
  const access = await proof(leo, "reveal", a.id);
  const attempts = await Promise.allSettled(
    [vault, reopen()].map((v) => v.reveal(leo, a.id, code("leo"), access)),
  );
  assert.equal(
    attempts.filter((x) => x.status === "fulfilled" && x.value === value)
      .length,
    1,
  );
  assert.equal(
    attempts.filter((x) => x.reason?.message === "DENIED").length,
    1,
  );
  await assert.rejects(vault.reveal(leo, a.id, code("leo")), denied);
  const { rows } = await pool.query(
    "SELECT * FROM office.vault_audit WHERE action='reveal' ORDER BY position",
  );
  assert.equal(rows.length, 3);
  assert.equal(
    rows.filter((row) => row.allowed && row.authority === "recovery").length,
    1,
  );
  assert.equal(rows.filter((row) => !row.allowed).length, 2);
  for (const row of rows) {
    assert.equal(row.actor_id, "leo");
    assert.equal(row.entry_id, a.id);
    assert.ok(row.occurred_at instanceof Date);
  }
  for (const secret of [
    leo,
    value,
    access.message,
    access.signature.toString("hex"),
  ])
    assert.equal(JSON.stringify(rows).includes(secret), false);
});

test("se rechazan cambios de propietario, identificador, instalación, versión, texto cifrado, IV y etiqueta", async (t) => {
  const { pool, vault, ana, max, code, keys } = await setup(t);
  const other = await setup(t, pool, "other");
  other.keys.set(1, keys.get(1));
  await other.vault.seal(other.ana, sample());
  const a = await vault.seal(ana, sample());
  const {
    rows: [original],
  } = await pool.query("SELECT * FROM office.vault_entries WHERE id=$1", [
    a.id,
  ]);
  for (const [field, value] of Object.entries({
    owner_id: "leo",
    id: randomUUID(),
    workspace_id: "other",
    version: 2,
    iv: randomBytes(12),
    tag: randomBytes(16),
    ciphertext: randomBytes(32),
  })) {
    const id = field === "id" ? value : a.id;
    await pool.query(
      "UPDATE office.vault_entries SET " + field + "=$1 WHERE id=$2",
      [value, a.id],
    );
    const read =
      field === "workspace_id"
        ? other.vault.reveal(other.max, id, other.code("max"))
        : vault.reveal(max, id, code("max"));
    await assert.rejects(read, denied);
    await pool.query(
      "UPDATE office.vault_entries SET " + field + "=$1 WHERE id=$2",
      [original[field], id],
    );
  }
});

test("la rotación es administrativa y atómica, y admite retirada de la maestra antigua", async (t) => {
  const { pool, vault, ana, leo, max, eva, keys, code, reopen } =
    await setup(t);
  const value = sample();
  const a = await vault.seal(ana, value);
  const b = await vault.seal(leo, sample());
  await assert.rejects(vault.rotate(eva, code("eva")), denied);
  await assert.rejects(vault.rotate(max), denied);
  const read = async () =>
    (await pool.query("SELECT * FROM office.vault_entries ORDER BY id")).rows;
  const initial = await read();
  await pool.query("UPDATE office.vault_entries SET tag=$1 WHERE id=$2", [
    randomBytes(16),
    initial[1].id,
  ]);
  await assert.rejects(vault.rotate(max, code("max")), denied);
  await pool.query("UPDATE office.vault_entries SET tag=$1 WHERE id=$2", [
    initial[1].tag,
    initial[1].id,
  ]);
  assert.deepEqual(await read(), initial);
  await Promise.all([
    vault.rotate(max, code("max")),
    reopen().seal(ana, sample()),
  ]);
  const rotated = await read();
  assert.equal(rotated.length, 3);
  assert.ok(rotated.every((x) => x.version === 2));
  for (const old of initial)
    assert.notDeepEqual(
      rotated.find((x) => x.id === old.id).ciphertext,
      old.ciphertext,
    );
  keys.delete(1);
  assert.ok((await reopen().reveal(ana, a.id, code("ana"))) === value);
  await assert.rejects(vault.revoke(eva, b.id, code("eva")), denied);
  await vault.revoke(leo, b.id, code("leo"));
  await assert.rejects(vault.reveal(max, b.id, code("max")), denied);
  assert.deepEqual(await vault.list(leo), []);
});

test("caducidad y revocación durante la reautenticación impiden leer y dejan evidencia sin datos sensibles", async (t) => {
  const { pool, vault, ana, leo, reopen, code } = await setup(t);
  const a = await vault.seal(ana, sample());
  const secret = sample();
  await assert.rejects(
    reopen(pool, {
      async reauthenticate() {
        throw new Error(secret);
      },
    }).reveal(ana, a.id, secret),
    denied,
  );
  const revoked = reopen(pool, {
    async reauthenticate() {
      await revokeSessions(pool, "studio", "ana");
      return {
        workspaceId: "studio",
        userId: "ana",
        mfa: false,
        authenticatedAt: Date.now(),
      };
    },
  });
  await assert.rejects(revoked.reveal(ana, a.id, code("ana")), denied);
  await pool.query(
    "UPDATE office.web_sessions SET expires_at=clock_timestamp() WHERE user_id='leo'",
  );
  await assert.rejects(vault.list(leo), denied);
  await assert.rejects(vault.seal(ana, secret), denied);
  await assert.rejects(vault.list(secret), denied);
  const { rows } = await pool.query(
    "SELECT * FROM office.vault_audit WHERE NOT allowed",
  );
  assert.equal(rows.length, 5);
  assert.equal(JSON.stringify(rows).includes(secret), false);
});

test("la pérdida de permiso durante la reautenticación o una espera de SQL impide publicar valores", async (t) => {
  const { pool, vault, ana, eva, code, permissions, reopen } = await setup(t);
  const a = await vault.seal(ana, sample());
  const waiting = Promise.withResolvers();
  const response = Promise.withResolvers();
  const delayed = reopen(pool, {
    async reauthenticate() {
      waiting.resolve();
      return response.promise;
    },
  });
  const read = delayed.reveal(eva, a.id, code("eva"));
  await waiting.promise;
  permissions.get("eva").permissions = [];
  response.resolve({
    workspaceId: "studio",
    userId: "eva",
    mfa: false,
    authenticatedAt: Date.now(),
  });
  await assert.rejects(read, denied);

  permissions.get("eva").permissions = ["api:read-all"];
  const lock = await pool.connect();
  let pending;
  try {
    await lock.query("BEGIN");
    await lock.query(
      "LOCK TABLE office.vault_entries IN ACCESS EXCLUSIVE MODE",
    );
    pending = assert.rejects(vault.reveal(eva, a.id, code("eva")), denied);
    const deadline = Date.now() + 5000;
    while (true) {
      const blocked =
        await pool.query(`SELECT 1 FROM pg_locks WHERE relation='office.vault_entries'::regclass
        AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND NOT granted`);
      if (blocked.rowCount) break;
      assert.ok(Date.now() < deadline, "la lectura no llegó al bloqueo");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    permissions.get("eva").permissions = [];
  } finally {
    await lock.query("ROLLBACK");
    lock.release();
  }
  await pending;
  const { rows } = await pool.query(
    "SELECT allowed FROM office.vault_audit WHERE action='reveal'",
  );
  assert.deepEqual(rows, [{ allowed: false }, { allowed: false }]);
});

test("un fallo de SQL deja una denegación sin reutilizar la prueba y sin auditoría no se escribe ni se revela", async (t) => {
  const { pool, vault, ana, leo, proof, code } = await setup(t);
  const a = await vault.seal(ana, sample());
  const signed = await proof(leo, "reveal", a.id);
  await pool.query(
    "ALTER TABLE office.vault_entries RENAME TO unavailable_entries",
  );
  await assert.rejects(vault.reveal(leo, a.id, code("leo"), signed), denied);
  await pool.query(
    "ALTER TABLE office.unavailable_entries RENAME TO vault_entries",
  );
  const { rows } = await pool.query(
    "SELECT actor_id,entry_id,authority,allowed FROM office.vault_audit WHERE action='reveal'",
  );
  assert.deepEqual(rows, [
    { actor_id: "leo", entry_id: a.id, authority: "recovery", allowed: false },
  ]);
  await assert.rejects(vault.reveal(leo, a.id, code("leo"), signed), denied);
  await pool.query(
    "ALTER TABLE office.vault_audit RENAME TO unavailable_audit",
  );
  await assert.rejects(vault.seal(ana, sample()), denied);
  await assert.rejects(vault.reveal(ana, a.id, code("ana")), denied);
  assert.equal(
    (await pool.query("SELECT id FROM office.vault_entries")).rowCount,
    1,
  );
});

test("la auditoría conserva el actor de sesiones revocadas o caducadas sin volver a autorizarlas", async (t) => {
  const { pool, vault, ana, leo } = await setup(t);
  await revokeSessions(pool, "studio", "ana");
  await pool.query(
    "UPDATE office.web_sessions SET expires_at=clock_timestamp() WHERE user_id='leo'",
  );
  for (const token of [ana, leo, randomBytes(32).toString("base64url")])
    await assert.rejects(vault.list(token), denied);
  const { rows } = await pool.query(
    "SELECT actor_id FROM office.vault_audit WHERE NOT allowed ORDER BY position",
  );
  assert.deepEqual(
    rows.map((row) => row.actor_id),
    ["ana", "leo", null],
  );
});

test("los valores deben admitir una conversión reversible entre UTF-16 y UTF-8 antes de cifrarse", async (t) => {
  const { vault, ana, code } = await setup(t);
  const input = sample();
  const valid = input + String.fromCodePoint(0x1f512);
  const a = await vault.seal(ana, valid);
  assert.ok((await vault.reveal(ana, a.id, code("ana"))) === valid);
  for (const suffix of [0xd800, 0xdc00]) {
    const invalid = input + String.fromCharCode(suffix);
    await assert.rejects(vault.seal(ana, invalid), denied);
  }
  assert.deepEqual(await vault.list(ana), [a]);
});

test("la clave de recuperación configurada debe ser pública", async (t) => {
  const { reopen } = await setup(t);
  assert.throws(() => reopen(undefined, { recoveryKey: master() }), {
    message: "INVALID_VAULT",
  });
});
