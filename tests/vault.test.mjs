import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeySync, randomBytes } from "node:crypto";
import { createVault } from "../src/vault.ts";

function setup() {
  const recovery = randomBytes(32);
  const sessions = new Map();
  for (const [userId, role, permissions] of [
    ["ana", "member", []],
    ["leo", "manager", ["api:use"]],
    ["eva", "member", ["api:read-all"]],
    ["max", "admin", []],
  ])
    sessions.set(userId, {
      workspaceId: "acme",
      userId,
      role,
      permissions,
      reauthenticated: true,
    });
  const config = {
    workspaceId: "acme",
    key: generateKeySync("aes", { length: 256 }),
    recoveryDigest: createHash("sha256").update(recovery).digest(),
    resolveSession: (session) => sessions.get(session),
  };
  const vault = createVault(config);
  const value = randomBytes(32).toString("hex");
  const a = vault.seal("ana", value);
  const b = vault.seal("leo", value);
  return { vault, value, a, b, recovery, sessions, config };
}

test("cada registro puede persistirse cifrado y leerse con la misma clave externa", () => {
  const { vault, config, a, value } = setup();
  const copy = vault.seal("ana", value);
  assert.notEqual(a.iv, copy.iv);
  assert.notEqual(a.ciphertext, copy.ciphertext);
  const saved = JSON.stringify(a);
  assert.equal(saved.includes(value), false);
  assert.equal(createVault(config).reveal("ana", JSON.parse(saved)), value);
});

test("el propietario ve solo sus referencias, sin material de cifrado", () => {
  const { vault, a, b } = setup();
  assert.deepEqual(vault.list("ana", [a, b]), [{ id: a.id, ownerId: "ana" }]);
  assert.deepEqual(vault.list("leo", [a, b]), [{ id: b.id, ownerId: "leo" }]);
  assert.throws(() => vault.reveal("ana", b), /DENIED/);
  assert.throws(() => vault.reveal("leo", a), /DENIED/);
});

for (const session of ["max", "eva", "leo"]) {
  test(
    "acceso autorizado por " +
      { max: "administración", eva: "permiso global", leo: "recuperación" }[
        session
      ],
    () => {
      const { vault, a, b, recovery, value } = setup();
      const proof = session === "leo" ? recovery : undefined;
      assert.equal(vault.list(session, [a, b], proof).length, 2);
      assert.equal(vault.reveal(session, a, proof), value);
      assert.equal(vault.reveal(session, b, proof), value);
    },
  );
}

test("una prueba errónea no da acceso y la recuperación no eleva la sesión", () => {
  const { vault, a, recovery } = setup();
  vault.reveal("leo", a, recovery);
  for (const proof of [undefined, randomBytes(32), Buffer.alloc(0)]) {
    assert.throws(() => vault.reveal("leo", a, proof), /DENIED/);
  }
});

test("revocar permiso o reautenticación surte efecto en la siguiente llamada", () => {
  const { vault, a, sessions } = setup();
  sessions.get("eva").permissions = [];
  sessions.get("ana").reauthenticated = false;
  sessions.get("max").reauthenticated = false;
  for (const session of ["ana", "eva", "max"])
    assert.throws(() => vault.reveal(session, a), /DENIED/);
});

test("sin sesión válida o desde otra oficina ni siquiera se listan claves", () => {
  const { vault, a, sessions, recovery } = setup();
  sessions.get("max").workspaceId = "otra";
  for (const session of ["max", "unknown"]) {
    assert.throws(() => vault.list(session, [a], recovery), /DENIED/);
    assert.throws(() => vault.seal(session, "demo"), /DENIED/);
  }
});

test("el acceso global termina en el límite de la instalación", () => {
  const { vault, a, recovery } = setup();
  const foreign = { ...a, workspaceId: "otra" };
  assert.deepEqual(vault.list("max", [foreign], recovery), []);
  assert.throws(() => vault.reveal("max", foreign, recovery), /DENIED/);
});

test("se rechazan cambios de dueño, ID, contenido y etiqueta sin exponer datos", () => {
  const { vault, a, b } = setup();
  assert.throws(() => vault.reveal("leo", { ...a, ownerId: "leo" }), {
    message: "DENIED",
  });
  for (const change of [
    { ownerId: "leo" },
    { id: b.id },
    { ciphertext: b.ciphertext },
    { tag: b.tag },
    { tag: "" },
    { iv: "" },
  ]) {
    assert.throws(() => vault.reveal("max", { ...a, ...change }), {
      message: "DENIED",
    });
  }
});

test("no hay claves por defecto ni recuperación con credenciales débiles", () => {
  const { config } = setup();
  assert.throws(
    () =>
      createVault({ ...config, key: generateKeySync("aes", { length: 128 }) }),
    /INVALID_VAULT/,
  );
  assert.throws(
    () => createVault({ ...config, recoveryDigest: Buffer.alloc(1) }),
    /INVALID_VAULT/,
  );
});

test("una cadena de permisos mal formada nunca concede acceso global", () => {
  const { vault, a, sessions } = setup();
  sessions.get("leo").permissions = "api:read-all-disabled";
  assert.throws(() => vault.list("leo", [a]), /DENIED/);
  assert.throws(() => vault.reveal("leo", a), /DENIED/);
});

test("la reautenticación debe ser un booleano verificado", () => {
  const { vault, a, sessions } = setup();
  sessions.get("max").reauthenticated = "false";
  assert.throws(() => vault.reveal("max", a), /DENIED/);
});
