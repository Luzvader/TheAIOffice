import test from "node:test";
import assert from "node:assert/strict";
import {
  Box3,
  Raycaster,
  Vector3,
} from "../node_modules/three/build/three.module.js";
import { createOfficePlan } from "../src/floor-plan.ts";
import { projectLayout } from "../src/view/project.mjs";
import { subCEO } from "../src/view/visit.mjs";
import { staff, rooms } from "../src/view/day.mjs";
import { wingLayout, wingPose } from "../src/view/expansion.mjs";
import { activity, cast } from "../src/view/activity.mjs";
import { buildOffice } from "../src/view/model.mjs";
import { design } from "../src/view/layout.mjs";
import { officeLayout, roomViews, seatFor } from "../src/view/site.mjs";
import { stage } from "../src/view/stage.mjs";

test("el despacho de RRHH siempre está amueblado, incluso sin plantilla, y tiene un único residente", () => {
  for (const [limit, upper] of [
    [1, true],
    [12, false],
    [19, true],
    [100, false],
  ]) {
    const site = officeLayout("planta", limit, Number(upper));
    const [active] = cast([
      { desk: limit, role: "hr", state: "running", version: 1 },
    ]);
    for (const people of [[], [active]]) {
      const { world, motion, animate } = buildOffice(design(), null, upper, {
        site,
        staff: people,
      });
      const room = world.getObjectByName("room-hr");
      assert.ok(room?.getObjectByName("hr-desk"));
      assert.ok(room.getObjectByName("hr-sign"));
      const resident = motion.getObjectByName("hr-resident");
      assert.equal(!!resident, people.length === 0);
      if (resident) {
        animate(3, false, []);
        assert.equal(resident.position.x, site.hrSeat.x);
        assert.equal(resident.position.z, site.hrSeat.z);
      } else {
        const controller = activity(design(), site);
        controller.update(people, true);
        const pose = controller.pose(active.id);
        assert.equal(pose.place, "hr");
        assert.equal(pose.x, site.hrSeat.x);
        assert.equal(pose.z, site.hrSeat.z);
      }
    }
  }
});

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
test("los especialistas del tercer líder se reúnen con él en el anexo aunque haya puestos libres", () => {
  const roster = ["ceo", "leader", "leader", "leader", "specialist"].map(
    (role, i) => ({
      desk: i + 1,
      role,
      state: i === 4 ? "planned" : "running",
      version: 1,
    }),
  );
  const people = cast(roster);
  const [, , second, third, specialist] = people;
  assert.equal(third.id, 13);
  assert.equal(specialist.group, third.group);
  assert.equal(specialist.id, 14);
  assert.equal(specialist.room, undefined);
  const scene = activity();
  scene.update(people, true);
  for (const person of [third, specialist]) {
    const pose = scene.pose(person.id);
    assert.ok(pose.z > 7);
    assert.equal(pose.action, "talk");
    assert.equal(pose.carry, false);
  }
  assert.equal(scene.pose(second.id).action, "type");
  assert.equal(scene.pose(7), undefined);
  const more = cast(
    [
      ...roster,
      { desk: 6, role: "hr", state: "running", version: 1 },
      { desk: 7, role: "specialist", state: "queued", version: 1 },
    ].toReversed(),
  );
  assert.ok(more[5].id < 9);
  assert.equal(more[6].group, third.group);
  scene.update(more.toReversed());
  scene.step(0.1);
  assert.equal(scene.pose(more[6].id).action, "talk");
  assert.equal(scene.pose(second.id).action, "type");
  scene.update(
    cast(roster.map((p) => ({ ...p, state: "running", version: 2 }))),
  );
  for (const p of [third, specialist])
    assert.equal(scene.pose(p.id).action, "type");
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
    for (const p of next.slice(8)) {
      const expected = wingPose(layout, p);
      if (state === "planned" && ["specialist", "leader"].includes(p.role)) {
        expected.action = "talk";
        expected.emoji = p.role === "leader" ? "📋" : "👍";
      }
      assert.deepEqual(scene.pose(p.id), expected);
    }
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
function cameraFixture(choose = () => {}) {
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
    choose,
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
  return { canvas, bubbles, view, point, current: () => ({ camera, scene }) };
}
test("la cámara encuadra toda la ampliación, sigue al último miembro y recupera la base", () => {
  const { canvas, bubbles, view, point, current } = cameraFixture();
  const extras = hires(92, (i) => i);
  const layout = wingLayout(extras);
  const people = [...staff, ...extras];
  canvas.clientWidth = 568;
  canvas.clientHeight = 320;
  view.configure({ staff });
  view.location(rooms[0]);
  view.draw(1, 0, true);
  const { camera, scene } = current();
  const home = camera.position.clone();
  const homeWidth = camera.right;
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
  const zoomed = camera.right;
  const down = { pointerId: 1, clientX: 240, clientY: 140 };
  canvas.onpointerdown(down);
  canvas.onpointermove({ ...down, clientX: 195 });
  canvas.onpointerup(down);
  view.draw(1, 0, true);
  assert.ok(Math.abs(camera.right - zoomed) < 1e-8);
  assert.ok(Math.abs(point(last.x, 1.18, last.z).x) > 0.01);
  view.configure({ staff: [...staff, subCEO, ...hires(4)], mode: "both" });
  view.location(rooms[0]);
  const visit = view.draw(14, 0, true);
  for (const pose of visit) {
    const p = point(pose.x, 1, pose.z);
    assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1);
  }
  assert.equal(visit[8].place, "ceo");
  assert.notEqual(visit[8].x, visit[9].x);
  view.configure({ staff });
  view.location(rooms[0]);
  view.draw(1, 0, true);
  assert.equal(bubbles.size, 8);
  assert.ok(camera.position.distanceTo(home) < 1e-8);
  assert.ok(Math.abs(camera.right - homeWidth) < 1e-8);
});

const crew = (n) => [...staff.slice(0, n), ...hires(Math.max(0, n - 8))];
const coordinates = (object) => object.getWorldPosition(new Vector3());

test("una sala amplia gana mesa y sillas y el café gana asientos sin crear puestos", () => {
  const halls = [];
  const cafes = [];
  for (const limit of [12, 18, 19, 25, 55, 72, 100]) {
    const site = officeLayout("demo/office/dev", limit);
    const { world } = buildOffice(design(), null, false, { site, staff });
    assert.equal(world.getObjectsByProperty("name", "monitor").length, limit);
    for (const r of site.rooms) {
      const space = world.getObjectByName("room-" + r.id);
      if (r.kind === "meeting") {
        const table = space.getObjectByName("meeting-table");
        const chairs = space.getObjectsByProperty("name", "chair");
        const { x, z } = coordinates(table);
        assert.ok(Math.abs(x - r.x) < 1e-6);
        assert.ok(
          table.scale.x >= r.w * 0.36,
          "mesa demasiado pequeña para " + r.w,
        );
        assert.ok(table.scale.x < r.w - 2);
        const seen = [];
        for (const seat of chairs) {
          const p = coordinates(seat);
          assert.ok(
            Math.abs(p.x - r.x) < r.w / 2 - 0.5 &&
              Math.abs(p.z - r.z) < r.d / 2 - 0.5,
          );
          assert.ok(
            Math.abs(p.x - x) > table.scale.x / 2 + 0.2 ||
              Math.abs(p.z - z) > 1.1,
          );
          assert.ok(seen.every((other) => p.distanceTo(other) > 1));
          seen.push(p);
        }
        halls.push([r.w, table.scale.x, chairs.length]);
      }
      if (r.kind === "break") {
        const extra = space.getObjectsByProperty("name", "lounge-seat");
        for (const item of extra) {
          const p = coordinates(item);
          assert.ok(
            Math.abs(p.x - r.x) < r.w / 2 - 0.7 &&
              p.z > r.door + 0.9 &&
              p.z < r.z + r.d / 2 - 0.7,
          );
        }
        cafes.push([r.w, extra.length]);
      }
    }
  }
  halls.sort((a, b) => a[0] - b[0]);
  cafes.sort((a, b) => a[0] - b[0]);
  assert.ok(halls.at(-1)[1] > halls[0][1] * 2);
  assert.ok(halls.at(-1)[2] >= 8);
  assert.ok(cafes.at(-1)[1] >= 2);
  for (const rows of [halls, cafes])
    for (let i = 1; i < rows.length; i++)
      for (let k = 1; k < rows[i].length; k++)
        assert.ok(rows[i][k] >= rows[i - 1][k]);
});

test("la reunión animada, el tablero y el editor usan las sillas de la mesa ampliada", async () => {
  const { deskPose } = await import("../src/view/floor-scene.mjs");
  const { projectActivity } = await import("../src/view/project.mjs");
  const { siteRoutes } = await import("../src/view/day.mjs");
  const site = officeLayout("demo/office/dev", 25);
  const { world } = buildOffice(design(), null, false, { site, staff });
  const plan = staff.map((p) => ({ ...p, desk: p.id, state: "planned" }));
  const project = projectActivity(site);
  project.update(plan, true);
  for (const name of ["sun", "moon"]) {
    const seats = world
      .getObjectByName("room-" + name)
      .getObjectsByProperty("name", "chair")
      .map(coordinates);
    assert.ok(seats.length >= 6);
    const seated = (x, z) =>
      seats.some((s) => Math.hypot(s.x - x, s.z - z) < 1e-6);
    for (const person of plan.filter((p) => p.room === name)) {
      const side =
        person.role === "leader"
          ? 0
          : person.id === 3 || person.id === 7
            ? -1
            : 1;
      const pose = deskPose(person, plan, site);
      const stop = siteRoutes(site).meet(name, side);
      assert.ok(seated(pose.x, pose.z));
      assert.ok(seated(...stop.path.at(-1)));
      assert.deepEqual(stop.path.at(-1), [pose.x, pose.z]);
    }
    for (const person of plan) {
      const p = project.pose(person.id);
      if (p.place !== name) continue;
      assert.equal(p.sit, 1);
      assert.ok(seated(p.x, p.z));
    }
  }
});

test("una sola planta por aforo mantiene cada silla y mesa al ocupar las vacantes", () => {
  const project = projectLayout(
    createOfficePlan("norte", "web", "f85302e7-662c-4c5a-8fd3-412fc8cd25b5"),
  );
  const footprints = new Map();
  for (const [count, limit] of [
    [1, 1],
    [5, 12],
    [12, 12],
    [5, 19],
    [5, 100],
    [100, 100],
  ]) {
    const site = officeLayout("taller", limit);
    const style = count === 5 ? { ...design(), project } : design();
    const { world } = buildOffice(style, null, false, {
      site,
      staff: crew(count),
    });
    const named = (name) => world.getObjectsByProperty("name", name);
    assert.equal(named("floor").length, 1);
    assert.equal(named("annex").length, 0);
    const slab = world.getObjectByName("foundation");
    assert.equal(slab.scale.x, site.width);
    assert.equal(slab.scale.z, site.depth);
    assert.equal(coordinates(slab).z, (site.front + site.back) / 2);
    assert.equal(named("monitor").length, limit);
    assert.equal(named("keyboard").length, limit);
    assert.equal(named("vacant").length, limit - count);
    assert.equal(named("meeting-table").length, Math.ceil(limit / 6));
    for (const prop of ["coffee", "sofa"]) {
      assert.equal(named(prop).length, Math.ceil(limit / 12));
      for (const room of site.rooms.filter((r) => r.kind === "break")) {
        const lounge = world.getObjectByName("room-" + room.id);
        const point = coordinates(lounge.getObjectByName(prop));
        assert.ok(Math.abs(point.x - room.x) < room.w / 2);
        assert.ok(Math.abs(point.z - room.z) < room.d / 2);
        if (prop === "coffee") assert.ok(point.z - 0.4 > room.door);
      }
    }
    for (const r of site.rooms)
      assert.ok(world.getObjectByName("room-" + r.id));
    for (const name of [
      "sofa",
      "coffee",
      "window",
      "cabinet",
      "plant",
      "bookshelf",
      "lamp",
      "art",
      "rug",
    ])
      assert.ok(named(name).length, name);
    const furniture = [];
    for (const seat of site.seats) {
      const desk = world.getObjectByName("desk-" + seat.desk);
      assert.ok(desk);
      assert.equal(!!desk.getObjectByName("vacant"), seat.desk > count);
      for (const name of ["chair", "monitor", "keyboard"]) {
        const node = desk.getObjectByName(name);
        const point = coordinates(node);
        furniture.push(point.toArray());
        if (name === "chair")
          assert.ok(point.distanceTo(new Vector3(seat.x, 0, seat.z)) < 1e-8);
      }
    }
    if (footprints.has(limit))
      assert.deepEqual(furniture, footprints.get(limit));
    footprints.set(limit, furniture);
    world.updateMatrixWorld();
    world.traverse((node) =>
      assert.ok(node.matrixWorld.elements.every(Number.isFinite)),
    );
  }
});

test("el visitante ocupa dirección solo arriba, la plaza 9 y la decoración se gestionan por separado", () => {
  const site = officeLayout("piso", 12, 2);
  const style = design({
    plant: false,
    art: false,
    lamp: false,
    rug: false,
    bookshelf: false,
    bouquet: true,
  });
  for (const upper of [false, true]) {
    const { world } = buildOffice(style, "stairs", upper, {
      site,
      staff: [subCEO, ...hires(1)],
    });
    assert.equal(
      world.getObjectsByProperty("name", "vacant").length,
      upper ? 10 : 11,
    );
    assert.equal(
      !!world.getObjectByName("desk-1").getObjectByName("vacant"),
      !upper,
    );
    assert.equal(
      world.getObjectByName("desk-9").getObjectByName("vacant"),
      undefined,
    );
    assert.ok(world.getObjectByName("bouquet"));
    for (const name of ["plant", "art", "lamp", "rug", "bookshelf"])
      assert.equal(world.getObjectByName(name), undefined);
  }
});

test("cafetera, reloj, ascensor y tarjetas siguen las posiciones reales de cada planta", () => {
  for (const limit of [12, 19, 100]) {
    const site = officeLayout("edificio", limit, 1);
    const { world, motion, animate } = buildOffice(design(), "both", false, {
      site,
      staff: [...staff, subCEO],
    });
    const cafe = site.rooms.find((r) => r.id === "break");
    const office = site.rooms.find((r) => r.id === "ceo");
    const from = { x: office.x, z: -4.95 },
      to = { x: office.x + 1.25, z: -2.62 };
    const poses = new Map([
      [1, from],
      [9, to],
      [2, to],
    ]);
    const clock = motion.getObjectByName("clock");
    const stream = motion.getObjectByName("pour");
    const door = motion.getObjectByName("lift-door");
    const closed = coordinates(door).x;
    animate(14.3, true, undefined, 1, poses);
    assert.ok(
      Math.abs(
        coordinates(
          world.getObjectByName("room-break").getObjectByName("coffee"),
        ).x -
          (cafe.x + 2.05),
      ) < 1e-8,
    );
    assert.ok(Math.abs(coordinates(stream).x - (cafe.x + 2.05)) < 1e-8);
    const dispenser = world
      .getObjectByName("room-break")
      .getObjectByName("coffee");
    assert.ok(
      Math.abs(coordinates(stream).z - coordinates(dispenser).z - 0.431) < 1e-8,
    );
    assert.ok(stream.scale.y > 0.1);
    assert.ok(Math.abs(coordinates(clock).x - site.left) < 0.6);
    assert.ok(Math.abs(coordinates(door).x - closed) > 0.8);
    assert.ok(coordinates(world.getObjectByName("stairs")).x > site.right);
    assert.ok(coordinates(world.getObjectByName("lift")).x > site.right);
    const halfway = (id) => {
      const card = motion.getObjectByName("task-" + id);
      assert.ok(card.scale.x > 0.5);
      assert.ok(Math.abs(card.position.x - (from.x + to.x) / 2) < 1e-8);
      assert.ok(Math.abs(card.position.z - (from.z + to.z) / 2) < 1e-8);
    };
    halfway(2);
    animate(2, false, [{ to: 9, progress: 0.5 }], 0, poses);
    halfway(9);
    assert.ok(stream.scale.y < 0.01);
    assert.equal(coordinates(door).x, closed);
    animate(
      3,
      false,
      [{ to: 9, progress: 0.5, sender: to, recipient: to }],
      0,
      poses,
    );
    assert.equal(motion.getObjectByName("task-9").position.x, to.x);
  }
});

test("pulsar al residente en espera abre el despacho sin dar de alta a nadie", () => {
  const { canvas, bubbles, view, point } = cameraFixture(() =>
    assert.fail("No es un puesto numerado"),
  );
  const site = officeLayout("selección", 12);
  let visits = 0;
  view.configure({
    staff: [],
    site,
    onResident: () => visits++,
    selectOnly: true,
  });
  view.location(roomViews(site)[0]);
  assert.deepEqual(view.draw(0, 0, true), []);
  assert.equal(bubbles.size, 0);
  const { x, z } = site.hrSeat;
  const p = point(x, 1.18, z);
  const tap = {
    pointerId: 1,
    clientX: ((1 + p.x) * canvas.clientWidth) / 2,
    clientY: ((1 - p.y) * canvas.clientHeight) / 2,
  };
  canvas.onpointermove(tap);
  assert.equal(canvas.style.cursor, "pointer");
  canvas.onpointerup(tap);
  const secondary = { ...tap, button: 2 };
  canvas.onpointerdown(secondary);
  canvas.onpointerup(secondary);
  canvas.onpointerdown(tap);
  canvas.onpointercancel(tap);
  canvas.onpointerup(tap);
  canvas.onpointerdown(tap);
  canvas.onpointerup({ ...tap, clientY: tap.clientY + 9 });
  assert.equal(visits, 0);
  canvas.onwheel({
    deltaY: 72,
    preventDefault: () => assert.fail("La rueda desplaza la página"),
  });
  canvas.onpointerdown(tap);
  canvas.onpointermove({ ...tap, clientY: tap.clientY + 110 });
  canvas.onpointerup(tap);
  assert.equal(visits, 0);
  view.draw(0, 0, true);
  assert.deepEqual(point(x, 1.18, z), p);
  canvas.onpointerdown(tap);
  canvas.onpointerup(tap);
  assert.equal(visits, 1);
  view.configure({ staff: [], site });
  view.draw(0, 0, true);
  canvas.onpointerdown(tap);
  canvas.onpointerup(tap);
  assert.equal(visits, 1);
});

test("la cámara, selección y accesos siguen el plano completo con cualquier ocupación", () => {
  let selected;
  const { canvas, bubbles, view, point, current } = cameraFixture(
    (person) => (selected = person),
  );
  const framesByLimit = new Map();
  for (const [count, limit] of [
    [5, 12],
    [12, 12],
    [5, 19],
    [5, 55],
    [5, 100],
    [100, 100],
  ]) {
    const site = officeLayout("oficina", limit);
    const people = crew(count);
    const [all, ...zones] = roomViews(site);
    view.configure({ staff: people, site, mode: "both" });
    view.location(all);
    for (const [width, height] of [
      [1440, 900],
      [390, 844],
      [320, 568],
      [568, 320],
    ]) {
      canvas.clientWidth = width;
      canvas.clientHeight = height;
      const poses = view.draw(53, 0, true);
      assert.equal(bubbles.size, count);
      assert.equal(poses.length, count);
      for (const [i, p] of people.entries()) {
        const { x, z, angle } = seatFor(site, p);
        assert.deepEqual(
          [poses[i].x, poses[i].z, poses[i].angle],
          [x, z, angle],
        );
      }
      const { camera } = current();
      const key = [limit, width].join("-");
      const frame = [...camera.position.toArray(), camera.right];
      if (framesByLimit.has(key))
        assert.deepEqual(frame, framesByLimit.get(key));
      framesByLimit.set(key, frame);
      for (const x of [site.left, site.right + 6])
        for (const z of [site.back, site.front])
          for (const y of [-3.2, 5.2]) {
            const p = point(x, y, z);
            assert.ok(
              Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1,
              JSON.stringify(p),
            );
          }
    }
    canvas.clientWidth = 1180;
    canvas.clientHeight = 760;
    view.draw(1, 0, true);
    const screen = (x, y, z) => {
      const p = point(x, y, z);
      return [
        ((p.x + 1) * canvas.clientWidth) / 2,
        ((1 - p.y) * canvas.clientHeight) / 2,
      ];
    };
    assert.equal(
      view.atConnection(...screen(site.right + 4.48, 1.3, -1.46)),
      true,
    );
    assert.equal(view.atConnection(...screen(site.right - 4, 0, -3.85)), false);
    for (const zone of zones) {
      view.location(zone);
      view.draw(1, 0, true);
      assert.ok(Math.abs(point(zone.x, 1.28, zone.z).x) < 1e-7);
    }
    const last = people.at(-1),
      seat = seatFor(site, last);
    view.location(all, last);
    view.draw(1, 0, true);
    const [clientX, clientY] = screen(seat.x, 1.18, seat.z);
    const tap = { pointerId: 1, clientX, clientY };
    canvas.onpointerdown(tap);
    canvas.onpointerup(tap);
    assert.equal(selected, last);
  }
  const site = officeLayout("otra", 12);
  const visitor = {
    x: site.right + 2.22,
    z: -2.72,
    y: 1.75,
    angle: 0,
    sit: 0,
    action: "walk",
    place: "stairs",
  };
  view.configure({
    staff: [subCEO],
    site,
    mode: "stairs",
    upper: true,
    sample: () => visitor,
  });
  view.location(rooms[0], subCEO);
  assert.equal(view.draw(1, 0, true)[0], visitor);
  assert.ok(Math.abs(point(visitor.x, visitor.y + 1.18, visitor.z).x) < 1e-8);
});

test("los remates del parquet no exceden el perímetro al crecer en profundidad", () => {
  for (const n of [12, 19, 55, 100]) {
    const site = officeLayout("taller", n);
    const { world } = buildOffice(design(), null, false, { site });
    const { min, max } = new Box3().setFromObject(
      world.getObjectByName("floor"),
    );
    for (const [actual, expected] of [
      [min.x, site.left],
      [max.x, site.right],
      [min.z, site.back],
      [max.z, site.front],
    ])
      assert.ok(Math.abs(actual - expected) < 1e-5, actual + " vs " + expected);
  }
});

test("se ven los respaldos por encima de las separaciones interiores desde la cámara general", () => {
  for (const n of [19, 100]) {
    const site = officeLayout("taller", n);
    const { world } = buildOffice(design(), null, false, { site });
    world.updateMatrixWorld();
    for (const aisle of site.aisles.slice(1)) {
      const interiors = site.rooms
        .filter((r) => r.kind === "meeting" && r.aisle === aisle)
        .map((r) => world.getObjectByName("room-" + r.id));
      for (const seat of site.seats.filter(
        (s) => s.z < aisle && s.z > aisle - 10,
      )) {
        const line = new Raycaster(
          new Vector3(seat.x, 0.65, seat.z),
          new Vector3(
            Math.sin(0.317),
            Math.tan(0.568),
            Math.cos(0.317),
          ).normalize(),
          0,
          6,
        );
        assert.equal(
          line.intersectObjects(interiors).length,
          0,
          "puesto " + seat.desk,
        );
      }
    }
  }
});

test("la forma de las mesas y los colores siguen el editor también sobre un proyecto", () => {
  for (const sun of ["square", "rectangle", "circle"]) {
    const site = officeLayout("estudio");
    const style = {
      ...design({ sun, wood: "#bb2266", wall: "#276234", sunChair: "#457644" }),
      project: { theme: "iris" },
    };
    const { world } = buildOffice(style, null, false, { site, staff });
    const top = world.getObjectByName("sun-top");
    assert.ok(top);
    assert.equal(top.material.color.getHex(), 0xbb2266);
    assert.equal(
      top.geometry.type,
      sun === "circle" ? "CylinderGeometry" : "BoxGeometry",
    );
    assert.equal(top.scale.x === top.scale.z, sun !== "rectangle");
    assert.ok(world.getObjectByName("moon-top"));
    const colors = new Set();
    world.traverse((node) => {
      if (node.isMesh) colors.add(node.material.color.getHex());
    });
    for (const color of [0x276234, 0x457644, 0x715391])
      assert.ok(colors.has(color));
  }
});

test("una visita no reemplaza al titular de la mesa nueve y un aforo erróneo conserva la escena anterior", () => {
  const { view, bubbles } = cameraFixture();
  const site = officeLayout("central");
  view.configure({ site, staff: [...crew(9), subCEO] });
  const poses = view.draw(14, 0, true);
  assert.equal(poses[8].x, site.seats[8].x);
  assert.equal(poses[9].place, "ceo");
  assert.notEqual(poses[9].x, site.seats[0].x);
  assert.throws(() => view.configure({ site, staff: crew(13) }), /AGENT_LIMIT/);
  assert.throws(
    () => view.configure({ site, staff: crew(13), sample: () => poses[0] }),
    /AGENT_LIMIT/,
  );
  assert.equal(bubbles.size, 10);
  view.configure({ site, staff: [subCEO], upper: true });
  assert.equal(view.draw(14, 0, true)[0].x, site.seats[0].x);
  view.configure({ site });
  assert.deepEqual(view.draw(14, 0, true), []);
  assert.equal(bubbles.size, 0);
});

test("en móvil tocar una silla libre no selecciona a su vecino", () => {
  let selected;
  const { canvas, view, point } = cameraFixture(
    (person) => (selected = person),
  );
  const site = officeLayout("oficina", 100);
  canvas.clientWidth = 390;
  canvas.clientHeight = 844;
  const people = crew(5);
  view.configure({ site, staff: people, mode: "both" });
  view.draw(1, 0, true);
  for (const seat of site.seats) {
    selected = undefined;
    const person = people[seat.desk - 1];
    const p = point(seat.x, person ? 1.18 : 0.6, seat.z);
    const tap = {
      pointerId: 1,
      clientX: (p.x + 1) * 195,
      clientY: (1 - p.y) * 422,
    };
    canvas.onpointerdown(tap);
    canvas.onpointerup(tap);
    assert.equal(selected, person, "puesto " + seat.desk);
  }
});

test("la iluminación incluye las tres bandas, el rellano superior y los cantos junto al acceso", () => {
  const { view, current } = cameraFixture();
  const site = officeLayout("galería", 100);
  for (const [mode, upper] of [
    [null, false],
    ["both", true],
    ["stairs", false],
    ["lift", false],
  ]) {
    view.configure({ site, staff: crew(5), mode, upper });
    view.draw(1, 0, true);
    const { scene } = current();
    scene.updateMatrixWorld();
    const sun = scene.children.find(
      (n) => n.isDirectionalLight && n.castShadow,
    );
    sun.shadow.updateMatrices(sun);
    for (const x of [
      site.left,
      site.right + (mode === "both" ? 6 : mode ? 3.6 : 0),
    ])
      for (const y of [upper ? -3.2 : -0.8, 5.2])
        for (const z of [site.back, ...site.aisles, site.front]) {
          const p = new Vector3(x, y, z).project(sun.shadow.camera);
          assert.ok(
            Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) < 1,
            JSON.stringify(p),
          );
        }
    const { world } = buildOffice(design(), mode, upper, { site });
    const edge = world.getObjectByName("floor");
    edge.updateMatrixWorld();
    for (const x of [site.left + 0.08, site.right - 0.08]) {
      for (const z of [-3, 0, 3, ...site.aisles.slice(1), site.front - 0.4]) {
        const ray = new Raycaster(
          new Vector3(x, 0.5, z),
          new Vector3(0, -1, 0),
          0,
          0.46,
        );
        const open = !!mode && x > 0 && z === 0;
        assert.equal(
          ray.intersectObject(edge).length > 0,
          !open,
          JSON.stringify({ mode, x, z }),
        );
      }
    }
  }
});
