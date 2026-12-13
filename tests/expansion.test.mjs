import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "../node_modules/three/build/three.module.js";
import { createOfficePlan } from "../src/floor-plan.ts";
import { projectLayout } from "../src/view/project.mjs";
import { subCEO } from "../src/view/visit.mjs";
import { staff, rooms } from "../src/view/day.mjs";
import { wingLayout, wingPose } from "../src/view/expansion.mjs";
import { activity, cast } from "../src/view/activity.mjs";
import { buildOffice } from "../src/view/model.mjs";
import { design } from "../src/view/layout.mjs";
import { stage } from "../src/view/stage.mjs";

function hires(n, team = (i) => i % 3) {
  return Array.from({ length: n }, (_, i) => ({
    desk: 9 + i,
    id: 10 + i,
    group: team(i),
    look: (i % 8) + 1,
    color: staff[i % 8].color,
    role: "specialist",
    state: "running",
    version: 1,
  }));
}
test("el ala crece con las altas, conserva los grupos y deja libre la planta de origen", () => {
  for (const n of [0, 1, 4, 7, 92, 95]) {
    const people = hires(n);
    const all = [...staff, { id: 9 }, ...people];
    const layout = wingLayout(all);
    assert.deepEqual(wingLayout(all.toReversed()), layout);
    assert.equal(layout.seats.size, n);
    assert.equal(layout.benches.length > 0, n > 0);
    const occupied = [];
    for (const person of people) {
      const pose = wingPose(layout, person);
      assert.equal(pose.action, "type");
      assert.equal(pose.place, "desks");
      assert.equal(pose.sit, 1);
      assert.ok(Number.isFinite(pose.angle));
      assert.ok(Math.abs(pose.x) < layout.width / 2 - 0.8);
      assert.ok(pose.z > 7.8 && pose.z < layout.end - 0.8);
      for (const other of occupied)
        assert.ok(Math.hypot(pose.x - other.x, pose.z - other.z) > 1.65);
      occupied.push(pose);
    }
    for (const [i, b] of layout.benches.entries()) {
      assert.ok(Math.abs(b.x) + b.width / 2 <= layout.width / 2 - 0.9);
      for (const other of layout.benches.slice(0, i)) {
        assert.ok(
          Math.abs(b.z - other.z) > 5.2 ||
            Math.abs(b.x - other.x) > (b.width + other.width) / 2 + 1,
        );
      }
    }
  }
  const team = hires(7);
  const layout = wingLayout(team);
  assert.equal(layout.benches.length, 3);
  assert.equal(new Set(layout.benches.map((b) => b.color)).size, 3);
  for (const person of team) {
    const seat = layout.seats.get(person.id);
    const bench = layout.benches.find((b) => b.group === person.group);
    assert.ok(
      Math.abs(bench.x - seat.x) < bench.width / 2 &&
        Math.abs(bench.z - seat.z) < 2,
    );
  }
  assert.equal(wingLayout(hires(95, (i) => i)).seats.size, 95);
});
test("en las tareas sin nombre de equipo, cada nuevo líder agrupa especialistas y no puestos transversales", () => {
  const roster = [
    ...staff.map((p) => p.role),
    "leader",
    "specialist",
    "hr",
    "leader",
    "specialist",
  ].map((role, i) => ({ desk: i + 1, role, state: "draft", version: 1 }));
  const [a, b, hr, c, d] = cast(roster).slice(8);
  assert.equal(a.group, b.group);
  assert.equal(c.group, d.group);
  assert.notEqual(b.group, c.group);
  assert.notEqual(hr.group, b.group);
  assert.equal(wingPose(wingLayout([a]), hr), undefined);
});
test("el reparto mantiene cada puesto adicional entre versiones y reserva al visitante", () => {
  const roster = Array.from({ length: 100 }, (_, i) => ({
    desk: i + 1,
    role: staff[i % 8].role,
    state: "draft",
    version: 1,
  }));
  const members = cast(roster);
  assert.equal(new Set(members.map((p) => p.id)).size, 100);
  assert.ok(members.every((p) => p.id !== 9));
  for (const p of members.slice(8)) {
    assert.ok(p.id >= 10 && Number.isInteger(p.group));
    assert.ok(p.look >= 1 && p.look <= 8 && Number.isInteger(p.color));
  }
  const scene = activity();
  scene.update(members);
  for (const state of ["planned", "running", "review", "accepted"]) {
    const next = cast(
      roster.toReversed().map((p) => ({ ...p, state, version: 2 })),
    );
    assert.deepEqual(
      next.map((p) => p.id),
      members.map((p) => p.id),
    );
    scene.update(next);
    for (let i = 0; i < 1300; i++) scene.step(0.04);
    const layout = wingLayout(next);
    for (const p of next.slice(8))
      assert.deepEqual(scene.pose(p.id), wingPose(layout, p));
  }
  const extras = hires(4);
  scene.update([...staff, { id: 9 }, ...extras], true, true);
  assert.equal(scene.pose(9), undefined);
  assert.equal(scene.pose(10).action, "type");
  scene.update([]);
  assert.equal(scene.pose(10), undefined);
});
test("los equipos añadidos tienen mesas, teclados, sillas y monitores también en proyectos y escaleras", () => {
  const wing = wingLayout(hires(7));
  const plan = createOfficePlan(
    "norte",
    "web",
    "f85302e7-662c-4c5a-8fd3-412fc8cd25b5",
  );
  for (const style of [
    design(),
    { ...design(), project: projectLayout(plan) },
  ]) {
    const { world, animate } = buildOffice(style, "both", true, wing);
    const annex = world.getObjectByName("annex");
    assert.ok(world.getObjectByName("stairs"));
    assert.ok(annex.getObjectByName("floor"));
    if (style.project) {
      const landing = annex.getObjectByName("landing");
      assert.ok(
        landing && landing.position.y + landing.scale.y / 2 > 0.22,
        "el borde del plano no debe atravesar el rellano",
      );
      for (const seat of style.project.seats) {
        const desk = world.getObjectByName("desk-" + seat.desk);
        assert.equal(desk.position.x, seat.x);
        assert.equal(desk.position.z, seat.z);
      }
    }
    for (const name of ["chair", "monitor", "keyboard"])
      assert.equal(annex.getObjectsByProperty("name", name).length, 7);
    animate(0, false, [], 0.5);
    world.updateMatrixWorld();
    annex.traverse((n) =>
      assert.ok(n.matrixWorld.elements.every(Number.isFinite)),
    );
  }
  assert.equal(buildOffice().world.getObjectByName("annex"), undefined);
});
test("la cámara encuadra toda la ampliación, sigue al último miembro y recupera la base", () => {
  let camera, scene;
  const canvas = {
    clientWidth: 1440,
    clientHeight: 900,
    style: {},
    classList: { toggle() {} },
    setPointerCapture() {},
  };
  const bubbles = new Set();
  const view = stage(
    canvas,
    {
      ownerDocument: {
        createElement: () => ({
          style: {},
          remove() {
            bubbles.delete(this);
          },
        }),
      },
      append(b) {
        bubbles.add(b);
      },
    },
    () => {},
    () => {},
    {
      shadowMap: {},
      setDrawingBufferSize() {},
      setRenderTarget() {},
      render(s, c) {
        scene = s;
        camera = c;
      },
    },
  );
  const point = (x, y, z) => new Vector3(x, y, z).project(camera);
  const extras = hires(92, (i) => i);
  const layout = wingLayout(extras);
  const people = [...staff, ...extras];
  view.configure({ staff: people, mode: "both", upper: true });
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
    [320, 568],
    [568, 320],
  ]) {
    canvas.clientWidth = w;
    canvas.clientHeight = h;
    const poses = view.draw(1, 0.1, true);
    assert.equal(poses.length, 100);
    assert.deepEqual(poses.at(-1), wingPose(layout, extras.at(-1)));
    for (const x of [-layout.width / 2, layout.width / 2, -11.8, 17.5])
      for (const y of [-3.2, 5.2])
        for (const z of [-7, layout.end]) {
          const p = point(x, y, z);
          assert.ok(
            Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1,
            JSON.stringify(p),
          );
        }
    assert.ok(
      scene.children.filter((n) => n.isGroup).flatMap((n) => n.children)
        .length < 25,
    );
  }
  const full = camera.right;
  view.location(rooms[0], extras.at(-1));
  view.draw(1, 0.04, false);
  view.draw(1, 0, true);
  const last = layout.seats.get(extras.at(-1).id);
  assert.ok(Math.abs(point(last.x, 1.18, last.z).x) < 0.001);
  assert.ok(camera.right < full);
  view.magnify(1.5);
  view.draw(1, 0, true);
  view.configure({ staff: [...staff, subCEO, ...hires(4)], mode: "both" });
  const visit = view.draw(14, 0, true);
  assert.equal(visit[8].place, "ceo");
  assert.notEqual(visit[8].x, visit[9].x);
  view.configure({ staff });
  view.draw(1, 0, true);
  assert.equal(bubbles.size, 8);
});
