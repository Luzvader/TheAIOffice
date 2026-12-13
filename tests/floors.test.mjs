import https from "node:https";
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

async function setup(t, solo = false) {
  const pool = cluster.database(t);
  const workspaceId = "studio";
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
  const demo = await startDemo(cluster.database(t));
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
            res.on("end", () => resolve({ status: res.statusCode, body }));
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
  assert.equal((await get("/projects/portal/floors")).status, 403);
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
