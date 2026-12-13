import test from "node:test";
import assert from "node:assert/strict";

const snapshot = (...states) =>
  states.map((state, i) => ({
    desk: i + 1,
    state,
    role: ["ceo", "leader", "specialist", "specialist", "auditor"][i],
    version: 2,
  }));
test("el flujo de sesión solo publica la escena validada, sin revivir una conexión cerrada", async () => {
  const { subscribe, runPath } = await import("../src/view/link.mjs");
  const id = "49352346-c810-4e27-acbf-149e65a5d19c";
  const path = runPath("portal", id);
  assert.equal(path, "/projects/portal/runs/" + id + "/events");
  for (const bad of ["../", "a/b", "a?", "", "https://a"])
    assert.throws(() => runPath(bad, id));
  assert.throws(() => runPath("portal", "wrong"));
  const results = [];
  let source;
  class Stream {
    constructor(url) {
      assert.equal(url, path);
      source = this;
    }
    close() {
      this.closed = true;
    }
  }
  const connect = () => subscribe(path, (scene) => results.push(scene), Stream);
  const stop = connect();
  const emit = (data) => source.onmessage({ data: JSON.stringify(data) });
  emit([]);
  const work = snapshot("running");
  emit(work);
  emit(work);
  emit([{ ...work[0], state: "draft", version: 1 }]);
  assert.deepEqual(results, [[], work]);
  emit([{ ...work[0], title: "ignored" }]);
  assert.ok(source.closed);
  assert.equal(results.at(-1), null);
  const late = source.onmessage;
  stop();
  connect();
  emit(work);
  source.onerror();
  late({ data: JSON.stringify(work) });
  assert.equal(results.at(-1), null);
});
test("el ejemplo local recorre el motor de tareas y emite estados públicos", async () => {
  const { officeRun } = await import("../examples/office-run.mjs");
  const run = officeRun();
  assert.throws(() => run.advance("work"));
  for (const [command, i, state] of [
    ["meet", 1, "planned"],
    ["assign", 3, "planned"],
    ["work", 3, "running"],
    ["review", 3, "review"],
    ["finish", 3, "accepted"],
  ]) {
    run.advance(command);
    assert.equal(run.snapshot()[i].state, state);
    assert.deepEqual(Object.keys(run.snapshot()[i]).sort(), [
      "desk",
      "role",
      "state",
      "version",
    ]);
  }
  assert.ok(run.snapshot().every((s) => s.state === "accepted"));
});
test("cada planta conserva sus formas y decoración, y descarta preferencias corruptas", async () => {
  const { design, saveLayout, loadLayout } = await import(
    "../src/view/layout.mjs"
  );
  const cache = new Map();
  const storage = {
    getItem: (k) => cache.get(k),
    setItem: (k, v) => cache.set(k, v),
  };
  const style = design({
    sun: "circle",
    moon: "square",
    wood: "#20cb5e",
    plant: false,
    lamp: true,
    secret: "x",
  });
  assert.equal(style.secret, undefined);
  assert.ok(saveLayout(storage, "portal", 2, style));
  assert.deepEqual(loadLayout(storage, "portal", 2), style);
  assert.deepEqual(loadLayout(storage, "portal", 0), design());
  assert.deepEqual(loadLayout(storage, "next", 2), design());
  assert.deepEqual(design({ sun: "weird", wood: "red", plant: 1 }), design());
  assert.deepEqual(loadLayout({ getItem: () => "/" }, "portal", 2), design());
  assert.equal(saveLayout(null, "portal", 2, style), false);
});
test("las tres formas agrupan los puestos, sus rutas rodean las mesas y el editor modifica la geometría", async () => {
  const { layout, design } = await import("../src/view/layout.mjs");
  const { buildOffice } = await import("../src/view/model.mjs");
  const { staff, day } = await import("../src/view/day.mjs");
  for (const sun of ["square", "rectangle", "circle"]) {
    const style = design({
      sun,
      wood: "#bb2266",
      plant: false,
      art: false,
      lamp: false,
      rug: false,
    });
    const { tables, seats } = layout(style);
    const scene = buildOffice(style, "both");
    assert.ok(scene.world.getObjectByName("stairs"));
    assert.ok(scene.world.getObjectByName("lift"));
    for (const name of ["plant", "art", "lamp", "rug"])
      assert.ok(!scene.world.getObjectByName(name));
    const top = scene.world.getObjectByName("sun-top");
    assert.equal(top.material.color.getHex(), 0xbb2266);
    assert.equal(
      top.geometry.type,
      sun === "circle" ? "CylinderGeometry" : "BoxGeometry",
    );
    assert.equal(top.scale.x === top.scale.z, sun !== "rectangle");
    assert.ok(
      seats.get(3)[0] < seats.get(2)[0] && seats.get(4)[0] > seats.get(2)[0],
    );
    const frame = day(style);
    for (let t = 0; t < 118; t += 0.1)
      for (const person of staff) {
        const { x, z, action } = frame(person, t);
        if (action === "walk")
          for (const table of tables) {
            const dx = Math.abs(table.x - x),
              dz = Math.abs(table.z - z);
            assert.ok(
              Math.hypot(
                Math.max(0, dx - table.w / 2),
                Math.max(0, dz - table.d / 2),
              ) >= 0.39,
              person.name + " " + t,
            );
          }
      }
  }
});
test("el reparto se activa por cambios del motor, se mantiene sin reloj cíclico y responde al cierre", async () => {
  const { activity, cast } = await import("../src/view/activity.mjs");
  const scene = activity();
  const update = (...states) => scene.update(cast(snapshot(...states)));
  const tick = (t) => {
    for (let i = 0; i < 20 * t; i++) scene.step(0.05);
  };
  update("draft", "draft", "draft");
  tick(3);
  assert.equal(scene.pose(3).place, "break");
  update("planned", "planned", "draft");
  tick(18);
  assert.equal(scene.pose(2).place, "ceo");
  assert.equal(scene.pose(1).action, "talk");
  update("running", "running", "planned");
  tick(18);
  assert.equal(scene.pose(2).place, "sun");
  assert.equal(scene.pose(3).place, "sun");
  update("running", "running", "running");
  tick(135);
  assert.equal(scene.pose(3).action, "type");
  update("running", "running", "review");
  tick(14);
  assert.equal(scene.pose(3).action, "check");
  update("accepted", "accepted", "accepted");
  tick(25);
  for (const id of [1, 2, 3]) assert.equal(scene.pose(id).place, "break");
  scene.update([]);
  assert.equal(scene.pose(3), undefined);
});
test("agentes reasignados por rol y cortes de trayecto sin saltos ni cruces de tabiques", async () => {
  const { activity, cast } = await import("../src/view/activity.mjs");
  const roster = cast([
    { desk: 11, role: "ceo", state: "running", version: 5 },
    { desk: 1, role: "leader", state: "running", version: 4 },
  ]);
  assert.equal(roster.find((p) => p.id === 1).desk, 11);
  assert.equal(roster.find((p) => p.id === 2).desk, 1);
  const scene = activity();
  let prev;
  for (let i = 0; i < 1200; i++) {
    if (i === 0 || i === 33 || i === 165 || i === 554)
      scene.update(
        cast(
          snapshot(
            "planned",
            "planned",
            i === 0
              ? "draft"
              : i === 33
                ? "planned"
                : i === 165
                  ? "running"
                  : "cancelled",
          ),
        ),
      );
    scene.step(0.04);
    const pos = scene.pose(3);
    if (prev) assert.ok(Math.hypot(pos.x - prev.x, pos.z - prev.z) < 0.16);
    if (Math.abs(pos.z + 1.6) < 0.2) assert.ok(Math.abs(pos.x) < 1.4);
    prev = pos;
  }
  assert.equal(prev.place, "break");
});
test("solo una delegación nueva a una planta visible convoca al SubCEO, sin copiar títulos ni notas", async () => {
  const { delegations } = await import("../src/view/link.mjs");
  const check = delegations("portal");
  const item = {
    id: "a",
    objective: true,
    title: "private",
    state: "pending",
    version: 1,
  };
  const floor = (number, items = []) => ({ number, items });
  const board = (...floors) => ({ project: "portal", floors });
  const main = floor(0);
  assert.deepEqual(check(board(main, floor(1, [item]))).visits, []);
  const next = board(
    main,
    floor(1, [item, { ...item, id: "b", objective: false }]),
    floor(2),
  );
  assert.deepEqual(check(next).visits, []);
  next.floors[2].items.push({ ...item, id: "c" });
  assert.deepEqual(check(next), { levels: [0, 1, 2], visits: [2] });
  assert.deepEqual(check(next).visits, []);
  assert.deepEqual(check(board(floor(2, [item]))), { levels: [2], visits: [] });
  assert.throws(() => check({ project: "other", floors: [] }));
});
test("el SubCEO sale de su despacho, baja, recibe el encargo delante del CEO y regresa", async () => {
  const { visit } = await import("../src/view/visit.mjs");
  for (const mode of ["stairs", "lift", "both"]) {
    const trip = visit(2, mode);
    const frames = Array.from(
      { length: Math.ceil(trip.duration * 20) + 1 },
      (_, i) => trip.at(i / 20),
    );
    assert.equal(frames[0].floor, 2);
    assert.equal(frames[0].x, -7.6);
    assert.equal(frames.at(-1).floor, 2);
    assert.equal(frames.at(-1).x, -7.6);
    const arrive = frames.findIndex((f) => f.card > 0);
    assert.ok(arrive > 0);
    assert.equal(frames[arrive].floor, 0);
    assert.ok(
      Math.abs(frames[arrive].x + 7.6) < 1.4 && frames[arrive].z < -2.4,
    );
    assert.ok(
      frames
        .slice(0, arrive)
        .some(
          (f) =>
            f.x > 11.5 &&
            f.y > 0.3 &&
            f.via === (mode === "stairs" ? "stairs" : "lift"),
        ),
    );
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1],
        b = frames[i];
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.2);
      if (Math.abs(b.z + 1.6) < 0.2 && b.x < 11.5)
        assert.ok(Math.abs(b.x + 7.6) < 1.4);
    }
    if (mode === "both")
      assert.ok(
        frames.slice(arrive).some((f) => f.via === "stairs" && f.y > 0.3),
      );
  }
});
