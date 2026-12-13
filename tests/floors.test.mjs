import https from "node:https";
import { once } from "node:events";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { startCluster } from "./postgres-cluster.mjs";
import { createPostgresOffice, migrate } from "../src/postgres.ts";
import { createFloorSessions } from "../src/floors.ts";
import { migrateIdentity } from "../src/sessions.ts";

let cluster;
before(() => {
  cluster = startCluster();
});
after(() => cluster?.stop());

async function setup(
  t,
  solo = false,
  workspaceId = "studio",
  pool = cluster.database(t),
) {
  const roles = new Map([
    ["ines", "manager"],
    ["leo", "member"],
    ["sol", "manager"],
    ["eva", "admin"],
  ]);
  const provider = {
    exchange: async (userId) => ({ workspaceId, userId, mfa: true }),
    resolveRole: async (_, userId) => roles.get(userId),
  };
  await migrate(pool);
  await migrateIdentity(pool);
  const repo = createPostgresOffice(pool, {
    workspaceId,
    resolveSession: (userId) => ({
      workspaceId,
      userId,
      role: roles.get(userId),
    }),
    isActiveUser: (_, user) => roles.has(user),
  });
  await repo.createProject("ines", "portal");
  await repo.createProject("ines", "other");
  if (!solo)
    for (const id of ["leo", "sol", "eva"])
      await repo.addMember("ines", "portal", id);
  const api = createFloorSessions(pool, workspaceId, provider);
  const tokens = {};
  for (const user of roles.keys()) tokens[user] = await api.login(user, 600);
  const floors = await import("../src/floors.ts");
  await floors.migrateFloors(pool);
  await floors.migrateFloors(pool);
  return {
    repo,
    roles,
    api,
    pool,
    provider,
    tokens,
    board: (who = "ines", project = "portal") =>
      api.floors(tokens[who], project),
    send: (who, cmd, project = "portal") =>
      api.floors(tokens[who], project, cmd),
    manager: (cmd) => api.floors(tokens.ines, "portal", cmd),
  };
}

const open = (name, member) => ({ action: "open", name, member });
const grant = (floor, member, rights) => ({
  action: "grant",
  floor,
  member,
  rights,
});
const add = (title, floor = 0, action = "create") => ({
  action,
  title,
  floor,
  id: randomUUID(),
});
const step = (item, action, fields = {}) => ({
  action,
  floor: item.floor,
  id: item.id,
  version: item.version,
  ...fields,
});
const list = (board, number = 0) =>
  board.floors.find((f) => f.number === number).items;
const deny = (promise) => assert.rejects(promise, /DENIED/);

const route = (title, kind = "task") => ({
  action: "route",
  title,
  kind,
  id: randomUUID(),
});
const providerRequest = (name = "Studio", member = "leo") => ({
  action: "proposeProvider",
  name,
  member,
  category: "supplier",
  hours: 24,
  specialty: "Branding",
});
const decide = (proposal, approve = true) => ({
  action: "decideProvider",
  proposal,
  approve,
});
const propose = (item, title) =>
  step(
    item,
    "proposeChange",
    title ? { change: "revise", title } : { change: "release" },
  );
const respond = (item, action) =>
  step(item, action, { proposal: item.proposal.id });

async function working(t, solo = false) {
  const office = await setup(t, solo);
  const { manager, send, board } = office;
  const worker = solo ? "ines" : "leo";
  const current = async (viewer) => list(await board(viewer), 1)[0];
  await manager(open("Design", solo ? undefined : worker));
  await manager(add("Original design", 1, "delegate"));
  await send(worker, step(await current(), "start"));
  return { ...office, current };
}

const staffing = (floor, agentLimit, agentTeams) => ({
  action: "staffing",
  floor,
  agentLimit,
  agentTeams,
});
const roster = ({ agentLimit, agentTeams }) => ({ agentLimit, agentTeams });

test("plantilla independiente por instalación, proyecto y planta con restauración", async (t) => {
  const { pool, provider, tokens, manager, board, repo } = await setup(t);
  const other = await setup(t, true, "other-studio", pool);
  await repo.createProject("ines", "later");
  await manager(open("Diseño", "leo"));
  await manager(open("Calidad", "sol"));
  const defaults = { agentLimit: 12, agentTeams: [] };
  const floors = async () => (await board()).floors.map(roster);
  assert.deepEqual(await floors(), [defaults, defaults, defaults]);
  assert.deepEqual(roster((await board("ines", "later")).floors[0]), defaults);
  await manager(staffing(0, 8, []));
  await manager(staffing(1, 14, []));
  assert.deepEqual((await floors())[1], { agentLimit: 14, agentTeams: [] });
  await manager(staffing(1, 14, ["  Ｗeb  ", "web", "QA", "Web"]));
  const extend = staffing(1, 13, ["WEB", "Web", "qa", "web", "Diseño"]);
  await manager(extend);
  await manager(extend);
  const team = {
    agentLimit: 13,
    agentTeams: ["Web", "Web", "QA", "Web", "Diseño"],
  };
  assert.deepEqual(await floors(), [
    { agentLimit: 8, agentTeams: [] },
    team,
    defaults,
  ]);
  assert.deepEqual(roster((await board("leo")).floors[1]), team);
  assert.deepEqual(roster((await board("ines", "other")).floors[0]), defaults);
  assert.deepEqual(roster((await other.board()).floors[0]), defaults);
  assert.ok(!JSON.stringify(await board("sol")).includes("Web"));
  const restored = cluster.database(t, pool);
  const { migrateFloors } = await import("../src/floors.ts");
  await migrateFloors(restored);
  const copy = createFloorSessions(restored, "studio", provider);
  assert.deepEqual(await copy.floors(tokens.ines, "portal"), await board());
});

test("plantilla estricta de ocho a cien puestos, sin borrar ni permutar altas", async (t) => {
  const { manager, board } = await setup(t, true);
  const teams = ["Web", "QA", "Web", "Café"];
  const full = staffing(0, 12, teams);
  await manager(full);
  const before = await board();
  for (const cmd of [
    { ...full, role: "manager" },
    { action: "staffing", floor: 0, agentLimit: 14 },
    { action: "staffing", floor: 0, agentTeams: teams },
    staffing(0, "12", teams),
    staffing(0, 12.5, teams),
    staffing(0, 101, teams),
    staffing(0, 11, teams),
    staffing(0, 12, [...teams, "Web"]),
    staffing(0, 20, teams.slice(0, 3)),
    staffing(0, 20, teams.toReversed()),
    staffing(0, 20, [...teams, "QA\n"]),
    staffing(0, 20, [...teams, "a".repeat(19)]),
    staffing(0, 20, [...teams, ""]),
    staffing(0, 20, [...teams, null]),
  ])
    await assert.rejects(manager(cmd));
  assert.deepEqual(await board(), before);
  const max = [...teams, ...Array(88).fill("QA")];
  await manager(staffing(0, 100, max));
  await assert.rejects(manager(staffing(0, 100, [...max, "QA"])));
  assert.deepEqual(roster((await board()).floors[0]), {
    agentLimit: 100,
    agentTeams: max,
  });
  await manager(open("New"));
  await assert.rejects(manager(staffing(1, 7, [])));
});

test("plantilla solo para el gestor titular vigente, sin alterar trabajo ni conformidades", async (t) => {
  const { manager, send, board, current, provider, repo } = await working(t);
  await manager(grant(1, "sol", ["create", "work", "review"]));
  await manager(propose(await current(), "Nueva versión"));
  await send("leo", respond(await current(), "consent"));
  const item = await current();
  const cmd = staffing(1, 12, ["Privado"]);
  for (const user of ["leo", "sol", "eva"]) await deny(send(user, cmd));
  await deny(manager(staffing(9, 12, ["X"])));
  const before = await board();
  const resolve = provider.resolveRole;
  let calls = 0;
  provider.resolveRole = async () => (++calls === 1 ? "manager" : "member");
  await deny(manager(cmd));
  provider.resolveRole = resolve;
  assert.deepEqual(await board(), before);
  await manager(cmd);
  assert.deepEqual(await current(), item);
  assert.deepEqual((await board()).grants, before.grants);
  await manager(respond(item, "confirmChange"));
  assert.equal((await current()).title, "Nueva versión");
  await repo.removeMember("ines", "portal", "leo");
  await repo.addMember("ines", "portal", "leo");
  assert.ok(!JSON.stringify(await board("leo")).includes("Privado"));
});

test("plantilla de un proveedor caducado conserva sus plazas y rechaza cambios", async (t) => {
  const { board, manager, pool } = await setup(t);
  await manager(providerRequest());
  await manager(decide((await board()).providers[0].id));
  const current = async () => roster((await board("leo")).floors[1]);
  assert.deepEqual(await current(), { agentLimit: 12, agentTeams: [] });
  await manager(staffing(1, 9, ["Audio"]));
  await pool.query(
    "UPDATE office.floors SET expires_at=clock_timestamp() WHERE floor=1",
  );
  await deny(manager(staffing(1, 10, ["Audio", "QA"])));
  assert.deepEqual(await current(), { agentLimit: 9, agentTeams: ["Audio"] });
});

test("plantilla concurrente conserva al ganador de la última plaza y rechaza el prefijo obsoleto", async (t) => {
  const { board, api, tokens } = await setup(t, true);
  const second = await api.login("ines", 600);
  const assign = (token, teams) =>
    api.floors(token, "portal", staffing(0, 10, teams));
  await assign(tokens.ines, ["Base"]);
  const results = await Promise.allSettled([
    assign(tokens.ines, ["Base", "Web"]),
    assign(second, ["Base", "QA"]),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const winner = results[0].status === "fulfilled" ? "Web" : "QA";
  assert.equal(
    results.find((r) => r.status === "rejected").reason.message,
    "CONFLICT",
  );
  await assert.rejects(assign(second, ["Base"]), { message: "CONFLICT" });
  assert.deepEqual(roster((await board()).floors[0]), {
    agentLimit: 10,
    agentTeams: ["Base", winner],
  });
});

test("plantilla con expected impide que otra sesión restaure el límite al dar de alta", async (t) => {
  const { api, tokens, manager, board } = await setup(t, true);
  const second = await api.login("ines", 600);
  const read = async (token) => {
    const { floors } = await api.floors(token, "portal");
    return {
      agentLimit: floors[0].agentLimit,
      agents: 8 + floors[0].agentTeams.length,
    };
  };
  const expected = await read(tokens.ines);
  const stale = await read(second);
  assert.deepEqual(expected, { agentLimit: 12, agents: 8 });
  assert.deepEqual(stale, expected);
  await manager({ ...staffing(0, 8, []), expected });
  const hire = staffing(0, 12, ["Diseño"]);
  await assert.rejects(
    api.floors(second, "portal", { ...hire, expected: stale }),
    { message: "CONFLICT" },
  );
  assert.deepEqual(roster((await board()).floors[0]), {
    agentLimit: 8,
    agentTeams: [],
  });
  await api.floors(second, "portal", { ...hire, expected: await read(second) });
  const append = staffing(0, 12, ["Diseño", "QA"]);
  await assert.rejects(manager({ ...append, expected }), {
    message: "CONFLICT",
  });
  assert.deepEqual(await read(second), { agentLimit: 12, agents: 9 });
  await manager({ ...append, expected: await read(tokens.ines) });
  assert.deepEqual(await read(second), { agentLimit: 12, agents: 10 });
});

test("plantilla con expected serializa cambios simultáneos solo del máximo", async (t) => {
  const { api, tokens, board } = await setup(t, true);
  const second = await api.login("ines", 600);
  const limits = [8, 16];
  const results = await Promise.allSettled(
    [tokens.ines, second].map((token, i) =>
      api.floors(token, "portal", {
        ...staffing(0, limits[i], []),
        expected: { agentLimit: 12, agents: 8 },
      }),
    ),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    results.find((r) => r.status === "rejected").reason.message,
    "CONFLICT",
  );
  assert.equal(
    (await board()).floors[0].agentLimit,
    limits[results.findIndex((r) => r.status === "fulfilled")],
  );
});

test("plantilla obsoleta no revela un conflicto tras perder el rol de gestor", async (t) => {
  const { provider, manager } = await setup(t);
  await manager(staffing(0, 12, ["Web"]));
  let calls = 0;
  provider.resolveRole = async () => (++calls === 1 ? "manager" : "member");
  await deny(manager(staffing(0, 12, [])));
  calls = 0;
  await deny(
    manager({
      ...staffing(0, 12, ["Web", "QA"]),
      expected: { agentLimit: 12, agents: 8 },
    }),
  );
});

test("plantilla por HTTPS distingue un prefijo obsoleto de acceso o datos inválidos", async (t) => {
  const { startDemo } = await import("../examples/floors.mjs");
  const demo = await startDemo(cluster.database(t));
  t.after(demo.close);
  async function post(path, body, session) {
    const req = https.request(demo.origin + path, {
      method: "POST",
      ca: demo.cert,
      agent: false,
      signal: AbortSignal.timeout(6000),
      headers: {
        origin: demo.origin,
        "content-type": "application/json",
        "x-office-csrf": session?.csrf ?? "login",
        ...(session && { cookie: session.cookie }),
      },
    });
    const response = once(req, "response");
    req.end(JSON.stringify(body));
    const [res] = await response;
    let text = "";
    for await (const chunk of res) text += chunk;
    assert.equal(res.headers["cache-control"], "no-store");
    if (res.statusCode !== 200) assert.equal(text, "");
    return { status: res.statusCode, headers: res.headers, text };
  }

  async function login(code) {
    const res = await post("/login", { code });
    assert.equal(res.status, 200);
    const cookie = res.headers["set-cookie"][0].split(";")[0];
    const session = { cookie, csrf: JSON.parse(res.text).csrf };
    return async (cmd) =>
      (await post("/projects/portal/floors", cmd, session)).status;
  }

  const manager = await login("ines");
  const member = await login("leo");
  assert.equal(await manager(staffing(1, 12, ["Web", "QA"])), 200);
  const stale = staffing(1, 12, ["Web"]);
  assert.equal(await member(stale), 403);
  assert.equal(await manager({ ...stale, extra: true }), 403);
  assert.equal(await manager(staffing(1, 12, ["\n"])), 403);
  assert.equal(await manager(staffing(1, 8, ["Web"])), 403);
  assert.equal(await manager(stale), 409);
  assert.equal(await manager(staffing(1, 12, ["QA", "Web"])), 409);
  assert.equal(await manager(staffing(1, 12, ["web", "qa", "Soporte"])), 200);
  const cmd = staffing(1, 14, ["Web", "QA", "Soporte", "Web"]);
  const expected = { agentLimit: 12, agents: 11 };
  const obsolete = { ...cmd, expected: { agentLimit: 12, agents: 10 } };
  assert.equal(await member(obsolete), 403);
  assert.equal(await manager({ ...obsolete, agentLimit: 8 }), 403);
  for (const invalid of [
    null,
    { agents: 11 },
    { agentLimit: 12 },
    { ...expected, agents: "11" },
    { ...expected, agentLimit: 12.5 },
    { ...expected, other: true },
  ]) {
    assert.equal(await manager({ ...cmd, expected: invalid }), 403);
  }
  assert.equal(await manager(obsolete), 409);
  assert.equal(await manager({ ...cmd, expected }), 200);
});

test("CEO routes matching tasks, TODOs and instructions without touching work in progress", async (t) => {
  const { manager, board, current, send } = await working(t);
  const initial = await current();
  await manager({ ...open("Product", "sol"), specialty: "Métricas" });
  const a = route("Design the mobile flow");
  await manager(a);
  await manager(a);
  await manager(route("Revisar METRICAS", "todo"));
  await manager({
    ...add("Keep the contrast", 1, "delegate"),
    kind: "directive",
  });
  await manager({ ...add("Collect icons", 1, "delegate"), kind: "todo" });
  const mine = await board("leo");
  assert.deepEqual(
    list(mine, 1).map((i) => i.kind),
    ["task", "task", "directive", "todo"],
  );
  assert.ok(list(mine, 1).every((i) => i.objective));
  assert.deepEqual(await current(), initial);
  assert.equal(list(await board("sol"), 2)[0].kind, "todo");
  assert.ok(!JSON.stringify(mine).includes("METRICAS"));
  await deny(send("sol", route("Design update")));
  await deny(
    send("leo", { ...add("Directive", 1, "delegate"), kind: "directive" }),
  );
  await assert.rejects(manager({ ...a, kind: "todo" }), /CONFLICT/);
  await assert.rejects(manager({ ...a, worker: "sol" }));
  for (const title of ["Redesign", "Design and Product", "No match"]) {
    assert.deepEqual(await manager(route(title)), { changed: false });
  }
  assert.equal(list(await board(), 1).length, 4);
  assert.deepEqual(list(await board()), []);
});

test("no direct release of running suboffice work, even by a manager", async (t) => {
  const { manager, current, send } = await working(t);
  const item = await current();
  await deny(manager(step(item, "release")));
  await deny(send("leo", step(item, "release")));
  await deny(manager(step(item, "transfer", { target: 0 })));
  await deny(manager(step(item, "finish", { note: "Skip" })));
  assert.deepEqual(await current(), item);
});

test("a specific revision needs the current worker and the project manager, once", async (t) => {
  const { manager, current, send, board, pool, provider, tokens, roles } =
    await working(t);
  await manager(grant(1, "sol", ["work"]));
  const initial = await current();
  await deny(send("leo", propose(initial, "Hijack")));
  await manager(propose(initial, "Adjusted design"));
  const item = await current("leo");
  const consent = respond(item, "consent");
  const confirm = respond(item, "confirmChange");
  assert.equal(item.proposal.title, "Adjusted design");
  assert.equal(item.proposal.operator, "leo");
  assert.equal(item.title, initial.title);
  assert.equal(item.version, initial.version);
  assert.ok(!JSON.stringify(await board("sol")).includes("Adjusted design"));
  await assert.rejects(manager(propose(item, "Substitute")), /CONFLICT/);
  await deny(manager(confirm));
  await deny(manager(consent));
  await deny(send("sol", consent));
  await deny(send("ines", confirm, "other"));
  await send("leo", consent);
  await deny(send("leo", confirm));
  await deny(send("sol", confirm));
  await assert.rejects(manager({ ...confirm, title: "Switch" }));
  await deny(manager({ ...confirm, proposal: randomUUID() }));
  roles.set("ines", "member");
  await deny(manager(confirm));
  roles.set("ines", "manager");
  const restored = cluster.database(t, pool);
  const { migrateFloors } = await import("../src/floors.ts");
  await migrateFloors(restored);
  const copy = createFloorSessions(restored, "studio", provider);
  assert.deepEqual(await copy.floors(tokens.ines, "portal"), await board());
  const race = await Promise.allSettled([manager(confirm), manager(confirm)]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.deepEqual(await current(), {
    ...initial,
    version: initial.version + 1,
    title: "Adjusted design",
  });
});

test("rejection, revocation and normal progress invalidate approvals, including after rejoining", async (t) => {
  const { manager, current, send, repo } = await working(t);
  const initial = await current();
  await manager(propose(initial));
  const pending = await current();
  await send("leo", respond(pending, "rejectChange"));
  assert.deepEqual(await current(), initial);
  await manager(propose(initial));
  await deny(send("leo", respond(pending, "consent")));
  const fresh = await current();
  await send("leo", respond(fresh, "consent"));
  await repo.removeMember("ines", "portal", "leo");
  await deny(manager(respond(fresh, "confirmChange")));
  await repo.addMember("ines", "portal", "leo");
  await manager(grant(1, "leo", ["work"]));
  await deny(manager(respond(fresh, "confirmChange")));
  await manager(propose(initial));
  const next = await current();
  await send("leo", respond(next, "consent"));
  await manager(grant(1, "leo", []));
  await manager(grant(1, "leo", ["work"]));
  await deny(manager(respond(next, "confirmChange")));
  await manager(propose(initial));
  const last = await current();
  await send("leo", respond(last, "consent"));
  await send("leo", step(initial, "submit", { note: "Keep result" }));
  await assert.rejects(manager(respond(last, "confirmChange")), /CONFLICT/);
  assert.equal((await current()).note, "Keep result");
  assert.equal((await current()).state, "review");
  assert.equal((await current()).proposal, null);
});

test("solo manager still explicitly confirms and a change of membership cannot weaken consent", async (t) => {
  const { manager, current, repo } = await working(t, true);
  const initial = await current();
  await deny(manager(step(initial, "release")));
  await manager(propose(initial));
  const solo = await current();
  assert.equal(solo.proposal.operator, null);
  assert.equal(solo.worker, "ines");
  await repo.addMember("ines", "portal", "leo");
  await deny(manager(respond(solo, "confirmChange")));
  await manager(respond(solo, "rejectChange"));
  await manager(propose(initial));
  const shared = await current();
  assert.equal(shared.proposal.operator, "ines");
  await deny(manager(respond(shared, "confirmChange")));
  await manager(respond(shared, "consent"));
  await manager(respond(shared, "confirmChange"));
  const released = await current();
  assert.equal(released.state, "pending");
  assert.equal(released.worker, null);
  await manager(step(released, "start"));
  await repo.removeMember("ines", "portal", "leo");
  await manager(propose(await current(), "New goal"));
  await manager(respond(await current(), "confirmChange"));
  assert.equal((await current()).title, "New goal");
  assert.equal((await current()).state, "running");
});

test("a manager working on a personal floor cannot displace its assigned operator", async (t) => {
  const { manager, send, board } = await setup(t);
  await manager(open("Design", "leo"));
  await manager(add("Draft", 1));
  const current = async () => list(await board(), 1)[0];
  await manager(step(await current(), "start"));
  await manager(propose(await current()));
  const pending = await current();
  assert.equal(pending.proposal.operator, "leo");
  await deny(manager(respond(pending, "consent")));
  await send("leo", respond(pending, "consent"));
  await manager(respond(pending, "confirmChange"));
  assert.equal((await current()).state, "pending");
});

test("temporary providers require an exact manager decision, expire and preserve prior work", async (t) => {
  const { manager, board, pool, send } = await setup(t);
  const request = providerRequest();
  await deny(send("leo", request));
  await assert.rejects(manager({ ...request, hours: 0 }));
  await manager(request);
  const state = await board();
  assert.equal(state.floors.length, 1);
  assert.equal((await board("leo")).providers, undefined);
  const decision = decide(state.providers[0].id);
  await deny(send("sol", decision));
  await deny(send("leo", decision));
  await deny(send("ines", decision, "other"));
  await assert.rejects(manager({ ...decision, hours: 100 }));
  await manager(decision);
  await deny(manager(decision));
  const [main, office] = (await board("leo")).floors;
  assert.equal(office.reportsTo, main.ceo);
  assert.equal(office.category, "supplier");
  assert.ok(office.expiresAt);
  assert.equal(office.expired, false);
  assert.equal((await board("sol")).floors.length, 1);
  await manager(route("Branding guidelines"));
  const task = list(await board(), 1)[0];
  await send("leo", step(task, "start"));
  const ongoing = list(await board(), 1)[0];
  await pool.query(
    "UPDATE office.floors SET expires_at=clock_timestamp()-interval '1 minute' WHERE floor=1",
  );
  assert.equal((await board()).floors[1].expired, true);
  assert.deepEqual(await manager(route("Branding update")), { changed: false });
  await deny(manager(add("No delegation", 1, "delegate")));
  await deny(send("leo", add("No addition", 1)));
  await deny(manager(grant(1, "sol", ["work"])));
  await manager(add("Stay here"));
  await deny(manager(step(list(await board())[0], "transfer", { target: 1 })));
  assert.deepEqual(list(await board(), 1)[0], ongoing);
  await send("leo", step(ongoing, "submit", { note: "Existing deliverable" }));
  await manager(step(list(await board(), 1)[0], "accept"));
  assert.equal(list(await board(), 1)[0].state, "done");
  await manager({
    ...providerRequest("QA", undefined),
    member: undefined,
    category: "subcontractor",
  });
  await manager(decide((await board()).providers[0].id, false));
  assert.equal((await board()).floors.length, 2);
  assert.deepEqual((await board()).providers, []);
  await manager({ ...request, name: "Lab", category: "subcontractor" });
  await manager(decide((await board()).providers[0].id));
  assert.equal((await board()).floors[2].category, "subcontractor");
});

test("suboffice controls never offer a direct release or another operator's consent", async () => {
  const { actionsFor } = await import("../src/view/floors.mjs");
  const item = { floor: 1, state: "running", worker: "leo" };
  const board = {
    user: "ines",
    manager: true,
    floors: [{ number: 0 }, { number: 1 }],
  };
  assert.deepEqual(actionsFor(board, ["work"], item), ["proposeChange"]);
  item.proposal = { operator: "leo", consented: false };
  assert.deepEqual(actionsFor(board, ["work"], item), ["rejectChange"]);
  const member = { ...board, user: "leo", manager: false };
  assert.deepEqual(actionsFor(member, ["work"], item), [
    "submit",
    "consent",
    "rejectChange",
  ]);
  item.proposal.consented = true;
  assert.deepEqual(actionsFor(board, ["work"], item), [
    "confirmChange",
    "rejectChange",
  ]);
  assert.deepEqual(actionsFor(member, ["work"], item), [
    "submit",
    "rejectChange",
  ]);
});

test("removing colleagues does not let a manager take over their existing work", async (t) => {
  const { current, manager, repo, board, send } = await working(t);
  const initial = await current();
  await deny(send("leo", { ...add("Privileged", 1), kind: "directive" }));
  await manager(providerRequest());
  const decision = decide((await board()).providers[0].id);
  for (const id of ["leo", "sol", "eva"])
    await repo.removeMember("ines", "portal", id);
  await deny(manager(propose(initial)));
  assert.deepEqual(await manager(route("New design")), { changed: false });
  await repo.addMember("ines", "portal", "leo");
  await deny(manager(decision));
  assert.deepEqual(await current(), initial);
});

test("consent is scoped to one task and a conflicting revision rolls back atomically", async (t) => {
  const { manager, board, current, send } = await working(t);
  await manager(route("Design logo", "todo"));
  const second = async () => list(await board(), 1)[1];
  await send("leo", step(await second(), "start"));
  await manager(propose(await current(), "DESIGN  LOGO"));
  await manager(propose(await second()));
  const first = await current();
  const other = await second();
  await deny(send("leo", { ...respond(first, "consent"), id: other.id }));
  await send("leo", respond(first, "consent"));
  await deny(manager(respond(other, "confirmChange")));
  await assert.rejects(manager(respond(first, "confirmChange")), /CONFLICT/);
  assert.deepEqual(await current(), {
    ...first,
    proposal: { ...first.proposal, consented: true },
  });
  await manager(respond(first, "rejectChange"));
  assert.deepEqual(await second(), other);
});

test("expired providers cannot start pending work but can hand it back untouched", async (t) => {
  const { manager, board, pool, send } = await setup(t);
  await manager(providerRequest());
  await manager(decide((await board()).providers[0].id));
  await manager(route("Branding poster", "todo"));
  await pool.query(
    "UPDATE office.floors SET expires_at=clock_timestamp() WHERE floor=1",
  );
  const expired = await board("leo");
  const [task] = list(expired, 1);
  await deny(send("leo", step(task, "start")));
  const { actionsFor } = await import("../src/view/floors.mjs");
  assert.deepEqual(actionsFor(expired, ["work"], task), []);
  await manager(step(task, "transfer", { target: 0 }));
  assert.equal(list(await board())[0].id, task.id);
});

test("manager can preview an unambiguous destination before authorizing a route", async (t) => {
  const { manager, send, board } = await setup(t);
  await manager(open("Design", "leo"));
  const preview = { action: "suggestDestination", title: "Design a logo" };
  await deny(send("leo", preview));
  assert.deepEqual(await manager(preview), { floor: 1 });
  assert.deepEqual(list(await board(), 1), []);
  await manager({ ...open("Art", "sol"), specialty: "Design" });
  assert.deepEqual(await manager(preview), { floor: null });
  const cmd = { ...route(preview.title), target: 1 };
  await manager(grant(1, "leo", null));
  await assert.rejects(manager(cmd), /CONFLICT/);
  assert.deepEqual(list(await board(), 2), []);
  await manager({ ...cmd, target: 2 });
  assert.equal(list(await board(), 2)[0].title, preview.title);
});

test("decision previews show the exact revision, consent and provider duration", async () => {
  const { changeSummary, providerSummary } = await import(
    "../src/view/floors.mjs"
  );
  const proposal = {
    operator: "Leo",
    title: "Nueva entrega",
    consented: false,
  };
  assert.match(changeSummary(proposal), /Nueva entrega.*Leo/s);
  assert.match(
    changeSummary({ ...proposal, consented: true }),
    /Leo.*manager/s,
  );
  assert.match(
    changeSummary({ operator: null, title: null }),
    /Liberar.*manager/s,
  );
  assert.match(
    providerSummary({
      name: "Norte",
      category: "supplier",
      specialty: "Audio",
      hours: 72,
      member: "Leo",
    }),
    /Proveedor.*Norte.*Audio.*72.*Leo/s,
  );
  assert.match(
    providerSummary({
      name: "Oeste",
      category: "subcontractor",
      specialty: "Diseño",
      hours: 1,
    }),
    /Subcontrata.*Oeste.*Diseño.*1 hora\b.*manager/s,
  );
});

test("manual and automatic delegation both require a current operator", async (t) => {
  const { manager, board, send } = await setup(t);
  await manager(open("Design", "leo"));
  await manager(add("Queued"));
  await manager(grant(1, "leo", ["create"]));
  assert.equal((await board()).floors[1].available, false);
  assert.equal((await board("leo")).floors[1].available, undefined);
  await deny(manager(add("Manual", 1, "delegate")));
  const queued = list(await board())[0];
  await deny(manager(step(queued, "transfer", { target: 1 })));
  const { actionsFor } = await import("../src/view/floors.mjs");
  assert.deepEqual(actionsFor(await board(), ["work"], queued), ["start"]);
  await send("leo", add("Local note", 1));
  await manager(grant(1, "leo", ["work"]));
  await manager(step(queued, "transfer", { target: 1 }));
  const restored = list(await board(), 1);
  assert.deepEqual(
    restored.map((i) => i.title),
    ["Queued", "Local note"],
  );
  assert.equal(restored[0].id, queued.id);
});

test("expiry prevents a new objective even with earlier consent but still permits a confirmed handback", async (t) => {
  const { manager, send, board, pool } = await setup(t);
  await manager(providerRequest());
  await manager(decide((await board()).providers[0].id));
  const current = async () => list(await board(), 1)[0];
  await manager(route("Branding sample"));
  await send("leo", step(await current(), "start"));
  await manager(propose(await current(), "New deliverable"));
  await send("leo", respond(await current(), "consent"));
  await pool.query(
    "UPDATE office.floors SET expires_at=clock_timestamp() WHERE floor=1",
  );
  const pending = await current();
  await deny(manager(respond(pending, "confirmChange")));
  const { actionsFor } = await import("../src/view/floors.mjs");
  assert.deepEqual(actionsFor(await board(), ["work"], pending), [
    "rejectChange",
  ]);
  await manager(respond(pending, "rejectChange"));
  await deny(manager(propose(await current(), "Replacement")));
  await manager(propose(await current()));
  await send("leo", respond(await current(), "consent"));
  await manager(respond(await current(), "confirmChange"));
  assert.equal((await current()).state, "pending");
  assert.equal((await current()).title, "Branding sample");
});

test("an existing provider cannot be requested again or opened by a stale session", async (t) => {
  const { manager, board, provider } = await setup(t);
  const request = providerRequest();
  await manager(request);
  const decision = decide((await board()).providers[0].id);
  const resolve = provider.resolveRole;
  let calls = 0;
  provider.resolveRole = async () => (++calls === 1 ? "manager" : "member");
  await deny(manager(decision));
  provider.resolveRole = resolve;
  assert.equal((await board()).floors.length, 1);
  const results = await Promise.allSettled([
    manager(decision),
    manager(decision),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  await assert.rejects(manager(request), /CONFLICT/);
  assert.equal((await board()).providers.length, 0);
});

test("two sessions see the same shared tasks, never private messages or implicit write access", async (t) => {
  const { board, send, manager, api, tokens, roles } = await setup(t);
  await api.write(tokens.ines, "portal", "private-marker");
  assert.deepEqual((await board("leo")).floors[0].rights, []);
  for (const user of ["leo", "sol", "eva"]) {
    await deny(send(user, open("Sales")));
    await deny(send(user, grant(0, user, ["review"])));
    await deny(send(user, add("Test")));
  }
  await manager(grant(0, "leo", ["create"]));
  const card = add("Mobile signup");
  await send("leo", card);
  const shared = await board("leo");
  assert.equal(shared.manager, false);
  assert.equal(shared.members, undefined);
  assert.ok(!JSON.stringify(shared).includes("private-marker"));
  assert.deepEqual(list(shared), list(await board()));
  const [item] = list(shared);
  assert.equal(item.author, "leo");
  await deny(send("leo", step(item, "start")));
  await deny(send("leo", add("New mandate", 0, "delegate")));
  await assert.rejects(send("leo", { ...card, author: "ines" }));
  assert.deepEqual(list(await board("ines", "other")), []);
  await deny(board("leo", "other"));
  roles.set("ines", "member");
  await deny(manager(open("Product")));
  assert.equal((await board()).manager, false);
});

test("personal floors, their grants and pending work stay scoped after removal and rejoining", async (t) => {
  const { board, manager, send, repo } = await setup(t);
  await manager(open("Design", "leo"));
  await manager(open("Platform", "sol"));
  await manager(add("Private deliverable", 1, "delegate"));
  const mine = await board("leo");
  assert.deepEqual(
    mine.floors.map((f) => f.number),
    [0, 1],
  );
  assert.equal(mine.floors[1].reportsTo, mine.floors[0].ceo);
  assert.notEqual(mine.floors[1].ceo, mine.floors[0].ceo);
  assert.equal(list(mine, 1)[0].objective, true);
  assert.ok(
    !JSON.stringify(await board("sol")).includes("Private deliverable"),
  );
  await deny(send("sol", step(list(mine, 1)[0], "start")));
  await deny(send("leo", add("Wrong floor", 2)));
  await deny(manager(open("Unknown", "outsider")));
  await deny(manager(grant(1, "outsider", ["create"])));
  assert.equal((await board()).floors.length, 3);
  await manager(grant(1, "leo", null));
  assert.equal((await board("leo")).floors.length, 1);
  await manager(grant(1, "leo", ["work"]));
  await manager(grant(0, "leo", ["create"]));
  await repo.removeMember("ines", "portal", "leo");
  await deny(board("leo"));
  await repo.addMember("ines", "portal", "leo");
  assert.equal((await board("leo")).floors.length, 1);
  await deny(send("leo", add("Old rights")));
});

test("the project manager can run parallel floors alone and confirm a CEO suggestion explicitly", async (t) => {
  const { manager, board, pool, provider, tokens } = await setup(t, true);
  for (const name of ["Client", "Service"]) await manager(add(name));
  assert.equal((await board()).suggestion, null);
  await manager(add("Testing"));
  const state = await board();
  assert.equal(state.suggestion.pending, 3);
  assert.equal((await board()).floors.length, 1);
  await manager(open("Product"));
  await manager(open("Quality"));
  const [main, a, b] = list(state);
  await Promise.all([
    manager(step(a, "transfer", { target: 1 })),
    manager(step(b, "transfer", { target: 2 })),
  ]);
  const split = await board();
  assert.deepEqual(list(split), [main]);
  assert.equal(list(split, 1)[0].id, a.id);
  assert.equal(list(split, 2)[0].id, b.id);
  await deny(manager(step(a, "start")));
  await Promise.all(
    split.floors.map((f) => manager(step(f.items[0], "start"))),
  );
  const running = await board();
  for (const f of running.floors) assert.equal(f.items[0].state, "running");
  await deny(manager(step(list(running)[0], "transfer", { target: 2 })));
  await manager(
    step(list(running, 2)[0], "finish", { note: "Verified locally" }),
  );
  const restored = cluster.database(t, pool);
  const { migrateFloors } = await import("../src/floors.ts");
  await migrateFloors(restored);
  const copy = await createFloorSessions(restored, "studio", provider).floors(
    tokens.ines,
    "portal",
  );
  assert.deepEqual(copy, await board());
  assert.equal(list(copy, 2)[0].state, "done");
  assert.equal(list(copy, 2)[0].reviewer, null);
});

test("one live scope per project, one winner per version, no forged move or self review", async (t) => {
  const { board, manager, send } = await setup(t);
  await manager(open("Web", "leo"));
  await manager(grant(1, "leo", ["work", "create", "review"]));
  const card = add("Mobile checkout", 1, "delegate");
  await manager(card);
  await manager(card);
  assert.equal(list(await board(), 1).length, 1);
  await assert.rejects(manager(add(" mobile   CHECKOUT ")), /CONFLICT/);
  await send("ines", add("Mobile checkout"), "other");
  const current = async () => list(await board(), 1)[0];
  const initial = await current();
  await deny(send("leo", step(initial, "transfer", { target: 0 })));
  const start = step(initial, "start");
  const race = await Promise.allSettled([
    send("leo", start),
    send("leo", start),
  ]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  await deny(manager(step(await current(), "submit", { note: "race" })));
  await deny(
    send("leo", step(await current(), "finish", { note: "skip review" })),
  );
  await send("leo", step(await current(), "submit", { note: "First draft" }));
  const review = await current();
  await deny(send("leo", step(review, "accept")));
  await manager(step(review, "correct", { note: "Add mobile test" }));
  assert.equal((await current()).note, "Add mobile test");
  await assert.rejects(manager(step(review, "accept")), /CONFLICT/);
  await send("leo", step(await current(), "start"));
  await send("leo", step(await current(), "submit", { note: "Mobile passed" }));
  await manager(step(await current(), "accept"));
  assert.equal((await current()).reviewer, "ines");
  assert.equal((await current()).state, "done");
  await deny(manager(step(await current(), "start")));
  await manager(add("Mobile checkout"));
});

test("a reviewer can request changes and a manager can free abandoned work", async (t) => {
  const { board, manager, send, api, tokens } = await setup(t);
  await manager(grant(0, "leo", ["review"]));
  await manager(add("Form"));
  const current = async () => list(await board())[0];
  await manager(step(await current(), "start"));
  await deny(send("leo", step(await current(), "release")));
  await manager(step(await current(), "submit", { note: "Steps" }));
  await deny(send("sol", step(await current(), "accept")));
  await send("leo", step(await current(), "correct", { note: "Retry" }));
  await manager(grant(0, "leo", ["work"]));
  await send("leo", step(await current(), "start"));
  await manager(grant(0, "leo", []));
  await deny(send("leo", step(await current(), "submit", { note: "Late" })));
  await manager(step(await current(), "release"));
  assert.equal((await current()).state, "pending");
  await api.logout(tokens.leo);
  await deny(board("leo"));
});

test("board shows only valid controls for the viewer, worker, manager and reviewer", async () => {
  const { actionsFor } = await import("../src/view/floors.mjs");
  const item = { state: "pending", floor: 0, worker: null, note: null };
  const board = { user: "leo", manager: false, floors: [{}, {}] };
  const rights = ["create", "work", "review"];
  assert.deepEqual(actionsFor(board, [], item), []);
  assert.deepEqual(actionsFor(board, rights, item), ["start"]);
  const lead = { ...board, manager: true };
  assert.deepEqual(actionsFor(lead, rights, item), ["start", "transfer"]);
  item.state = "running";
  item.worker = "leo";
  assert.deepEqual(actionsFor(board, rights, item), ["submit", "release"]);
  assert.deepEqual(actionsFor(lead, rights, item), [
    "submit",
    "finish",
    "release",
  ]);
  item.state = "review";
  assert.deepEqual(actionsFor(lead, rights, item), ["withdraw"]);
  item.worker = "ines";
  assert.deepEqual(actionsFor(board, ["review"], item), ["accept", "correct"]);
  item.state = "done";
  assert.deepEqual(actionsFor(lead, rights, item), []);
});

test("a hidden floor cannot be discovered by submitting a matching title", async (t) => {
  const { manager, send, board } = await setup(t);
  await manager(open("Private"));
  await manager(add("New service", 1, "delegate"));
  await manager(grant(0, "leo", ["create"]));
  await send("leo", add("New service"));
  assert.equal(list(await board("leo")).length, 1);
  assert.equal(list(await board(), 1).length, 1);
  await assert.rejects(
    manager(step(list(await board())[0], "transfer", { target: 1 })),
    /CONFLICT/,
  );
});

test("a solo manager can withdraw a submission without self approval", async (t) => {
  const { manager, board } = await setup(t, true);
  await manager(add("Prepare"));
  for (const action of ["start", "submit", "withdraw", "finish"]) {
    const [item] = list(await board());
    await manager(
      step(
        item,
        action,
        ["submit", "finish"].includes(action) ? { note: "Result" } : {},
      ),
    );
  }
  assert.equal(list(await board())[0].reviewer, null);
});

test("the local building serves its board and never exposes files outside the demo", async (t) => {
  const { startDemo } = await import("../examples/floors.mjs");
  const pool = cluster.database(t);
  const demo = await startDemo(pool);
  t.after(demo.close);
  function get(path) {
    return new Promise((resolve, reject) => {
      https
        .get(
          demo.origin + path,
          { ca: demo.cert, agent: false, signal: AbortSignal.timeout(6000) },
          (res) => {
            let body = "";
            res.on("data", (chunk) => (body += chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode,
                type: res.headers["content-type"],
                body,
              }),
            );
          },
        )
        .on("error", reject);
    });
  }
  assert.match((await get("/")).body, /Plantas/);
  assert.match((await get("/floors.css")).body, /@media/);
  assert.match((await get("/building.mjs")).body, /actionsFor/);
  assert.equal((await get("/floors.mjs")).status, 200);
  assert.equal((await get("/package.json")).status, 403);
  assert.equal((await get("/src/floors.ts")).status, 403);
  assert.equal((await get("/node_modules/three/package.json")).status, 403);
  assert.match((await get("/")).body, /id="floor-view"/);
  for (const name of [
    "floor-team.mjs",
    "floor-scene.mjs",
    "stage.mjs",
    "model.mjs",
    "project-model.mjs",
    "people.mjs",
    "day.mjs",
    "layout.mjs",
    "visit.mjs",
    "shapes.mjs",
    "node_modules/three/build/three.module.js",
    "node_modules/three/build/three.core.js",
  ]) {
    const file = await get("/" + name);
    assert.equal(file.status, 200, name);
    assert.match(file.type, /^text\/javascript\b/, name);
  }
  assert.equal((await get("/projects/portal/floors")).status, 403);
  assert.equal((await get("/local/events")).status, 403);
  assert.equal((await get("/studio")).status, 403);
  const studio = await get("/index.html");
  assert.equal(studio.status, 200);
  assert.match(studio.type, /^text\/html/);
  assert.match(studio.body, /id="sound-toggle"/);
  for (const name of [
    "studio.mjs",
    "project.mjs",
    "editor.mjs",
    "studio-link.mjs",
    "project-ui.mjs",
    "audio-panel.mjs",
    "office.mjs",
    "activity.mjs",
    "link.mjs",
    "settings.mjs",
    "audio.mjs",
    "sounds.mjs",
    "score.mjs",
  ]) {
    assert.match((await get("/" + name)).type, /^text\/javascript\b/, name);
  }
  for (const name of ["office.css", "studio.css", "audio.css", "project.css"])
    assert.match((await get("/" + name)).type, /^text\/css\b/, name);
  const link = new URL(demo.studio);
  assert.equal(link.origin, demo.origin);
  assert.equal(link.pathname, "/index.html");
  const params = new URLSearchParams(link.hash.slice(1));
  assert.equal(params.get("project"), "portal");
  assert.equal(params.get("floors"), "1");
  const run = params.get("run");
  const { runPath } = await import("../src/view/link.mjs");
  assert.equal((await get(runPath("portal", run))).status, 403);
  const api = createFloorSessions(pool, "demo", {
    exchange: async (userId) => ({ workspaceId: "demo", userId, mfa: false }),
    resolveRole: async () => "member",
  });
  const leo = await api.login("leo", 60);
  await api.publish(leo, "portal", run, (snapshot) => {
    const team = JSON.parse(snapshot);
    assert.equal(team.length, 6);
    assert.equal(team.find((person) => person.role === "hr").state, "running");
    for (const row of team)
      assert.deepEqual(Object.keys(row).sort(), [
        "desk",
        "role",
        "state",
        "version",
      ]);
  });
  await assert.rejects(
    api.publish(leo, "atlas", run, () => {}),
    /DENIED/,
  );
  await api.logout(leo);
});

test("a manager downgrade during a request rolls back the new floor", async (t) => {
  const { provider, manager, board } = await setup(t);
  const original = provider.resolveRole;
  let calls = 0;
  provider.resolveRole = async () => (++calls === 1 ? "manager" : "member");
  await deny(manager(open("Unexpected")));
  provider.resolveRole = original;
  assert.equal((await board()).floors.length, 1);
});

test("permissions start with the people already assigned to this floor", async () => {
  const { membersFor } = await import("../src/view/floors.mjs");
  const board = {
    members: ["eva", "leo"],
    grants: [{ floor: 1, member: "leo", rights: [] }],
  };
  assert.deepEqual(membersFor(board, 1), ["leo", "eva"]);
  assert.deepEqual(membersFor(board, 0), ["eva", "leo"]);
  assert.deepEqual(board.members, ["eva", "leo"]);
});
