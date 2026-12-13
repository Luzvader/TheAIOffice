import test from "node:test";
import assert from "node:assert/strict";
import { officeLayout, seatFor } from "../src/view/site.mjs";
import { day, handoffs, period, staff } from "../src/view/day.mjs";
import { activity } from "../src/view/activity.mjs";
import { visit, liftX, stairX, rise } from "../src/view/visit.mjs";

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
    checkLandings(trip, 2);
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
test("el escenario actualiza encuadre, actores y fondo tras cambiar de planta sin dejar bocadillos antiguos", async () => {
  const { stage } = await import("../src/view/stage.mjs");
  const { subCEO, visit } = await import("../src/view/visit.mjs");
  const { design } = await import("../src/view/layout.mjs");
  const canvas = {
    clientWidth: 960,
    clientHeight: 800,
    classList: { toggle() {} },
    style: {},
  };
  const bubbles = new Set();
  const speeches = {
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
  };
  let size = 0;
  const view = stage(
    canvas,
    speeches,
    () => {},
    () => {},
    {
      shadowMap: {},
      setDrawingBufferSize() {},
      setRenderTarget() {},
      render(scene, camera) {
        scene.updateMatrixWorld();
        size = camera.right;
      },
    },
  );
  assert.equal(bubbles.size, 0, "el montaje espera a recibir el reparto");
  view.draw(0, 0, true);
  const previous = size;
  const trip = visit(1, "both");
  view.configure({
    style: design(),
    mode: "both",
    staff: [subCEO],
    sample: (_, t) => trip.at(t),
    cards: () => [],
  });
  assert.deepEqual(view.draw(0, 0, true), [trip.at(0)]);
  assert.equal(bubbles.size, 1);
  assert.ok(size > previous);
  assert.ok(view.atConnection(820, 430));
  canvas.getBoundingClientRect = () => ({
    left: 200,
    top: -50,
    width: 480,
    height: 400,
  });
  assert.ok(view.atConnection(610, 165));
  assert.equal(view.atConnection(820, 430), false);
  view.configure({ style: design(), staff: [] });
  view.draw(0, 0, true);
  assert.equal(bubbles.size, 0);
});
test("el inicio distingue el ejemplo y la sesión y permite elegir planta, conexión y formas de equipo", async () => {
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(
    new URL("../src/view/index.html", import.meta.url),
    "utf8",
  );
  for (const id of [
    "office-toggle",
    "floors",
    "connection-type",
    "sun-shape",
    "moon-shape",
    "run-link",
    "advance",
    "delegate",
  ])
    assert.ok(html.includes('id="' + id + '"'), id);
  assert.match(html, /connect-src 'self'/);
  assert.doesNotMatch(html, /unsafe-inline|unsafe-eval/);
});
test("un cambio de sesión o el vencimiento de la planta no reanuda visitas", async () => {
  const { delegations, watchFloors } = await import("../src/view/link.mjs");
  const check = delegations("portal");
  const board = {
    project: "portal",
    user: "a",
    floors: [
      { number: 0, items: [] },
      { number: 1, items: [] },
    ],
  };
  check(board);
  board.user = "b";
  board.floors[1].items = [{ id: "one", objective: true, state: "pending" }];
  assert.deepEqual(check(board).visits, []);
  board.floors[1].expired = true;
  assert.deepEqual(check(board).levels, [0]);
  const observed = [];
  let next;
  const stop = watchFloors(
    "portal",
    (value) => observed.push(value),
    async (url) => {
      assert.equal(url, "/projects/portal/floors");
      return {
        ok: true,
        headers: { get: () => (observed.length ? "new" : "first") },
        json: async () => board,
      };
    },
    (callback) => {
      next = callback;
    },
  );
  await new Promise((resolve) => setImmediate(resolve));
  await next();
  assert.deepEqual(observed, [{ levels: [0], visits: [] }, null]);
  stop();
});
test("el flujo no admite puestos y versiones fuera del contrato de publicación", async () => {
  const { subscribe } = await import("../src/view/link.mjs");
  for (const data of [
    [{ ...snapshot("draft")[0], desk: 101 }],
    [{ ...snapshot("draft")[0], version: 2147483648 }],
    Array(101).fill(snapshot("draft")[0]),
  ]) {
    let source, result;
    subscribe(
      "/local/events",
      (r) => {
        result = r;
      },
      class {
        constructor() {
          source = this;
        }
        close() {}
      },
    );
    source.onmessage({ data: JSON.stringify(data) });
    assert.equal(result, null);
  }
});
test("dos líderes aprovechan ambos grupos y una planificación simultánea empieza en Dirección", async () => {
  const { cast, activity } = await import("../src/view/activity.mjs");
  const group = [
    "ceo",
    "leader",
    "leader",
    "specialist",
    "specialist",
    "specialist",
    "specialist",
  ].map((role, i) => ({ desk: i + 1, state: "planned", role, version: 2 }));
  const people = cast(group);
  assert.equal(people.filter((p) => p.id).length, 7);
  const scene = activity();
  scene.update(cast(group.map((p) => ({ ...p, state: "draft" }))));
  scene.update(people);
  const recipients = new Set();
  for (let i = 0; i < 1300; i++) {
    scene.step(0.04);
    for (const { to } of scene.cards) recipients.add(to);
  }
  assert.deepEqual([...recipients].sort(), [2, 3, 4, 6, 7, 8]);
});
function studioDOM(t, contexts = []) {
  let focused;
  class Element {
    children = [];
    value = "";
    hidden = false;
    showModal() {
      this.open = true;
    }
    close() {
      this.open = false;
    }
    get firstElementChild() {
      return this.children[0];
    }
    textContent = "";
    dataset = {};
    style = {};
    classList = { add() {}, toggle() {}, remove() {} };
    setAttribute() {}
    addEventListener(name, fn) {
      this["on" + name] = fn;
    }
    replaceChildren(...items) {
      this.children = items;
    }
    append(...items) {
      this.children.push(...items);
    }
    add(item) {
      this.children.push(item);
    }
    querySelector() {
      return new Element();
    }
    focus() {
      if (!this.disabled && !this.hidden) focused = this;
    }
    click() {
      if (!this.disabled) this.onclick();
    }
    getContext(type) {
      contexts.push(type);
      return null;
    }
  }
  const elements = new Map();
  function get(id) {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  }
  let source, frame;
  const globals = {
    matchMedia: () => ({ matches: false }),
    Option: Element,
    window: new EventTarget(),
    EventSource: class {
      constructor(path) {
        this.path = path;
        source = this;
      }
      close() {
        this.closed = true;
      }
    },
    requestAnimationFrame: (fn) => {
      frame = fn;
    },
    cancelAnimationFrame() {},
    location: {
      protocol: "http:",
      hash: "#project=example&run=49352346-c810-4e27-acbf-149e65a5d19c",
    },
    document: Object.assign(new EventTarget(), {
      getElementById: get,
      querySelectorAll: () => [],
      createElementNS: () => new Element(),
      createElement: () => new Element(),
    }),
  };
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else delete globalThis[name];
    });
  }
  return {
    get,
    adapters: { mountAudio: () => ({ update() {}, dispose() {} }) },
    focused: () => focused,
    stream: () => source,
    tick: () => frame(100),
  };
}
async function textStudio(t) {
  const { studio } = await import("../src/view/studio.mjs");
  const errors = t.mock.method(console, "error", () => {});
  const contexts = [];
  const { get, stream, focused } = studioDOM(t, contexts);
  const calls = [];
  const adapters = {
    mountAudio: () => ({ update: (state) => calls.push(state), dispose() {} }),
  };
  const labels = { draft: "Borrador", running: "En curso" };
  await studio({}, labels, adapters);
  assert.equal(stream(), undefined);
  location.protocol = "https:";
  await studio({}, labels, adapters);
  const source = stream();
  const roles = ["ceo", "leader", ...Array(5).fill("specialist")];
  const emit = (state, version) =>
    source.onmessage({
      data: JSON.stringify(
        roles.map((role, i) => ({ desk: i + 1, state, role, version })),
      ),
    });
  emit("draft", 1);
  return { get, emit, source, focused, calls, errors, contexts };
}
test("sin WebGL se actualizan también los puestos de la ampliación y un enlace HTTP no abre una sesión", async (t) => {
  const { get, emit, source, calls, errors, contexts } = await textStudio(t);
  assert.match(
    get("members").children.at(-1).children[1].children[0].textContent,
    /Borrador/,
  );
  emit("running", 2);
  assert.match(
    get("members").children.at(-1).children[1].children[0].textContent,
    /En curso/,
  );
  source.onerror();
  assert.ok(source.closed);
  assert.equal(calls.at(-1)?.active, false);
  assert.equal(
    calls.some((state) => state.active),
    false,
  );
  assert.equal(get("members").children.length, 0);
  assert.equal(get("live").textContent, "Sin conexión");
  assert.equal(errors.mock.callCount(), 0);
  assert.deepEqual(contexts, ["webgl2", "webgl2"]);
});
test("sin WebGL, dejar de seguir y Escape devuelven el foco al miembro sin cerrar la lista", async (t) => {
  const { get, focused } = await textStudio(t);
  const member = get("members").children[2];
  const escape = () => get("studio").onkeydown({ key: "Escape" });
  get("office-menu").hidden = true;
  get("close-team").onclick = () => assert.fail("la lista es permanente");
  for (const exit of [() => get("unfollow").click(), escape]) {
    member.focus();
    member.click();
    assert.equal(focused(), get("unfollow"));
    exit();
    assert.equal(get("following").hidden, true);
    assert.equal(get("team-menu").hidden, false);
    assert.equal(focused(), member);
    escape();
    assert.equal(focused(), member);
  }
  member.click();
  get("office-menu").hidden = false;
  escape();
  assert.equal(get("office-menu").hidden, true);
  assert.equal(get("following").hidden, false);
  assert.equal(focused(), get("office-toggle"));
});
test("la lista de la oficina comparte selección y evidencia del encargo, incluso al cambiar y perder acceso sin WebGL", async (t) => {
  const { studio } = await import("../src/view/studio.mjs");
  const { createOfficePlan } = await import("../src/floor-plan.ts");
  t.after(() => window.dispatchEvent(new Event("pagehide")));
  const { get, stream: source, adapters } = studioDOM(t);
  const changes = [];
  adapters.mountAudio = () => ({
    update: (state) => changes.push(state),
    dispose() {},
  });
  location.protocol = "https:";
  location.pathname = "/studio";
  location.hash = "";
  const office = createOfficePlan("norte", "web", crypto.randomUUID());
  const reports = ["Alta", "Baja"].map((summary, i) => ({
    officeId: office.id,
    summary,
    state: "review",
    correlationId: crypto.randomUUID(),
    evidence: [{ agentId: office.agents[2].id, result: "Evidencia " + i }],
  }));
  t.mock.method(globalThis, "fetch", async (path) =>
    Response.json(
      path === "/session"
        ? { csrf: "a".repeat(43) }
        : path.endsWith("access")
          ? { canEdit: false }
          : path.endsWith("tasks")
            ? { tasks: reports }
            : office,
    ),
  );
  await studio(null, { review: "En revisión", running: "En curso" }, adapters);
  get("gate-project").value = "web";
  get("gate-form").onsubmit({ preventDefault() {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(get("project-gate").open, false);
  assert.equal(get("profile-editor").hidden, true);
  assert.equal(get("members").children.length, 5);
  assert.equal(get("rooms").children.length, 8);
  assert.ok(get("rooms").children.some((b) => b.dataset.room === "hr"));
  const beforeHide = source();
  changes.length = 0;
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  const resetOnHide = changes.some((state) => !state.active && state.reset);
  assert.ok(beforeHide.closed);
  assert.equal(get("members").children.length, 0);
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(get("studio").hidden, true);
  assert.ok(changes.every((state) => !state.active));
  await new Promise((resolve) => setImmediate(resolve));
  const first = source();
  assert.notEqual(first, beforeHide);
  const emit = (channel, state) =>
    channel.onmessage({
      data: JSON.stringify(
        office.agents.map(({ desk, role }) => ({
          desk,
          role,
          state,
          version: 1,
        })),
      ),
    });
  emit(first, "review");
  get("members").children[2].onclick();
  assert.equal(get("task").textContent, "En revisión");
  assert.equal(get("who").textContent, office.agents[2].name + " · Diseño");
  assert.equal(get("evidence").textContent, "Evidencia 0");
  assert.equal(get("edit-desk").hidden, true);
  get("office-toggle").onclick();
  get("choose-task").value = reports[1].correlationId;
  get("choose-task").onchange();
  assert.ok(first.closed);
  emit(first, "review");
  assert.doesNotMatch(get("task").textContent, /En revisión/);
  emit(source(), "running");
  assert.equal(get("task").textContent, "En curso");
  assert.equal(get("evidence").textContent, "Evidencia 1");
  get("close-office").onclick();
  get("unfollow").onclick();
  assert.equal(get("following").hidden, true);
  get("members").children[2].onclick();
  source().onerror();
  assert.ok(resetOnHide);
  assert.equal(get("gate-project").value, "");
  assert.equal(get("project-gate").open, true);
  assert.equal(get("members").children.length, 0);
  assert.equal(get("choose-task").children.length, 0);
  assert.equal(get("who").textContent, "");
  assert.equal(get("evidence").textContent, "");
  assert.equal(get("view").hidden, true);
});
test("el ejemplo local comparte las acciones entre pestañas y solo permite cambios desde su origen", async () => {
  const { localEvents } = await import("../examples/office-run.mjs");
  const origin = "http://127.0.0.1:4173";
  const handler = localEvents(origin);
  function call(url, method = "GET", headers = {}) {
    const res = {
      messages: [],
      setHeader() {},
      writeHead(status) {
        this.status = status;
        return this;
      },
      write(text) {
        this.messages.push(JSON.parse(text.slice(6)));
        return true;
      },
      end() {},
      on(_, close) {
        this.close = close;
      },
    };
    handler({ url, method, headers }, res);
    return res;
  }
  const a = call("/local/events"),
    b = call("/local/events");
  const headers = { origin, "x-office-example": "1" };
  assert.equal(call("/local/meet", "POST", { origin }).status, 404);
  assert.equal(
    call("/local/meet", "POST", { ...headers, origin: "https://other.invalid" })
      .status,
    404,
  );
  assert.equal(call("/local/reset", "POST", headers).status, 409);
  assert.equal(a.messages.length, 1);
  for (const command of ["meet", "assign", "work", "review", "finish", "reset"])
    assert.equal(call("/local/" + command, "POST", headers).status, 204);
  assert.deepEqual(a.messages, b.messages);
  assert.equal(a.messages[3][2].state, "running");
  assert.deepEqual(a.messages.at(-2), []);
  assert.deepEqual(a.messages.at(-1), a.messages[0]);
  b.close();
  call("/local/meet", "POST", headers);
  assert.equal(a.messages.length, b.messages.length + 1);
});

test("RRHH conserva puesto y título al recuperar el flujo, incluso sin silla libre", async () => {
  const { cast } = await import("../src/view/activity.mjs");
  const { subscribe } = await import("../src/view/link.mjs");
  const hire = { desk: 6, role: "hr", state: "running", version: 3 };
  const roles = ["ceo", "leader", "specialist", "specialist", "auditor"];
  const team = roles.map((role, i) => ({
    desk: i + 1,
    role,
    state: "planned",
    version: 2,
  }));
  const [person] = cast([hire]);
  assert.equal(person.title, "RRHH");
  let source, members;
  const connect = () =>
    subscribe(
      "/events",
      (rows) => {
        members = cast(rows ?? []);
      },
      class {
        constructor() {
          source = this;
        }
        close() {}
      },
    );
  const emit = (rows) => source.onmessage({ data: JSON.stringify(rows) });
  connect();
  emit([...team, hire]);
  const selected = members.find((p) => p.desk === hire.desk);
  assert.ok(selected.id);
  assert.equal(selected.title, "RRHH");
  source.onerror();
  assert.deepEqual(members, []);
  const stop = connect();
  emit([{ ...hire, state: "review", version: 4 }, ...team]);
  assert.deepEqual(members.at(-1), {
    ...selected,
    state: "review",
    version: 4,
  });
  emit([...team, hire, ...[7, 8].map((desk) => ({ ...hire, desk }))]);
  assert.equal(members.at(-1).title, "RRHH");
  assert.ok(members.at(-1).id >= 10);
  stop();
});

test("volver al recorrido desde Portal también reinicia cuando la URL ya lleva #tour", async (t) => {
  const { studio } = await import("../src/view/studio.mjs");
  const { get, adapters } = studioDOM(t);
  location.hash = "#tour";
  location.hostname = "127.0.0.1";
  location.reload = t.mock.fn();
  get("view").getContext = () => ({});
  adapters.stage = () => ({
    configure() {},
    location() {},
    draw() {},
    invalidate() {},
  });
  const project = {
    online: () => true,
    snapshot: () =>
      snapshot("planned", "running", "planned", "planned", "draft"),
  };
  await studio(project, {}, adapters);
  assert.equal(get("tour").hidden, true);
  get("to-project").click();
  get("back").click();
  assert.equal(get("tour").hidden, false);
  assert.equal(get("next-scene").hidden, true);
  get("tour").click();
  assert.equal(location.reload.mock.callCount(), 1);
});

test("una sola mezcla sigue las poses dibujadas y exige una planta confirmada", async (t) => {
  const { studio } = await import("../src/view/studio.mjs");
  const { get, stream, tick } = studioDOM(t);
  location.protocol = "https:";
  get("view").getContext = () => ({});
  location.hash += "&floors=1";
  let poll,
    session = "one",
    levels = [0];
  t.mock.method(globalThis, "setTimeout", (fn) => {
    poll = fn;
  });
  t.mock.method(globalThis, "fetch", async () => ({
    ok: true,
    headers: { get: () => session },
    json: async () => ({
      project: "example",
      user: "leo",
      floors: levels.map((number) => ({ number, items: [] })),
    }),
  }));
  let inspect,
    disposed = false,
    draw,
    staff;
  const calls = [];
  const adapters = {
    stage: () => ({
      configure(options) {
        staff = options.staff;
      },
      location() {},
      invalidate() {},
      draw() {
        return draw;
      },
    }),
    mountAudio(root, read) {
      assert.equal(root, get("studio"));
      assert.equal(inspect, undefined);
      inspect = read;
      return {
        update(state) {
          calls.push(state);
        },
        dispose() {
          disposed = true;
        },
      };
    },
  };
  await studio({}, { running: "En curso" }, adapters);
  assert.equal(typeof inspect, "function");
  const active = () => calls.at(-1).active;
  const emit = (version) =>
    stream().onmessage({
      data: JSON.stringify([
        { desk: 17, role: "hr", state: "running", version },
      ]),
    });
  assert.equal(active(), false);
  emit(1);
  assert.equal(active(), false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(active(), true);
  assert.equal(staff.length, 1);
  get("members").children[0].onclick();
  assert.equal(get("who").textContent, "Puesto 17 · RRHH");
  draw = [{ place: "sun", action: "type" }];
  tick();
  assert.equal(inspect().poses, draw);
  assert.equal(inspect().focus, "sun");
  draw = undefined;
  tick();
  assert.equal(inspect().focus, "sun");
  get("pause").onclick();
  assert.deepEqual(calls.at(-1), { active: true, paused: true });
  levels = [0, 1];
  await poll();
  get("floors").children[1].onclick();
  assert.deepEqual(inspect().poses, []);
  draw = [{ place: "moon", action: "talk" }];
  tick();
  assert.equal(inspect().poses, draw);
  levels = [0];
  await poll();
  assert.equal(active(), false);
  assert.deepEqual(inspect().poses, []);
  await poll();
  assert.equal(active(), true);
  const visible = (value) => {
    document.hidden = !value;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const stale = poll();
  visible(false);
  assert.equal(active(), false);
  assert.deepEqual(inspect().poses, []);
  await stale;
  assert.equal(active(), false);
  visible(true);
  assert.equal(active(), false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(active(), true);
  visible(false);
  session = "two";
  visible(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(stream().closed);
  emit(2);
  get("pause").onclick();
  assert.equal(active(), false);
  assert.deepEqual(inspect().poses, []);
  assert.ok(disposed);
  window.dispatchEvent(new Event("pagehide"));
});

test("una petición de plantas sin respuesta cierra el acceso al vencer el plazo", async (t) => {
  const { watchFloors } = await import("../src/view/link.mjs");
  const deadline = new AbortController();
  t.mock.method(AbortSignal, "timeout", () => deadline.signal);
  const seen = [];
  const stop = watchFloors(
    "example",
    (state) => seen.push(state),
    (_, { signal }) =>
      new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      }),
  );
  t.after(stop);
  deadline.abort();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(seen, [null]);
});

for (const reason of ["events", "gpu", "offline", "draw"]) {
  test(
    "la sesión sin plantas corta el audio ante un fallo de " + reason,
    async (t) => {
      const { studio } = await import("../src/view/studio.mjs");
      const { get, stream, tick } = studioDOM(t);
      location.protocol = "https:";
      get("view").getContext = () => ({});
      let active,
        failed = false;
      await studio(
        {},
        {},
        {
          stage: () => ({
            configure() {},
            location() {},
            draw() {
              if (failed) throw new Error("RENDER_FAILED");
              return [{ place: "sun", action: "type" }];
            },
            invalidate() {},
          }),
          mountAudio: () => ({
            update(state) {
              active = state.active;
            },
            dispose() {},
          }),
        },
      );
      stream().onmessage({ data: "[]" });
      assert.equal(active, true);
      if (reason === "events") stream().onerror();
      else if (reason === "gpu") get("view").onwebglcontextlost();
      else if (reason === "offline") window.dispatchEvent(new Event("offline"));
      else {
        failed = true;
        tick();
        assert.equal(get("team-menu").hidden, false);
        assert.equal(get("sound-toggle").hidden, true);
      }
      get("pause").onclick();
      assert.equal(active, false);
      if (reason === "offline") assert.ok(stream().closed);
    },
  );
}

test("la reconexión ignora aperturas tardías y espera la retirada de la cookie antes del siguiente código", async (t) => {
  const { studio } = await import("../src/view/studio.mjs");
  const { createOfficePlan } = await import("../src/floor-plan.ts");
  const { get, adapters } = studioDOM(t);
  let resets = 0;
  adapters.mountAudio = () => ({
    update(state) {
      if (state.reset) resets++;
    },
    dispose() {},
  });
  location.protocol = "https:";
  location.pathname = "/studio";
  location.hash = "";
  const web = createOfficePlan("norte", "web", crypto.randomUUID());
  const portal = createOfficePlan("norte", "portal", crypto.randomUUID());
  let pending,
    loginSignal,
    session = "w".repeat(43);
  const credentials = [];
  const verified = [];
  const timers = new Map();
  t.mock.method(globalThis, "setTimeout", (fn) => {
    timers.set(fn, fn);
    return fn;
  });
  t.mock.method(globalThis, "clearTimeout", (fn) => timers.delete(fn));
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (path === "/login") {
      const { code } = JSON.parse(options.body);
      credentials.push(code);
      if (code === "segundo") {
        session = "s".repeat(43);
        return Response.json({ csrf: session });
      }
      loginSignal = options.signal;
      pending = Promise.withResolvers();
      return pending.promise;
    }
    if (path === "/logout") {
      assert.equal(options.headers["X-Office-CSRF"], session);
      pending = Promise.withResolvers();
      const response = await pending.promise;
      // El navegador aplica Set-Cookie al recibir la respuesta, antes del código de la vista.
      if (response.status === 204) session = null;
      return response;
    }
    if (!session) return new Response(null, { status: 403 });
    if (path === "/session") verified.push(session);
    return Response.json(
      path === "/session"
        ? { csrf: session }
        : path.endsWith("access")
          ? { canEdit: false }
          : path.endsWith("tasks")
            ? { tasks: [] }
            : path.startsWith("/projects/web/")
              ? web
              : portal,
    );
  });
  await studio(null, {}, adapters);
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  async function enter(id, code = "") {
    get("gate-project").value = id;
    get("gate-code").value = code;
    get("gate-form").onsubmit({ preventDefault() {} });
    await flush();
  }
  for (const ok of [true, false]) {
    await enter("portal", "ejemplo");
    const before = resets;
    window.dispatchEvent(new Event("offline"));
    assert.equal(resets, before + 1);
    await enter("web");
    assert.equal(get("project-name").textContent, web.name);
    if (ok) pending.resolve(Response.json({}));
    else pending.reject(new Error("NETWORK"));
    await flush();
    assert.equal(get("project-name").textContent, web.name);
    assert.ok(loginSignal.aborted);
    assert.equal(timers.size, 1);
    get("switch-project").onclick();
    assert.equal(timers.size, 0);
  }
  await enter("web");
  const logout = get("leave-project").onclick();
  window.dispatchEvent(new Event("offline"));
  await enter("portal", "segundo");
  assert.deepEqual(credentials, ["ejemplo", "ejemplo"]);
  assert.equal(get("enter-office").disabled, true);
  assert.equal(get("gate-code").disabled, true);
  assert.equal(timers.size, 0);
  pending.resolve(new Response(null, { status: 204 }));
  await logout;
  assert.equal(session, null);
  assert.equal(get("enter-office").disabled, false);
  assert.equal(get("gate-code").disabled, false);
  await enter("portal", "segundo");
  assert.deepEqual(credentials, ["ejemplo", "ejemplo", "segundo"]);
  assert.equal(get("project-name").textContent, portal.name);
  assert.equal(timers.size, 1);
  const refresh = [...timers.keys()][0];
  const before = verified.length;
  await refresh();
  assert.ok(verified.length > before);
  assert.equal(verified.at(-1), "s".repeat(43));
  assert.equal(get("project-name").textContent, portal.name);
  get("switch-project").onclick();
  assert.equal(timers.size, 0);
});

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const roomAt = (site, id) => site.rooms.find((r) => r.id === id);
const layouts = [
  officeLayout("norte", 8),
  officeLayout("plaza", 12),
  officeLayout("patio", 12, 1),
  officeLayout("taller", 37, 2),
  officeLayout("sur", 100),
];

function checkWalk(site, pose) {
  const { x, z, action } = pose;
  assert.ok(
    Number.isFinite(pose.angle) &&
      x > site.left &&
      x < site.right &&
      z > site.back &&
      z < site.front,
  );
  if (action !== "walk") return;
  for (const room of site.rooms) {
    const dx = Math.abs(x - room.x),
      dz = Math.abs(z - room.z);
    if (dx >= room.w / 2 || dz >= room.d / 2) continue;
    if (Math.abs(z - room.door) < 0.08)
      assert.ok(dx < 1.12, "Acceso por la puerta");
    if (room.kind === "desks") {
      const row = site.seats.filter((s) => s.roomId === room.id);
      const half = Math.ceil(row.length / 2) * 1.06;
      assert.ok(dx > half + 0.12 || dz > 1.55, "Mesa de trabajo");
      const edge = room.w / 2;
      if (room.w - (2 * half + 0.05) > 2.65) {
        assert.ok(
          Math.abs(x - room.x + edge - 0.64) > 0.62 || dz > 1.3,
          "Armario lateral",
        );
        assert.ok(
          Math.hypot(x - room.x - edge + 0.64, z - room.z + 1.95) > 0.49,
          "Lámpara",
        );
      }
      assert.ok(
        Math.hypot(x - room.x - edge + 0.62, z - room.z - 2.02) > 0.49,
        "Planta junto a los puestos",
      );
    } else if (room.kind === "ceo") {
      assert.ok(dx > 2.26 || Math.abs(z + 3.914) > 1, "Mesa de dirección");
    } else if (room.kind === "meeting") {
      assert.ok(dx > 1.96 || Math.abs(z + 3.85) > 1.19, "Mesa de reunión");
    } else {
      const u = x - room.x + 7.6;
      assert.ok(u < 8 || z - room.aisle > 1.91, "Encimera");
      assert.ok(
        Math.hypot((u - 6.25) / 1.21, (z - 4.47) / 1.01) > 1,
        "Mesa del café",
      );
    }
  }
}

function checkFrame(site, frame, prev, maxStep, time) {
  for (const [i, p] of frame.entries()) {
    checkWalk(site, p);
    if (prev)
      assert.ok(
        distance(p, prev[i]) <= maxStep,
        "Salto en " + time + " de " + (i + 1),
      );
    for (const [j, other] of frame.entries())
      if (i < j)
        assert.ok(
          distance(p, other) > 0.78,
          "Cruce en " +
            time +
            " de " +
            (i + 1) +
            " y " +
            (j + 1) +
            " en " +
            site.limit,
        );
  }
  assert.ok(frame.filter((p) => p.action === "coffee").length <= 1);
}

test("la jornada sigue puestos, puertas, encuentros, café y entregas de cada distribución", () => {
  for (const site of layouts) {
    const sample = day(undefined, site);
    const served = new Set();
    let previous;
    for (let i = 0; i <= period * 20; i++) {
      const time = i / 20;
      const frame = staff.map((p) => sample(p, time));
      checkFrame(site, frame, previous, 0.65, time);
      previous = frame;
      for (const [index, p] of frame.entries())
        if (p.action === "coffee") {
          served.add(index + 1);
          assert.ok(Math.abs(p.x - roomAt(site, "break").x - 1.565) < 1e-6);
          assert.ok(p.z > roomAt(site, "break").door + 1.4);
        }
    }
    assert.equal(served.size, 7);
    for (const person of staff) {
      const pose = sample(person, 53.4);
      assert.ok(distance(pose, seatFor(site, person)) < 1e-6);
      assert.deepEqual(sample(person, period), sample(person, 0));
    }
    for (const { from, to, at } of handoffs) {
      for (const time of [at, at + 1.25]) {
        const a = sample(staff[from - 1], time),
          b = sample(staff[to - 1], time);
        assert.equal(a.action, "talk");
        assert.equal(b.action, "talk");
        assert.equal(a.place, b.place);
        assert.ok(Math.abs(b.x - roomAt(site, a.place).x) < 2.1);
      }
    }
  }
});

test("al salir de una mesa larga el último miembro puede volver sin saltar al final de la escena", () => {
  for (const site of [
    officeLayout("demo/office/finance", 97),
    officeLayout("demo/office/finance", 100),
    officeLayout("test-office-35", 91, 16),
    officeLayout("test-office-153", 85, 1),
  ]) {
    const sample = day(undefined, site);
    const previous = staff.map((p) => sample(p, 38));
    for (let i = 761; i <= 1068; i++) {
      const current = staff.map((p) => sample(p, i / 20));
      for (const [j, p] of current.entries()) {
        assert.ok(
          distance(p, previous[j]) <= 0.65,
          "salto de " + (j + 1) + " a los " + i / 20 + " segundos",
        );
        previous[j] = p;
      }
    }
    for (const [j, p] of previous.entries())
      assert.ok(distance(p, seatFor(site, staff[j])) < 1e-6);
  }
});

test("los eventos usan los puestos reales, incluso los no consecutivos y los de otras bandas", () => {
  const site = officeLayout("galería", 100);
  const scene = activity(undefined, site);
  const members = [
    { id: 2, desk: 98, role: "leader", room: "sun", state: "running" },
    { id: 3, desk: 100, role: "specialist", room: "sun", state: "review" },
    { id: 10, desk: 77, role: "specialist", state: "planned", group: 7 },
  ];
  scene.update(members, true);
  for (const person of members) {
    const seat = seatFor(site, person);
    const pose = scene.pose(person.id);
    assert.ok(distance(pose, seat) < 1e-6);
    assert.equal(pose.angle, seat.angle);
    assert.equal(pose.place, seat.roomId);
    assert.ok(distance(day(undefined, site)(person, 53.4), seat) < 1e-6);
  }
  assert.equal(scene.pose(3).action, "check");
  assert.equal(scene.pose(10).action, "type");
  assert.equal(scene.pose(9), undefined);
  scene.update(members.map((p) => ({ ...p, state: "planned" })));
  let usedLane = false;
  for (let i = 0; i < 800; i++) {
    const previous = scene.pose(3);
    scene.step(0.05);
    const p = scene.pose(3);
    assert.ok(
      distance(previous, p) <= 0.31,
      "Paso continuo desde la última banda",
    );
    if (p.z > 7 && Math.abs(p.x - site.lane) < 0.01) usedLane = true;
    checkWalk(site, p);
  }
  assert.ok(usedLane);
  assert.equal(scene.pose(3).place, "sun");
});

test("la actividad separa trayectos interrumpidos y reparte tarjetas en la sala correcta", () => {
  for (const site of [officeLayout("muestra", 5), ...layouts]) {
    const scene = activity(undefined, site);
    const team = staff.slice(0, Math.min(8, site.limit));
    const set = (state, instant = false) =>
      scene.update(
        team.map((p) => ({ ...p, state })),
        instant,
      );
    set("draft", true);
    let previous,
      seen = new Set();
    for (let i = 0; i < 2100; i++) {
      if (i === 0 || i === 43) set("planned");
      if (i === 32 || i === 1200) set("running");
      if (i === 1630) set("accepted");
      scene.step(0.05);
      const frame = team.map((p) => scene.pose(p.id));
      checkFrame(site, frame, previous, 0.65, i / 20);
      previous = frame;
      for (const { to, sender, recipient, progress } of scene.cards) {
        assert.equal(sender.place, recipient.place);
        assert.equal(recipient.action, "talk");
        assert.ok(progress > 0 && progress < 1);
        assert.ok(distance(recipient, scene.pose(to)) < 1e-6);
        seen.add(to);
      }
      if (i === 1199)
        assert.deepEqual(
          [...seen].sort(),
          team.length === 5 ? [2, 3, 4] : [2, 3, 4, 6, 7, 8],
        );
      if (i === 1629)
        for (const person of team)
          assert.ok(
            distance(scene.pose(person.id), seatFor(site, person)) < 1e-6,
          );
    }
    for (const p of team) assert.equal(scene.pose(p.id).place, "break");
  }
});

function checkLandings(trip, level) {
  const { enterMain, enterUpper, meeting, duration } = trip;
  assert.ok(0 < enterMain && enterMain < meeting);
  assert.ok(meeting + 5.6 < enterUpper && enterUpper < duration);
  assert.equal(trip.at(enterMain - 1e-7).floor, level);
  assert.equal(trip.at(enterMain).floor, 0);
  assert.equal(trip.at(enterUpper - 1e-7).floor, 0);
  assert.equal(trip.at(enterUpper).floor, level);
}

test("las visitas usan los accesos de cada planta y solo entregan la tarjeta en dirección", () => {
  for (const mode of ["stairs", "lift", "both"])
    for (const [main, upper] of [
      [officeLayout("oficina", 5), officeLayout("oficina", 1, 3)],
      [officeLayout("oficina", 5), officeLayout("oficina", 12, 3)],
      [officeLayout("oficina", 5), officeLayout("oficina", 18, 3)],
      [layouts[0], layouts.at(-1)],
      [layouts.at(-1), layouts[1]],
      [layouts[2], layouts[1]],
    ]) {
      const route = visit(3, mode, { main, upper });
      checkLandings(route, 3);
      const boss = upper.seats[0];
      assert.equal(route.at(route.meeting + 2.6).action, "talk");
      assert.ok(route.at(route.meeting + 2.6).card > 0);
      assert.equal(route.at(route.duration - 1).floor, 3);
      assert.ok(distance(route.at(0), boss) < 1e-6);
      assert.ok(distance(route.at(route.duration), boss) < 1e-6);
      let previous,
        card = false;
      for (let i = 0; i <= Math.ceil(route.duration * 30); i++) {
        const p = route.at(i / 30);
        const site = p.floor ? upper : main;
        const t = i / 30;
        assert.equal(
          p.floor,
          t >= route.enterMain && t < route.enterUpper ? 0 : 3,
        );
        const local = { ...p, x: p.x - site.right };
        if (previous) {
          const prior = previous.floor ? upper : main;
          const dx =
            p.floor === previous.floor
              ? p.x - previous.x
              : local.x - (previous.x - prior.right);
          assert.ok(
            Math.hypot(
              dx,
              p.z - previous.z,
              p.y +
                (p.floor ? rise : 0) -
                previous.y -
                (previous.floor ? rise : 0),
            ) < 0.12,
          );
        }
        if (p.x < site.right) checkWalk(site, p);
        if (p.y > 0.1)
          assert.ok(
            Math.abs(
              local.x + 11.5 - (p.via === "lift" ? liftX(mode) : stairX),
            ) < 1e-6,
          );
        if (p.card) {
          card = true;
          assert.equal(p.floor, 0);
          assert.equal(p.action, "talk");
          assert.ok(Math.abs(p.x - main.seats[0].x - 1.25) < 1e-6);
        }
        previous = p;
      }
      assert.ok(card);
    }
});

test("la PoC de cinco personas conserva su jornada y admite altas estáticas sin inventar puestos", () => {
  for (const limit of [5, 6, 12, 18, 100]) {
    const site = officeLayout("proyecto", limit);
    const team = staff.slice(0, 5);
    const sample = day(undefined, site);
    const extras = site.seats.slice(5).map(({ desk }) => ({
      desk,
      id: desk + 4,
      state: desk === 6 ? "review" : "running",
    }));
    const scene = activity(undefined, site);
    scene.update(
      [...team.map((p) => ({ ...p, state: "running" })), ...extras],
      true,
    );
    for (const person of extras) {
      const expected = seatFor(site, person);
      for (const pose of [
        scene.pose(person.id),
        sample(person, 32),
        sample(person, 67),
      ]) {
        assert.equal(pose.place, expected.roomId);
        assert.equal(pose.action, person.desk === 6 ? "check" : "type");
        assert.equal(pose.sit, 1);
        assert.ok(distance(pose, expected) < 1e-6);
      }
    }
    const empty = { id: 200, desk: limit + 1 };
    assert.equal(sample(empty, 0), undefined);
    assert.equal(scene.pose(empty.id), undefined);
    for (let i = 0; i < period * 12; i++) {
      const poses = team.map((person) => sample(person, i / 12));
      for (const pose of poses) {
        checkWalk(site, pose);
        for (const seat of site.seats.slice(5))
          assert.ok(distance(pose, seat) > 0.78);
      }
    }
    assert.equal(sample(team[1], 14.25).place, "ceo");
    assert.equal(sample(team[2], 32.05).place, "sun");
    for (const person of team)
      assert.ok(distance(sample(person, 53.4), seatFor(site, person)) < 1e-6);
  }
});
