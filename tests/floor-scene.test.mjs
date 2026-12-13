import test from "node:test";
import assert from "node:assert/strict";
import { actionsFor } from "../src/view/floors.mjs";
const task = (id, state = "pending") => ({
  floor: 2,
  id,
  state,
  version: 1,
  title: "Shared title",
  worker: "leo",
  note: "Shared result",
  proposal: null,
});
const floor = {
  number: 2,
  rights: ["work"],
  items: [
    task("aa", "running"),
    task("bb"),
    task("cc", "review"),
    task("dd", "done"),
  ],
};
const board = {
  project: "portal",
  user: "leo",
  manager: false,
  floors: [{ number: 0, items: [], rights: [] }, floor],
};

test("cada planta proyecta solo sus puestos, sin pasar títulos, notas ni usuarios al motor 3D", async () => {
  const { crew } = await import("../src/view/floor-team.mjs");
  const { scene, links, desks } = crew({
    ...floor,
    items: [...floor.items, { ...task("other", "running"), floor: 1 }],
  });
  assert.equal(scene.length, 8);
  assert.deepEqual(
    scene.map((s) => s.desk),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  for (const agent of scene)
    assert.deepEqual(Object.keys(agent).sort(), [
      "desk",
      "role",
      "state",
      "version",
    ]);
  assert.equal(scene[0].role, "ceo");
  assert.equal(scene[4].state, "review");
  assert.deepEqual(links.get(5), ["cc"]);
  assert.equal(desks.get("cc"), 5);
  assert.equal(scene[desks.get("aa") - 1].state, "running");
  assert.equal(scene[desks.get("bb") - 1].state, "planned");
  assert.equal(desks.has("other"), false);
  assert.deepEqual(links.get(1), ["aa", "bb", "cc", "dd"]);
  assert.deepEqual(
    crew(board.floors[0]).scene.map((s) => s.state),
    Array(8).fill("draft"),
  );
});

test("seleccionar un puesto permite ver su cola completa, incluso con más tareas que sillas", async () => {
  const { crew } = await import("../src/view/floor-team.mjs");
  const items = Array.from({ length: 40 }, (_, i) =>
    task("job-" + i, i % 3 ? "pending" : "running"),
  );
  const { links, desks } = crew({ ...floor, items });
  assert.equal(desks.size, 40);
  for (const item of items) {
    const seat = desks.get(item.id);
    assert.ok([3, 4, 7, 8].includes(seat));
    assert.ok(links.get(seat).includes(item.id));
    assert.ok(links.get(seat < 5 ? 2 : 6).includes(item.id));
  }
  const after = crew({ ...floor, items: items.slice(1).reverse() });
  for (const [id, desk] of after.desks) assert.equal(desks.get(id), desk);
});

test("revocar una planta, reasignar una tarea o cambiar de sesión invalida el detalle anterior", async () => {
  const { validDetail, activeFloor } = await import(
    "../src/view/floor-team.mjs"
  );
  assert.equal(activeFloor(board, 2), floor);
  const detail = { ...floor.items[0] };
  assert.equal(validDetail(board, board, 2, detail), true);
  assert.equal(validDetail(board, board, 2), true);
  for (const patch of [
    { user: "eva" },
    { project: "other" },
    { manager: true },
    { floors: board.floors.slice(0, 1) },
    { floors: [{ ...floor, rights: [] }] },
    { floors: [{ ...floor, items: [] }] },
    { floors: [{ ...floor, items: [{ ...detail, version: 2 }] }] },
    {
      floors: [{ ...floor, items: [{ ...detail, proposal: { id: "other" } }] }],
    },
    { floors: [{ ...floor, expired: true }] },
  ])
    assert.equal(validDetail(board, { ...board, ...patch }, 2, detail), false);
  assert.equal(activeFloor(board, 1).number, 0);
  assert.equal(activeFloor({ ...board, floors: [] }, 2), undefined);
});

test("la actividad de un agente nunca añade permisos ni sustituye una conformidad", async () => {
  const { crew } = await import("../src/view/floor-team.mjs");
  const assignments = crew(floor);
  const items = assignments.links
    .get(5)
    .map((id) => floor.items.find((i) => i.id === id));
  assert.deepEqual(actionsFor(board, [], items[0]), []);
  assert.deepEqual(actionsFor(board, ["review"], items[0]), []);
  assert.deepEqual(
    actionsFor({ ...board, user: "eva" }, ["review"], items[0]),
    ["accept", "correct"],
  );
  const running = floor.items[0];
  assert.deepEqual(actionsFor(board, ["work"], running), ["submit"]);
  assert.deepEqual(
    actionsFor({ ...board, manager: true, user: "ines" }, ["work"], running),
    ["proposeChange"],
  );
});

test("la cámara recibe coordenadas locales aunque el lienzo no ocupe toda la ventana", async () => {
  const { stage } = await import("../src/view/stage.mjs");
  const { rooms, staff } = await import("../src/view/day.mjs");
  const canvas = {
    clientWidth: 390,
    clientHeight: 844,
    getBoundingClientRect: () => ({ left: 310, top: 209 }),
    style: {},
    classList: { toggle() {} },
    setPointerCapture() {},
  };
  const renderer = {
    shadowMap: {},
    setDrawingBufferSize() {
      canvas.width = 390;
      canvas.height = 844;
    },
    setRenderTarget() {},
    render() {},
  };
  const speeches = {
    ownerDocument: { createElement: () => ({ style: {}, remove() {} }) },
    append() {},
  };
  let picked;
  const view = stage(
    canvas,
    speeches,
    (p) => (picked = p),
    () => {},
    renderer,
  );
  view.location(rooms[0], staff[0]);
  view.draw(15, 0, true);
  const hit = { clientX: 502, clientY: 583, pointerId: 1 };
  canvas.onpointerdown(hit);
  canvas.onpointerup(hit);
  assert.equal(picked?.id, 1);
  canvas.getBoundingClientRect = () => ({ left: 47, top: -128 });
  picked = null;
  const scrolled = { clientX: 239, clientY: 246, pointerId: 2 };
  canvas.onpointerdown(scrolled);
  canvas.onpointerup(scrolled);
  assert.equal(picked?.id, 1);
});

test("el estado y la postura de cada agente siguen su ID al reordenar el equipo", async () => {
  const { crew } = await import("../src/view/floor-team.mjs");
  const { staff } = await import("../src/view/day.mjs");
  const { deskPose } = await import("../src/view/floor-scene.mjs");
  const ordered = crew(floor);
  const reversed = crew(floor, staff.toReversed());
  assert.deepEqual(reversed.scene, ordered.scene.toReversed());
  assert.deepEqual(reversed.links, ordered.links);
  assert.deepEqual(reversed.desks, ordered.desks);
  for (const person of staff) {
    const pose = deskPose(person, reversed.scene);
    assert.deepEqual(pose, deskPose(person, ordered.scene));
    if (person.id === 5) assert.equal(pose.action, "check");
    if (person.id === ordered.desks.get("aa"))
      assert.equal(pose.action, "type");
    if (person.id === ordered.desks.get("bb"))
      assert.equal(pose.action, "talk");
    if (!ordered.links.get(person.id).length)
      assert.equal(pose.emoji, undefined);
  }
});

test("la escena distingue entre el puesto delegado y una visita sin encargos", async () => {
  const { crew } = await import("../src/view/floor-team.mjs");
  const { deskPose, deskFor } = await import("../src/view/floor-scene.mjs");
  const { scene } = crew(floor);
  const visitor = { id: 9, role: "ceo" };
  const subCEO = { ...visitor, desk: 1 };
  assert.equal(deskFor(visitor, scene), null);
  assert.equal(deskFor(subCEO, scene), 1);
  assert.deepEqual(deskPose(subCEO, scene), deskPose({ id: 1 }, scene));
  assert.equal(deskFor(subCEO, []), null);
  assert.equal(deskPose(visitor, scene), null);
});

test("la ocupación crece solo por altas y nunca por tareas, manteniendo las asignaciones de cada piso", async () => {
  const { crew } = await import("../src/view/floor-team.mjs");
  const { deskFor } = await import("../src/view/floor-scene.mjs");
  const original = crew(floor);
  assert.deepEqual(original.settings, { agentLimit: 12, agentTeams: [] });
  assert.equal(crew({ ...floor, agentLimit: 50 }).scene.length, 8);
  const next = crew({ ...floor, agentTeams: ["Web", "QA", "web", "Web"] });
  assert.deepEqual(next.desks, original.desks);
  assert.deepEqual(next.scene.slice(0, 8), original.scene);
  assert.deepEqual(
    next.roster.slice(8).map((p) => [p.desk, p.id, p.team, p.role]),
    [
      [9, 10, "Web", "leader"],
      [10, 11, "QA", "leader"],
      [11, 12, "Web", "specialist"],
      [12, 13, "Web", "specialist"],
    ],
  );
  assert.equal(deskFor({ id: 9 }, next.scene), null);
  for (const person of next.roster.slice(8)) {
    assert.equal(deskFor(person, next.scene), person.desk);
    assert.deepEqual(next.links.get(person.desk), []);
    assert.equal(next.scene[person.desk - 1].state, "draft");
  }
  assert.equal(crew(board.floors[0]).scene.length, 8);
  assert.throws(
    () => crew({ ...floor, agentTeams: Array(5).fill("QA") }),
    /AGENT_LIMIT/,
  );
  const full = crew({
    ...floor,
    agentLimit: 100,
    agentTeams: Array(92).fill("QA"),
    items: Array.from({ length: 400 }, (_, i) => task("job-" + i)),
  });
  assert.equal(full.scene.length, 100);
  assert.equal(full.roster.at(-1).id, 101);
  assert.equal(full.desks.size, 400);
  assert.equal(full.links.get(1).length, 400);
  assert.equal(new Set(full.roster.map((p) => p.id)).size, 100);
});

test("el panel solo admite al gestor y confirma la plantilla devuelta por el servidor sin perder borradores", async () => {
  const { staffingPanel } = await import("../src/view/floor-team.mjs");
  const boss = { ...board, manager: true };
  const host = {};
  const mounts = [],
    requests = [];
  let removed = 0;
  const mount = (node, options) => {
    assert.equal(node, host);
    assert.equal(options.base, 8);
    mounts.push(options);
    return () => removed++;
  };
  let accept = false;
  const panel = staffingPanel(
    host,
    async (cmd) => {
      requests.push(cmd);
      if (accept) panel.update(boss, { ...floor, ...cmd, number: cmd.floor });
      return accept;
    },
    mount,
  );
  panel.update(board, floor);
  panel.update(boss, { ...floor, expired: true });
  assert.equal(mounts.length, 0);
  panel.update(boss, floor);
  panel.update(boss, { ...floor, items: [] });
  assert.equal(mounts.length, 1);
  const next = { agentLimit: 14, agentTeams: ["QA"] };
  assert.equal(await mounts[0].onChange(next), false);
  accept = true;
  assert.equal(await mounts[0].onChange(next), true);
  for (const command of requests)
    assert.deepEqual(command, {
      action: "staffing",
      floor: 2,
      ...next,
      expected: { agentLimit: 12, agents: 8 },
    });
  assert.equal(mounts.length, 1);
  panel.update(boss, { ...floor, ...next, agentTeams: ["QA", "QA"] });
  assert.equal(removed, 1);
  assert.equal(mounts.length, 2);
  panel.update(boss, board.floors[0]);
  assert.equal(removed, 2);
  assert.equal(await mounts[1].onChange(next), false);
  panel.update(board, board.floors[0]);
  assert.equal(removed, 3);
  assert.equal(await mounts[2].onChange(next), false);
  assert.equal(requests.length, 2);
  panel.update(boss, floor);
  panel.clear();
  assert.equal(removed, 4);
  assert.equal(await mounts[3].onChange(next), false);
});

test("al ampliar, la cámara, la selección y la postura usan el puesto y el actor correctos", async () => {
  const { crew } = await import("../src/view/floor-team.mjs");
  const { floorScene } = await import("../src/view/floor-scene.mjs");
  const controls = {},
    configs = [],
    selections = [],
    locations = [];
  let pick,
    release,
    draws = 0,
    layouts = 0,
    tick,
    zoom,
    stopped = false;
  const reduced = { matches: true };
  const view = {
    configure(opts) {
      configs.push(opts);
    },
    draw() {
      if (stopped) throw new Error("context lost");
      draws++;
    },
    invalidate() {},
    magnify(k) {
      zoom = k;
    },
    location(room, actor) {
      locations.push([room.id, actor?.id]);
    },
  };
  const doc = {
    defaultView: {
      matchMedia: () => reduced,
      Option: class {},
      requestAnimationFrame: (fn) => {
        tick = fn;
        return 1;
      },
      cancelAnimationFrame() {},
    },
    querySelector(key) {
      return (controls[key] ??= {
        children: [],
        classList: { add() {}, remove() {} },
        add() {},
        replaceChildren() {},
        addEventListener() {},
      });
    },
  };
  const engine = {
    stage(canvas, bubbles, choose, reset) {
      pick = choose;
      release = reset;
      return view;
    },
  };
  const wings = {
    wingLayout(roster) {
      layouts++;
      return {
        seats: new Map(
          roster.filter((p) => p.id >= 10).map((p) => [p.id, p.desk]),
        ),
      };
    },
    wingPose(layout, p) {
      return { x: layout.seats.get(p.id), z: p.group };
    },
  };
  let wing = Promise.withResolvers();
  const scene = floorScene((id) => selections.push(id), {
    doc,
    loadStage: async () => engine,
    loadExpansion: () => wing.promise,
  });
  const update = (f, desk = null) => {
    const { scene: states, roster } = crew(f);
    return scene.update(f.number, states, desk, roster);
  };
  await update(floor);
  assert.equal(configs.at(-1).staff.length, 8);
  const extended = { ...floor, agentTeams: ["Datos", "QA", "Datos"] };
  const pending = update(extended, 9);
  scene.clear();
  update(board.floors[0]);
  assert.equal(controls["#floor-view"].hidden, false);
  wing.reject(new Error("stale"));
  await pending;
  assert.equal(controls["#floor-view"].hidden, false);
  wing = Promise.withResolvers();
  wing.resolve(wings);
  await update(extended, 9);
  assert.equal(configs.at(-1).staff.length, 11);
  assert.equal(layouts, 1);
  assert.deepEqual(locations.at(-1), ["all", 10]);
  const { sample, staff } = configs.at(-1);
  assert.equal(sample(staff[0]).action, "type");
  assert.deepEqual(sample(staff.at(-1)), { x: 11, z: 0 });
  pick({ id: 9 });
  pick(staff[8]);
  assert.deepEqual(selections, [9]);
  release();
  assert.deepEqual(selections, [9, null]);
  controls["#room-view"].value = "moon";
  controls["#room-view"].onchange();
  await update({ ...extended, agentLimit: 16, items: [] });
  assert.deepEqual(locations.at(-1), ["moon", undefined]);
  assert.equal(configs.length, 3);
  assert.equal(sample(staff[0]).action, "idle");
  await update(board.floors[0]);
  assert.equal(configs.at(-1).staff.length, 8);
  assert.deepEqual(locations.at(-1), ["all", undefined]);
  await update(extended);
  assert.equal(configs.at(-1).staff.length, 11);
  assert.ok(draws >= 5);
  scene.clear();
  pick(staff[8]);
  assert.equal(controls["#floor-view"].hidden, true);
  assert.equal(selections.at(-1), null);
  await update(extended);
  controls["#zoom-in"].onclick();
  assert.equal(zoom, 1.3);
  controls["#zoom-out"].onclick();
  assert.ok(zoom < 1);
  controls["#pause-motion"].onclick();
  tick(100);
  tick(116);
  reduced.onchange();
  assert.equal(controls["#pause-motion"].textContent, "Reanudar");
  stopped = true;
  tick(132);
  assert.equal(controls[".camera"].hidden, true);
  assert.equal(controls["#no-scene"].hidden, false);
});

test("una respuesta perdida no deja el control por detrás de la plantilla del servidor", async () => {
  const { staffingPanel } = await import("../src/view/floor-team.mjs");
  const boss = { ...board, manager: true };
  const mounts = [];
  const next = { agentLimit: 14, agentTeams: ["Web"] };
  const snapshot = { ...floor, ...next };
  const panel = staffingPanel(
    {},
    async () => {
      panel.update(boss, snapshot);
      return false;
    },
    (_, options) => {
      mounts.push(options);
      return () => {};
    },
  );
  panel.update(boss, floor);
  assert.equal(await mounts[0].onChange(next), false);
  panel.update(boss, snapshot);
  assert.deepEqual(mounts.at(-1).settings, next);
});

test("cada guardado compara límite y ocupación con la última plantilla confirmada", async () => {
  const { staffingPanel } = await import("../src/view/floor-team.mjs");
  const boss = { ...board, manager: true };
  let confirmed = { ...floor, agentLimit: 12, agentTeams: [] };
  const requests = [];
  let save,
    current = true;
  const panel = staffingPanel(
    {},
    async (command) => {
      requests.push(command);
      if (current)
        confirmed = {
          ...confirmed,
          agentLimit: command.agentLimit,
          agentTeams: command.agentTeams,
        };
      panel.update(boss, confirmed);
      return current;
    },
    (_, options) => {
      save = options.onChange;
      return () => {};
    },
  );
  panel.update(boss, confirmed);
  assert.equal(await save({ agentLimit: 16, agentTeams: [] }), true);
  assert.equal(
    await save({ agentLimit: 16, agentTeams: ["Web", "Web"] }),
    true,
  );
  assert.equal(
    await save({ agentLimit: 14, agentTeams: ["Web", "Web"] }),
    true,
  );
  current = false;
  confirmed = { ...confirmed, agentLimit: 10 };
  const stale = save;
  assert.equal(
    await stale({ agentLimit: 14, agentTeams: ["Web", "Web", "QA"] }),
    false,
  );
  assert.equal(
    await stale({ agentLimit: 14, agentTeams: ["Web", "Web", "QA"] }),
    false,
  );
  current = true;
  assert.equal(
    await save({ agentLimit: 15, agentTeams: ["Web", "Web"] }),
    true,
  );
  assert.deepEqual(
    requests.map((cmd) => cmd.expected),
    [
      { agentLimit: 12, agents: 8 },
      { agentLimit: 16, agents: 8 },
      { agentLimit: 16, agents: 10 },
      { agentLimit: 14, agents: 10 },
      { agentLimit: 10, agents: 10 },
    ],
  );
});
