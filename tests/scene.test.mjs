import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (file) =>
  readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("la oficina ofrece zonas, equipo y control de la simulación sin perder el encargo", () => {
  const page = source("src/view/index.html");
  for (const id of [
    "studio",
    "team-menu",
    "rooms",
    "tempo",
    "pause",
    "project",
    "flow",
  ]) {
    assert.ok(page.includes('id="' + id + '"'), "Falta " + id);
  }
  assert.match(page, /default-src 'none'/);
  assert.doesNotMatch(page, /https?:\/\//);
});

test("la dirección recibe a los dos líderes y cada equipo se reúne antes de trabajar", async () => {
  const { staff, sample, period } = await import("../src/view/day.mjs");
  const leaders = staff.filter((p) => p.role === "leader");
  assert.equal(leaders.length, 2);
  assert.equal(new Set(leaders.map((p) => p.room)).size, 2);
  for (const leader of leaders) {
    const team = staff.filter((p) => p.room === leader.room);
    assert.ok(team.length >= 3);
    const allAt = (people, place, t) =>
      people.every((person) => sample(person, t).place === place);
    const seconds = Array.from({ length: period }, (_, i) => i);
    const ceo = seconds.find(
      (t) =>
        allAt([staff[0], ...leaders], "ceo", t) && sample(staff[0], t).emoji,
    );
    const assign = seconds.find(
      (t) => t > ceo && allAt(team, leader.room, t) && sample(leader, t).emoji,
    );
    assert.ok(seconds.some((t) => t > assign && allAt(team, "desks", t)));
  }
});

test("trayectos continuos, sin cruzar los tabiques, con café y conversación durante el descanso", async () => {
  const { staff, sample, period, rooms } = await import("../src/view/day.mjs");
  assert.equal(rooms.length, 6);
  assert.equal(new Set(staff.map((p) => p.id)).size, staff.length);
  for (const person of staff) {
    let prev = sample(person, 0);
    let walking = false,
      coffee = false,
      chatting = false;
    for (let i = 1; i <= period * 20; i++) {
      const frame = sample(person, i / 20);
      assert.ok(
        Math.hypot(frame.x - prev.x, frame.z - prev.z) <= 0.151,
        person.name + " " + i / 20,
      );
      if (frame.z < -1.6) assert.ok(Math.abs(Math.abs(frame.x) - 3.8) > 0.35);
      if (Math.abs(frame.z + 1.6) < 0.2)
        assert.ok(Math.abs(frame.x - Math.round(frame.x / 7.6) * 7.6) < 1.45);
      if (frame.place === "walk") walking = true;
      if (frame.place === "break" && frame.emoji) chatting = true;
      if (frame.action === "coffee") coffee = true;
      prev = frame;
    }
    assert.deepEqual(prev, sample(person, 0));
    if (person.role !== "ceo") {
      assert.ok(walking, person.name);
      assert.ok(chatting, person.name);
      assert.ok(coffee, person.name);
    }
  }
});

test("las figuras, muebles y escenarios son geometría 3D local animable", async () => {
  const { buildOffice } = await import("../src/view/model.mjs");
  const { staff, sample } = await import("../src/view/day.mjs");
  const { createPerson } = await import("../src/view/people.mjs");
  const { world, animate } = buildOffice();
  assert.ok(world.isGroup);
  for (const object of [
    "coffee",
    "window",
    "monitor",
    "bookshelf",
    "keyboard",
    "plant",
    "sofa",
    "cabinet",
  ])
    assert.ok(world.getObjectByName(object), object);
  for (const person of staff) {
    const puppet = createPerson(person);
    world.add(puppet.root);
    for (let t = 0; t < 100; t += 0.25) puppet.pose(sample(person, t), t);
  }
  animate(1, true);
  animate(8, false);
  world.updateMatrixWorld();
  world.traverse((node) =>
    assert.ok(node.matrixWorld.elements.every(Number.isFinite)),
  );
});

test("la demo local solo expone sus recursos de interfaz y los módulos del motor", async () => {
  const { asset } = await import("../examples/office.mjs");
  for (const path of [
    "/",
    "/day.mjs",
    "/studio.css",
    "/node_modules/three/build/three.module.js",
  ])
    assert.ok(asset(path), path);
  for (const path of [
    "/.env",
    "/../.env",
    "/package.json",
    "/src/access.ts",
    "/node_modules/three/package.json",
    "/%2e%2e/README.md",
    "/constructor",
  ])
    assert.equal(asset(path), undefined);
});

test("una sola persona usa la cafetera y los paseos respetan el mobiliario y a los demás", async () => {
  const { staff, sample, period } = await import("../src/view/day.mjs");
  for (let i = 0; i < period * 25; i++) {
    const t = i / 25;
    const people = staff.map((p) => sample(p, t));
    assert.ok(people.filter((p) => p.action === "coffee").length <= 1);
    for (const [j, { x, z, action }] of people.entries()) {
      const context = staff[j].name + " " + t;
      if (action === "walk") {
        assert.ok(x < 7.98 || z < 0.21 || z > 1.45, context + " encimera");
        assert.ok(
          x < 4.2 ||
            x > 7.72 ||
            z < 1.38 ||
            z > 3.1 ||
            Math.abs(x - 6.25) < 0.38,
          context + " sofá",
        );
        assert.ok(
          Math.hypot((x - 6.25) / 1.21, (z - 4.47) / 1.01) > 1,
          context + " mesa",
        );
      }
      for (const other of people.slice(j + 1)) {
        assert.ok(
          Math.hypot(x - other.x, z - other.z) > 0.78,
          context + " cruce",
        );
      }
    }
  }
});

test("el reparto visual va de dirección a cada líder y de cada líder a su propio equipo", async () => {
  const { handoffs, sample, staff, chapters } = await import(
    "../src/view/day.mjs"
  );
  const { buildOffice } = await import("../src/view/model.mjs");
  const { batch } = await import("../src/view/shapes.mjs");
  assert.deepEqual(
    chapters.map((c) => c.room),
    ["ceo", "sun", "moon", "desks", "break"],
  );
  const { motion, animate } = buildOffice();
  const live = batch(motion);
  const owners = new Set();
  for (const { from, to, at } of handoffs) {
    const sender = staff[from - 1],
      receiver = staff[to - 1];
    assert.equal(sender.role, receiver.role === "leader" ? "ceo" : "leader");
    assert.equal(sample(receiver, at).place, sample(sender, at + 1.25).place);
    if (sender.role === "leader") assert.equal(sender.room, receiver.room);
    animate(at + 0.6, false);
    live.update();
    const card = motion.getObjectByName("task-" + to);
    assert.ok(card.scale.x > 0.5);
    assert.ok(card.position.y > 1.3);
    owners.add(to);
  }
  assert.deepEqual([...owners].sort(), [2, 3, 4, 6, 7, 8]);
  for (const shape of live.result.children)
    assert.ok(shape.instanceMatrix.array.every(Number.isFinite));
});

test("el encuadre deja espacio para los controles y permite acercarse en vertical", async () => {
  const { cameraFrame } = await import("../src/view/stage.mjs");
  const { rooms } = await import("../src/view/day.mjs");
  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
    [844, 390],
  ]) {
    const general = cameraFrame(width, height, rooms[0], 1);
    assert.ok(general.scale > 0 && general.scale * 26 < width);
    assert.ok(cameraFrame(width, height, rooms[1], 1).scale > general.scale);
    assert.equal(
      cameraFrame(width, height, rooms[0], 2).scale,
      general.scale * 2,
    );
  }
});

test("al salir de la cafetera cada agente lleva la taza hasta su asiento", async () => {
  const { staff, sample, period } = await import("../src/view/day.mjs");
  for (const person of staff.slice(1)) {
    let coffee = false;
    for (let i = 0; i < period * 10; i++) {
      const frame = sample(person, i / 10);
      if (frame.action === "coffee") coffee = true;
      if (coffee && frame.action === "walk")
        assert.ok(frame.carry, person.name);
      if (coffee && frame.action === "sip") coffee = false;
      if (frame.place === "desks") assert.ok(!frame.carry);
    }
    assert.ok(!coffee);
  }
});

test("una cámara quieta reutiliza el fondo y al dejar de seguir se conserva el aumento", async () => {
  const { stage } = await import("../src/view/stage.mjs");
  const { rooms, staff } = await import("../src/view/day.mjs");
  const canvas = {
    clientWidth: 390,
    clientHeight: 844,
    classList: { toggle() {} },
    style: {},
    setPointerCapture() {},
  };
  const bubbles = [];
  const speeches = {
    ownerDocument: { createElement: () => ({ style: {} }) },
    append(b) {
      bubbles.push(b);
    },
  };
  let background = 0,
    target = null,
    scale,
    following = false,
    selected;
  const renderer = {
    shadowMap: {},
    setDrawingBufferSize(w, h) {
      canvas.width = w;
      canvas.height = h;
    },
    setRenderTarget(next) {
      target = next;
    },
    render(scene, camera) {
      assert.ok(scene.isScene);
      if (target) background++;
      scale = canvas.width / (camera.right - camera.left);
    },
  };
  const view = stage(
    canvas,
    speeches,
    (p) => {
      selected = p;
    },
    () => {
      following = false;
    },
    renderer,
  );
  view.draw(14, 0, true);
  assert.equal(background, 1);
  assert.equal(bubbles.length, staff.length);
  assert.ok(bubbles.some((b) => !b.hidden));
  view.invalidate();
  view.draw(14.5, 0.1, false);
  assert.equal(background, 1);
  view.location(rooms[0], staff[0]);
  following = true;
  view.magnify(4);
  view.draw(15, 0, true);
  const close = scale;
  const down = { clientX: 192, clientY: 374, pointerId: 1 };
  canvas.onpointerdown(down);
  canvas.onpointerup(down);
  assert.equal(selected, staff[0]);
  selected = null;
  canvas.getBoundingClientRect = () => ({
    left: 356,
    top: -82,
    width: 195,
    height: 422,
  });
  const click = { clientX: 452, clientY: 105, pointerId: 1 };
  canvas.onpointermove(click);
  assert.equal(canvas.style.cursor, "pointer");
  canvas.onpointerdown(click);
  canvas.onpointerup(click);
  assert.equal(selected, staff[0]);
  canvas.onpointerdown(down);
  canvas.onpointermove({ ...down, clientX: 164 });
  canvas.onpointerup(down);
  view.draw(15, 0, true);
  assert.ok(!following);
  assert.ok(Math.abs(scale - close) < 0.01);
  view.magnify(1.3);
  view.draw(15, 0, true);
  assert.ok(scale >= close, "acercar nunca debe alejar la cámara");
  canvas.onwheel({ preventDefault() {}, deltaY: 100 });
  view.draw(15, 0.1, false);
  assert.ok(scale < close);
  canvas.onpointerdown(down);
  canvas.onpointerdown({ ...down, pointerId: 2, clientX: 210 });
  canvas.onpointermove({ ...down, pointerId: 2, clientX: 227 });
  canvas.onpointercancel(down);
  canvas.onpointercancel({ pointerId: 2 });
  view.draw(15, 0.1, true);
  assert.ok(scale > close);
  assert.ok(background > 1);
});
