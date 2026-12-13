import test from "node:test";
import assert from "node:assert/strict";
import { createAccess } from "../src/access.ts";

function setup(workspaceId = "estudio") {
  const sessions = new Map([
    ["s1", { userId: "ines", role: "manager", workspaceId }],
    ["s2", { userId: "leo", role: "member", workspaceId }],
    ["s3", { userId: "luz", role: "admin", workspaceId }],
    ["s4", { userId: "eli", role: "manager", workspaceId }],
    ["s5", { userId: "leo", role: "member", workspaceId }],
    [
      "s6",
      {
        userId: "teo",
        role: "member",
        workspaceId,
        permissions: ["api:read-all"],
      },
    ],
  ]);
  const active = new Set([...sessions.values()].map((s) => s.userId));
  const access = createAccess({
    workspaceId,
    resolveSession: (sessionId) => sessions.get(sessionId),
    isActiveUser: (workspace, userId) =>
      workspace === workspaceId && active.has(userId),
  });
  return { access, sessions, active };
}

function denied(operation) {
  assert.throws(operation, { message: "DENIED" });
}

test("administrar la instalación y crear proyectos son permisos independientes", () => {
  const { access } = setup();
  assert.deepEqual(access.requireAdmin("s3"), {
    workspaceId: "estudio",
    userId: "luz",
  });
  for (const session of ["s1", "s2", "s6"])
    denied(() => access.requireAdmin(session));
  for (const session of ["s2", "s3", "s6"])
    denied(() => access.createProject(session, "portal"));
  access.createProject("s1", "portal");
  assert.deepEqual(access.requireProject("s1", "portal"), {
    workspaceId: "estudio",
    projectId: "portal",
    userId: "ines",
  });
  denied(() => access.requireProject("s3", "portal"));
});

test("el acceso compartido solo devuelve el ámbito y el actor de la sesión", () => {
  const { access } = setup();
  access.createProject("s1", "portal");
  access.createProject("s1", "interno");
  denied(() => access.requireProject("s2", "portal"));
  access.addMember("s1", "portal", "leo");
  const scope = access.requireProject("s2", "portal");
  assert.deepEqual(scope, {
    workspaceId: "estudio",
    projectId: "portal",
    userId: "leo",
  });
  denied(() => access.requireProject("s2", "interno"));
  denied(() => access.requireProject("s2", "ausente"));
});

test("ni otro manager invitado ni los demás roles pueden gestionar un proyecto ajeno", () => {
  const { access } = setup();
  access.createProject("s1", "portal");
  for (const user of ["leo", "luz", "eli"])
    access.addMember("s1", "portal", user);
  for (const session of ["s2", "s3", "s4"]) {
    denied(() => access.addMember(session, "portal", "teo"));
    denied(() => access.removeMember(session, "portal", "leo"));
  }
  denied(() => access.createProject("s4", "portal"));
  denied(() => access.removeMember("s1", "portal", "ines"));
  denied(() => access.requireProject("s6", "portal"));
  assert.equal(access.requireProject("s2", "portal").userId, "leo");
});

test("la baja de un miembro revoca sus sesiones y su hilo solo en el proyecto afectado", () => {
  const { access } = setup();
  for (const project of ["a", "b"]) {
    access.createProject("s1", project);
    access.addMember("s1", project, "leo");
  }
  const thread = access.createThread("s2", "a", "borrador");
  access.removeMember("s1", "a", "leo");
  for (const session of ["s2", "s5"]) {
    denied(() => access.requireProject(session, "a"));
    denied(() => access.createThread(session, "a", "otro"));
    assert.equal(access.requireProject(session, "b").projectId, "b");
  }
  denied(() => access.readThread("s2", "a", thread));
});

test("conocer el ID del hilo no otorga acceso a otra persona, sesión ni proyecto", () => {
  const { access } = setup();
  access.createProject("s1", "portal");
  access.createProject("s1", "interno");
  for (const user of ["leo", "luz", "teo", "eli"])
    access.addMember("s1", "portal", user);
  access.addMember("s1", "interno", "leo");
  const id = access.createThread("s2", "portal", "nota privada");
  assert.equal(access.readThread("s2", "portal", id), "nota privada");
  for (const session of ["s1", "s3", "s4", "s5", "s6"])
    denied(() => access.readThread(session, "portal", id));
  denied(() => access.readThread("s2", "interno", id));
  denied(() => access.readThread("s2", "portal", "ausente"));
});

test("las instalaciones no comparten proyectos ni hilos aunque se repitan los identificadores", () => {
  const local = setup();
  const other = setup("otra");
  for (const { access } of [local, other]) access.createProject("s1", "portal");
  const thread = local.access.createThread("s1", "portal", "nota privada");
  denied(() => other.access.readThread("s1", "portal", thread));
  local.sessions.get("s1").workspaceId = "otra";
  denied(() => local.access.requireProject("s1", "portal"));
  denied(() => local.access.readThread("s1", "portal", thread));
  denied(() => local.access.createProject("s1", "nuevo"));
});

test("las revocaciones de sesión, cuenta y rol se aplican sin recrear el servicio", () => {
  const { access, sessions, active } = setup();
  access.createProject("s1", "portal");
  access.addMember("s1", "portal", "leo");
  active.delete("leo");
  denied(() => access.requireProject("s2", "portal"));
  denied(() => access.addMember("s1", "portal", "leo"));
  access.removeMember("s1", "portal", "leo");
  active.add("leo");
  denied(() => access.requireProject("s2", "portal"));
  sessions.get("s1").role = "member";
  denied(() => access.addMember("s1", "portal", "leo"));
  sessions.delete("s1");
  denied(() => access.requireProject("s1", "portal"));
});

test("los campos inválidos, los ID desconocidos y los roles inyectados no autorizan cambios", () => {
  const { access, sessions } = setup();
  access.createProject("s1", "portal");
  denied(() => access.addMember("s1", "portal", "externo"));
  denied(() => access.addMember("s1", "ausente", "leo"));
  denied(() => access.createThread("s1", "portal", { userId: "leo" }));
  denied(() => access.requireProject(" ", "portal"));
  denied(() => access.removeMember("s1", "portal", "externo"));
  denied(() => access.createProject("s1", ""));
  denied(() => access.createProject("s1", "a".repeat(49)));
  denied(() =>
    access.createProject({ role: "manager", userId: "ines" }, "otro"),
  );
  denied(() =>
    access.addMember("s1", "portal", { userId: "leo", role: "manager" }),
  );
  denied(() => access.requireProject("s2", "portal"));
  sessions.get("s1").role = ["manager"];
  denied(() => access.createProject("s1", "nuevo"));
});
