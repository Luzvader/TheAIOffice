// Demostración local con identidades ficticias y una base temporal.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import https from "node:https";
import { createIdentityHandler, migrateIdentity } from "../src/identity.ts";
import { createPostgresOffice } from "../src/postgres.ts";
import { createFloorSessions, migrateFloors } from "../src/floors.ts";
import { startCluster } from "../tests/postgres-cluster.mjs";

const workspaceId = "demo";
const roles = new Map([
  ["ines", "manager"],
  ["leo", "member"],
  ["eva", "member"],
]);
const provider = {
  workspaceId,
  exchange: async (userId) => ({ userId, workspaceId, mfa: false }),
  resolveRole: async (_, userId) => roles.get(userId),
};

async function seed(pool) {
  await migrateIdentity(pool);
  await migrateFloors(pool);
  const repo = createPostgresOffice(pool, {
    workspaceId,
    resolveSession: (userId) => ({
      workspaceId,
      userId,
      role: roles.get(userId),
    }),
    isActiveUser: (_, userId) => roles.has(userId),
  });
  const api = createFloorSessions(pool, workspaceId, provider);
  const manager = await api.login("ines", 60);
  const leo = await api.login("leo", 60);
  for (const project of ["portal", "atlas"])
    await repo.createProject("ines", project);
  for (const user of ["leo", "eva"])
    await repo.addMember("ines", "portal", user);
  const send = (cmd, token = manager) => api.floors(token, "portal", cmd);
  await send({ action: "open", name: "Diseño", member: "leo" });
  await send({ action: "open", name: "Calidad", member: "eva" });
  await send({
    action: "grant",
    floor: 0,
    member: "leo",
    rights: ["create", "work"],
  });
  await send({ action: "grant", floor: 0, member: "eva", rights: ["review"] });
  async function add(title, floor = 0, project = "portal") {
    const id = randomUUID();
    await api.floors(manager, project, {
      action: floor ? "delegate" : "create",
      floor,
      id,
      title,
    });
    return { floor, id };
  }
  const task = await add("Preparar la bienvenida al portal");
  await send({ ...task, action: "start", version: 1 }, leo);
  for (const title of [
    "Definir el recorrido de alta",
    "Redactar los mensajes de ayuda",
    "Revisar el acceso desde móvil",
  ])
    await add(title);
  await add("Diseñar la portada del portal", 1);
  await add("Validar el formulario por teclado", 2);
  for (const title of [
    "Dibujar el mapa de contenidos",
    "Preparar las fichas de destinos",
    "Probar el buscador",
  ])
    await add(title, 0, "atlas");
  await api.logout(manager);
  await api.logout(leo);
}

export async function startDemo(pool) {
  await seed(pool);
  const cert = execFileSync("openssl", [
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
  const assets = new Map();
  for (const [file, type] of [
    ["floors.html", "text/html"],
    ["floors.css", "text/css"],
    ["floors.mjs", "text/javascript"],
    ["building.mjs", "text/javascript"],
    ["floor-team.mjs", "text/javascript"],
    ["floor-scene.mjs", "text/javascript"],
    ["stage.mjs", "text/javascript"],
    ["model.mjs", "text/javascript"],
    ["people.mjs", "text/javascript"],
    ["day.mjs", "text/javascript"],
    ["layout.mjs", "text/javascript"],
    ["visit.mjs", "text/javascript"],
    ["shapes.mjs", "text/javascript"],
  ]) {
    assets.set(file === "floors.html" ? "/" : "/" + file, {
      type,
      body: readFileSync(new URL("../src/view/" + file, import.meta.url)),
    });
  }
  for (const name of ["three.module.js", "three.core.js"]) {
    const path = "/node_modules/three/build/" + name;
    assets.set(path, {
      type: "text/javascript",
      body: readFileSync(new URL(".." + path, import.meta.url)),
    });
  }
  const server = https.createServer({ key: cert, cert });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "https://127.0.0.1:" + server.address().port;
  const handler = createIdentityHandler(pool, { ...provider, origin });
  server.on("request", (req, res) => {
    const asset = assets.get(req.url);
    if (
      !asset ||
      req.method !== "GET" ||
      req.headers.host !== new URL(origin).host
    )
      return handler(req, res);
    res.writeHead(200, {
      "Content-Type": asset.type + "; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy":
        "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'",
    });
    res.end(asset.body);
  });
  return {
    origin,
    cert: cert.toString().slice(cert.indexOf("-----BEGIN CERTIFICATE-----")),
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}

if (import.meta.main) {
  const cluster = startCluster();
  let end;
  try {
    const demo = await startDemo(
      cluster.database({
        after: (fn) => {
          end = fn;
        },
      }),
    );
    console.log(
      "TheAIOffice · Demo efímera con certificado local · " + demo.origin,
    );
    console.log("Solo datos ficticios. Pulsa Ctrl+C para cerrar.");
    await new Promise((resolve) => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
    });
    demo.close();
  } finally {
    await end?.();
    cluster.stop();
  }
}
