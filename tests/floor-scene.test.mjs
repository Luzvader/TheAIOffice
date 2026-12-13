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
