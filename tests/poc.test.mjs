import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { officeRun } from "../examples/office-run.mjs";
import { visit } from "../src/view/visit.mjs";

const server = () => import("../examples/poc.mjs");
const guide = () => import("../src/view/tour.mjs");

test("la guía usa las seis proyecciones del motor, sin el contenido del hilo", async () => {
  const { story } = await server();
  const { frames, budget, revisions } = story();
  const run = officeRun();
  const expected = [run.snapshot()];
  for (const step of ["meet", "assign", "work", "review", "finish"]) {
    run.advance(step);
    expected.push(run.snapshot());
  }
  assert.deepEqual(frames, expected);
  for (const desk of frames.flat()) {
    assert.deepEqual(Object.keys(desk).sort(), [
      "desk",
      "role",
      "state",
      "version",
    ]);
  }
  assert.deepEqual(budget, { reserved: 8500, limit: 10000 });
  assert.deepEqual(story(), { frames, budget, revisions });
});

test("avanzar, volver, pausar, saltar y reiniciar solo cambian la reproducción", async () => {
  const { chapters, player } = await guide();
  const p = player(false);
  assert.equal(p.index, 0);
  assert.equal(p.paused, false);
  assert.equal(p.auto, false);
  p.tick(30);
  assert.equal(p.index, 0);
  p.go(-1);
  assert.equal(p.index, 0);
  p.toggleAuto();
  p.tick(9);
  p.togglePause();
  const frozen = p.elapsed;
  p.tick(80);
  assert.equal(p.elapsed, frozen);
  p.togglePause();
  p.tick(9);
  assert.equal(p.index, 1);
  p.go(4);
  assert.equal(p.elapsed, 0);
  p.go(p.index - 1);
  assert.equal(p.index, 3);
  p.go(chapters.length - 2);
  p.tick(40);
  assert.equal(p.index, chapters.length - 1);
  assert.equal(p.auto, false);
  p.go(100);
  assert.equal(p.index, chapters.length - 1);
  p.restart();
  assert.equal(p.index, 0);
  assert.equal(p.elapsed, 0);
  assert.equal(p.auto, false);
});

test("el movimiento reducido inicia y reinicia en pausa y permite avanzar a mano", async () => {
  const { player } = await guide();
  const p = player(true);
  p.tick(200);
  assert.equal(p.elapsed, 0);
  p.go(2);
  assert.equal(p.index, 2);
  assert.ok(p.paused);
  p.togglePause();
  p.tick(1);
  assert.equal(p.elapsed, 1);
  p.restart();
  assert.ok(p.paused);
  p.toggleAuto();
  assert.equal(p.paused, false);
  p.motion(true);
  assert.ok(p.paused);
  assert.equal(p.auto, false);
  p.motion(false);
  assert.ok(p.paused);
  p.restart();
  assert.equal(p.paused, false);
});

test("atajos compatibles con Tab, botones y combinaciones del navegador", async () => {
  const { shortcut } = await guide();
  for (const [key, command] of Object.entries({
    ArrowRight: "next",
    ArrowLeft: "back",
    " ": "pause",
    Home: "restart",
    End: "last",
    Escape: "overview",
  })) {
    assert.equal(shortcut({ key }), command);
    assert.equal(shortcut({ key, altKey: true }), undefined);
    assert.equal(shortcut({ key, metaKey: true }), undefined);
    assert.equal(shortcut({ key, ctrlKey: true }), undefined);
  }
  for (const key of ["Tab", "Enter", "a"])
    assert.equal(shortcut({ key }), undefined);
  assert.equal(
    shortcut({ key: " ", target: { tagName: "BUTTON" } }),
    undefined,
  );
});

test("cada capítulo tiene un ejemplo y tanto la escena como la lista usan el mismo estado", async () => {
  const { chapters, shot } = await guide();
  const { story } = await server();
  const { frames } = story();
  const html = await readFile(
    new URL("../src/view/poc.html", import.meta.url),
    "utf8",
  );
  assert.deepEqual(
    [...new Set(chapters.map((c) => c.frame))],
    [0, 1, 2, 3, 4, 5],
  );
  for (const chapter of chapters) {
    assert.ok(html.includes('id="' + chapter.id + '"'));
    const scene = shot(frames, chapter, 0, true, false);
    assert.deepEqual(
      scene.people.map((p) => p.state),
      frames[chapter.frame].map((d) => d.state),
    );
    for (const person of scene.staff) {
      const pose = scene.sample(person);
      assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.z));
    }
  }
  for (const keyword of [
    "RRHH",
    "audio",
    "planta",
    "diseño",
    "poc local",
    "correo",
    "revisión",
  ]) {
    assert.ok(html.toLowerCase().includes(keyword.toLowerCase()), keyword);
  }
  const styles = chapters.find((c) => c.id === "design");
  const base = shot(frames, styles, 0, true, false);
  const changed = shot(frames, styles, 0, true, true);
  assert.notDeepEqual(changed.style, base.style);
  assert.deepEqual(
    changed.people.map((p) => p.state),
    base.people.map((p) => p.state),
  );
});

test("la visita usa el ascensor real y muestra la entrega sin animación", async () => {
  const { shot, chapters } = await guide();
  const { story } = await server();
  const { frames } = story();
  const floor = chapters.find((c) => c.id === "floors");
  const route = visit(1, "both");
  const frozen = shot(frames, floor, 0, true, false);
  assert.equal(frozen.sample({ id: 9 }).action, "talk");
  const scene = shot(frames, floor, 0, false, false);
  const visitor = scene.staff.find((p) => p.id === 9);
  assert.equal(scene.mode, "both");
  assert.equal(scene.sample(visitor).floor, 1);
  const positions = new Set();
  for (let i = 0; i < route.duration * 10; i++) {
    scene.step(0.1);
    positions.add(scene.sample(visitor).via);
  }
  assert.ok(positions.has("lift"));
  assert.ok(positions.has("stairs"));
});

test("el inicio sirve solo la guía y sus recursos estáticos por bucle local", async (t) => {
  const { createPoc } = await server();
  const app = createPoc();
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => app.close());
  const base = "http://127.0.0.1:" + app.address().port;
  const get = (path, options) => fetch(base + path, options);
  const page = await get("/");
  assert.equal(page.status, 200);
  assert.match(
    page.headers.get("content-security-policy"),
    /default-src 'self'/,
  );
  assert.match(await page.text(), /poc.mjs/);
  const styles = await (await get("/poc.css")).text();
  assert.match(styles, /#office\s*\{[^}]*pointer-events:\s*auto\b/);
  const assets = [
    "/poc.mjs",
    "/tour.mjs",
    "/poc.css",
    "/poc-run.css",
    "/poc-deliveries.css",
    "/poc-run.mjs",
    "/poc-staff.mjs",
    "/site.mjs",
    "/site-model.mjs",
    "/poc-map.mjs",
    "/poc-map.css",
    "/stage.mjs",
    "/expansion.mjs",
    "/staffing.mjs",
    "/staffing-ui.mjs",
    "/staffing.css",
    "/activity.mjs",
    "/node_modules/three/build/three.module.js",
  ];
  for (const path of assets) {
    const res = await get(path, { method: "HEAD" });
    assert.equal(res.status, 200, path);
    assert.equal(await res.text(), "");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  }
  const data = await get("/story.json");
  assert.equal((await data.json()).frames.length, 6);
  for (const path of [
    "/index.html",
    "/studio.mjs",
    "/site.d.mts",
    "/local/events",
    "/project.json",
    "/package.json",
    "/poc.mjs?x",
    "/%2e%2e%2fpackage.json",
    "/session",
  ]) {
    assert.equal((await get(path)).status, 404, path);
  }
  assert.equal((await get("/", { method: "POST" })).status, 404);
  assert.equal(
    (
      await get("/story.json", {
        headers: { origin: "https://example.invalid" },
      })
    ).status,
    404,
  );
});

// Exercise real controls with either a test renderer or no WebGL.
// Use the IDs of the shipped HTML rather than silently accepting missing controls.
async function textGuide(
  t,
  reduced,
  {
    available = true,
    view,
    beforeStage,
    projects = false,
    storage = new Map(),
  } = {},
) {
  const { openGuide } = await import("../src/view/poc.mjs");
  const html = await readFile(
    new URL("../src/view/poc.html", import.meta.url),
    "utf8",
  );
  const element = () => ({
    get ownerDocument() {
      return document;
    },
    removeEventListener() {},
    remove() {},
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
    dataset: {},
    children: [],
    attrs: new Map(),
    classList: { toggle() {}, remove() {} },
    scrollIntoView() {},
    focus() {
      document.activeElement = this;
    },
    setAttribute(k, v) {
      this.attrs.set(k, v);
    },
    getAttribute(k) {
      return this.attrs.get(k);
    },
    removeAttribute(k) {
      this.attrs.delete(k);
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
    replaceChildren(...nodes) {
      this.children = nodes;
    },
    querySelector() {
      return this;
    },
    contains(target) {
      return (
        this === target || this.children.some((child) => child.contains(target))
      );
    },
    getContext() {
      return view ? {} : null;
    },
    addEventListener() {},
  });
  const nodes = new Map(
    Array.from(html.matchAll(/\bid="([^"]+)"/g), ([, id]) => [id, element()]),
  );
  const get = (id) =>
    nodes.get(id) ??
    nodes.get("story-page").children[2]?.children.find((n) => n.id === id);
  let frame,
    time = 1,
    keydown;
  const { story } = await server();
  const env = {
    sessionStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, val) => storage.set(key, val),
    },
    document: {
      getElementById: get,
      createElement: element,
      createElementNS: element,
      addEventListener(key, fn) {
        if (key === "keydown") keydown = fn;
      },
    },
    matchMedia: () => ({ matches: reduced, addEventListener() {} }),
    ResizeObserver: class {
      observe() {}
    },
    requestAnimationFrame: (fn) => {
      frame = fn;
    },
    fetch: async (path) => {
      assert.equal(path, "/story.json");
      return available
        ? Response.json(story())
        : new Response(null, { status: 503 });
    },
  };
  for (const [k, v] of Object.entries(env)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { value: v, configurable: true });
    t.after(() =>
      original
        ? Object.defineProperty(globalThis, k, original)
        : Reflect.deleteProperty(globalThis, k),
    );
  }
  get("poc").hidden = true;
  get("zoom").hidden = /<div id="zoom" hidden>/.test(html);
  get("fallback").hidden = true;
  await openGuide(
    view
      ? async () => {
          beforeStage?.(get);
          return { stage: () => view };
        }
      : undefined,
    projects ? "project" : "guide",
  );
  if (!available) return { get };
  assert.equal(get("poc").hidden, false);
  assert.equal(get("fallback").hidden, !!view);
  frame(time);
  return {
    get,
    click: (id) => get(id).onclick(),
    jump: (i) => get("progress").children[i].onclick(),
    key(key) {
      let prevented = false;
      keydown({
        key,
        target: document.activeElement,
        preventDefault() {
          prevented = true;
        },
      });
      return prevented;
    },
    roster: () =>
      get("people").children.map((li) => li.children[1].textContent),
    advance: (seconds) => {
      for (let n = 0; n < seconds * 10; n++) {
        const next = frame;
        frame = undefined;
        next((time += 100));
      }
    },
  };
}

test("sin WebGL la lista sigue al visitante en las dos plantas sin añadir una sexta tarea", async (t) => {
  const { get, jump, roster, advance, key, click } = await textGuide(t, false);
  jump(4);
  const visitor = "Sub-CEO de Diseño";
  assert.deepEqual(roster(), [visitor]);
  advance(9);
  assert.equal(roster().length, 6);
  assert.ok(roster().includes(visitor));
  click("pause");
  advance(22);
  assert.equal(roster().length, 6);
  click("pause");
  advance(16);
  assert.deepEqual(roster(), [visitor]);
  key("Escape");
  assert.equal(get("list").hidden, false);
  key("End");
  assert.equal(roster().length, 5);
  assert.equal(get("count").textContent, "5 de 5");
});

test("con movimiento reducido se pueden visitar las tres paradas y volver a reproducir desde la salida", async (t) => {
  const { get, jump, click, roster, advance, key } = await textGuide(t, true);
  jump(4);
  assert.equal(roster().length, 6);
  for (const [stop, size] of [
    ["outbound", 1],
    ["meeting", 6],
    ["return", 1],
  ]) {
    click(stop);
    advance(20);
    assert.equal(roster().length, size);
  }
  click("meeting");
  click("auto");
  assert.equal(roster().length, 1);
  advance(9);
  assert.equal(roster().length, 6);
  advance(18);
  assert.equal(get("work").hidden, false);
  key("Home");
  assert.equal(get("pause-text").textContent, "Reanudar");
  jump(6);
  click("style");
  assert.equal(get("style").getAttribute("aria-pressed"), "true");
  key("ArrowRight");
  click("try");
  assert.match(get("result").textContent, /Falta el correo/);
  click("try");
  assert.match(get("result").textContent, /Alta válida/);
  jump(1);
  get("back").focus();
  click("back");
  assert.equal(document.activeElement, get("next"));
});

test("el lanzador sirve el grafo de importaciones de la escena sin exponer la aplicación completa", async (t) => {
  const { createPoc } = await server();
  const app = createPoc();
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => app.close());
  const base = "http://127.0.0.1:" + app.address().port;
  const urls = new Set([base + "/poc.mjs"]);
  for (const url of urls) {
    const res = await fetch(url);
    assert.equal(res.status, 200, url);
    const code = await res.text();
    for (const [, path] of code.matchAll(
      /\b(?:from\s+|import\(\s*)["'](\.[^"']+)["']/g,
    )) {
      const imported = new URL(path, url);
      assert.equal(imported.origin, base);
      urls.add(imported.href);
    }
  }
  for (const path of [
    "/stage.mjs",
    "/activity.mjs",
    "/tour.mjs",
    "/node_modules/three/build/three.core.js",
  ])
    assert.ok(urls.has(base + path), path);
});
test("la guía detiene el avance cuando se prueba el diseño y facilita los demás ejemplos locales", async (t) => {
  const { get, jump, click, advance } = await textGuide(t, false);
  jump(6);
  click("auto");
  const label = get("style").textContent;
  click("style");
  assert.equal(get("auto").getAttribute("aria-checked"), "false");
  assert.equal(get("style").textContent, label);
  advance(20);
  assert.equal(get("design").hidden, false);
  const html = await readFile(
    new URL("../src/view/poc.html", import.meta.url),
    "utf8",
  );
  for (const command of [
    "npm run office",
    "npm run office:floors",
    "node examples/hiring.mjs",
    "node examples/design-packs.mjs",
  ])
    assert.ok(html.includes(command), command);
});

test("el recurso del plano solo se habilita con la escena que lo ofrece", async (t) => {
  const { asset } = await import("../examples/office.mjs");
  const { createPoc } = await server();
  const app = createPoc();
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => app.close());
  const path = "/project-model.mjs";
  const res = await fetch("http://127.0.0.1:" + app.address().port + path);
  assert.equal(res.status, asset(path) ? 200 : 404);
});
test("Espacio abre los detalles nativos y la vista de equipo distingue la ida de la vuelta", async (t) => {
  const { get, jump, click, key, advance } = await textGuide(t, true);
  jump(4);
  click("outbound");
  assert.match(get("trip-status").textContent, /Ida/);
  click("return");
  assert.match(get("trip-status").textContent, /Vuelta/);
  const { shortcut } = await guide();
  assert.equal(
    shortcut({ key: " ", target: { tagName: "SUMMARY" } }),
    undefined,
  );
  key("ArrowLeft");
  click("next");
  assert.match(get("trip-status").textContent, /Entrega/);
  key("End");
  click("next");
  assert.equal(get("brief").hidden, false);
  click("auto");
  advance(150);
  assert.equal(get("finish").hidden, false);
  assert.equal(get("auto").getAttribute("aria-checked"), "false");
});

test("se entrega la tarjeta durante la visita, nunca en el ascensor", async () => {
  const { frames } = (await server()).story();
  const { shot, chapters } = await guide();
  const floor = chapters.find((c) => c.id === "floors");
  const scene = shot(frames, floor, 0, false, false);
  assert.deepEqual(scene.cards(), []);
  scene.stop("meeting");
  const [card] = scene.cards();
  assert.equal(card.to, 9);
  assert.equal(card.recipient.action, "talk");
  assert.ok(card.progress > 0 && card.progress < 1);
  scene.stop("return");
  assert.deepEqual(scene.cards(), []);
});

test("los atajos funcionan en el contenedor de la vista web y respetan el teclado de sus hijos", async (t) => {
  const { get, click, jump, key } = await textGuide(t, true);
  click("choose-web");
  const host = get("preview-host");
  for (const [shortcut, step] of [
    ["ArrowRight", "05 / 06"],
    ["ArrowLeft", "03 / 06"],
    ["Home", "01 / 06"],
    ["End", "06 / 06"],
  ]) {
    jump(2);
    get("next").focus();
    click("next");
    assert.equal(document.activeElement, host);
    assert.ok(host.contains(host));
    const [region] = host.children[0].children;
    assert.equal(region.getAttribute("role"), "region");
    for (const child of [region]) {
      assert.ok(host.contains(child));
      child.focus();
      for (const k of [
        "ArrowRight",
        "ArrowLeft",
        "Home",
        "End",
        " ",
        "Enter",
        "Tab",
      ])
        assert.equal(key(k), false);
      assert.equal(get("counter").textContent, "04 / 06");
    }
    host.focus();
    assert.equal(key(" "), true);
    assert.equal(get("pause-text").textContent, "Pausar");
    assert.equal(key(" "), true);
    assert.equal(key(shortcut), true);
    assert.equal(get("counter").textContent, step);
    assert.equal(host.hidden, true);
  }
});

test("el foco alcanza la web fija, se conserva al volver y los cambios de caso desmontan la vista", async (t) => {
  const { get, click, jump, key } = await textGuide(t, true);
  click("choose-web");
  const box = get("story-page").children[2];
  const variants = box.children.find((n) => n.className === "activity-buttons");
  assert.equal(variants, undefined);
  jump(2);
  get("next").focus();
  click("next");
  const host = get("preview-host");
  assert.equal(document.activeElement, host);
  assert.equal(host.hidden, false);
  const title = () => host.children[0].children[0].children[1].textContent;
  assert.match(title(), /Miga de Alba/);
  click("next");
  assert.equal(host.children.length, 0);
  assert.equal(host.hidden, true);
  click("back");
  assert.match(title(), /Miga de Alba/);
  click("choose-soc");
  assert.equal(host.children.length, 0);
  click("choose-web");
  jump(3);
  assert.match(title(), /Miga de Alba/);
  key("Home");
  assert.equal(host.children.length, 0);
});

test("cambiar de caso limpia el ejercicio, los roles y el avance automático", async (t) => {
  const { get, click, jump, roster, key } = await textGuide(t, false);
  for (const id of ["sysadmin", "soc", "finance", "consulting", "dev"]) {
    click("choose-" + id);
    assert.match(get("counter").textContent, /^01/);
    assert.equal(get("auto").getAttribute("aria-checked"), "false");
    assert.equal(roster().length, 5);
    key("End");
    assert.equal(get("next-text").textContent, "Volver al inicio");
    click("auto");
    assert.equal(get("auto").getAttribute("aria-checked"), "true");
  }
  click("choose-sysadmin");
  jump(3);
  const activity = () =>
    get("story-page").children[2].children.find(
      (node) => node.className === "activity-buttons",
    );
  activity().children[1].onclick();
  assert.equal(activity().children[1].getAttribute("aria-pressed"), "true");
  click("choose-finance");
  jump(2);
  assert.equal(activity().children[1].getAttribute("aria-pressed"), "false");
  assert.ok(roster().includes("Control financiero"));
});

test("el cierre distingue un intento fallido de la entrega y permite corregirlo", async (t) => {
  const { get, click, jump, key } = await textGuide(t, true);
  const item = (name) =>
    get("story-page").children[2].children.find((n) => n.className === name);
  for (const [id, index, answer] of [
    ["sysadmin", 3, /120 de 120/],
    ["soc", 3, /EV-12/],
    ["finance", 2, /24.000/],
  ]) {
    click("choose-" + id);
    key("End");
    assert.equal(item("correction"), undefined);
    jump(index);
    item("activity-buttons").children[0].onclick();
    key("End");
    assert.match(item("correction")?.textContent ?? "", answer);
    click("back");
    assert.match(item("prompt").textContent, /Tu prueba/);
    item("activity-buttons").children[1].onclick();
    key("End");
    assert.equal(item("correction"), undefined);
  }
});

test("la guía explica cómo recuperarse si falta la ejecución del ejemplo", async (t) => {
  const { get } = await textGuide(t, false, { available: false });
  assert.equal(get("poc").hidden, true);
  assert.equal(get("loading").hidden, false);
  assert.match(get("loading").textContent, /servidor local/);
  for (const id of ["keys", "restart", "routes"])
    assert.equal(get(id).hidden, true, id);
});

test("sin WebGL el reparto, la visita y la entrega siguen a cada planta elegida", async (t) => {
  const { get, click, jump, roster, key, advance } = await textGuide(t, true);
  click("choose-consulting");
  const controls = (name) =>
    get("story-page").children[2].children.find((n) => n.className === name)
      .children;
  for (const [i, name] of [
    "Desarrollo",
    "Sistemas",
    "SOC",
    "Finanzas",
  ].entries()) {
    jump(2);
    controls("departments")[i].onclick();
    const visitor = "Sub-CEO de " + name;
    assert.ok(roster().includes(visitor));
    assert.equal(get("visit-state").textContent, "Entrega · " + name);
    for (const [j, label] of ["Ida", "Entrega", "Vuelta"].entries()) {
      controls("stops")[j].onclick();
      assert.equal(get("visit-state").textContent, label + " · " + name);
      assert.equal(roster().includes("Dirección"), j === 1);
      assert.equal(roster().length, j === 1 ? 6 : 5);
      assert.ok(roster().includes(visitor));
    }
    key("ArrowRight");
    assert.equal(
      controls("departments")[i].getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(get("room").textContent, name);
    assert.ok(!roster().includes(visitor));
  }
  click("auto");
  click("keys");
  advance(17);
  assert.equal(get("counter").textContent, "04 / 06");
  click("close");
  advance(17);
  assert.equal(get("counter").textContent, "05 / 06");
});

for (const method of ["draw", "configure"]) {
  test(
    "un fallo posterior de " +
      method +
      " conserva la lista y el reloj de la visita",
    async (t) => {
      const view = {
        configure() {},
        location() {},
        invalidate() {},
        draw() {},
      };
      const { get, jump, click, roster, advance } = await textGuide(t, false, {
        view,
      });
      jump(4);
      click("auto");
      assert.deepEqual(roster(), ["Sub-CEO de Diseño"]);
      let failures = 0;
      view[method] = () => {
        failures++;
        throw new Error("Fallo gráfico de prueba");
      };
      advance(9);
      assert.equal(failures, 1);
      assert.equal(get("fallback").hidden, false);
      assert.equal(get("world").hidden, true);
      assert.equal(get("list").hidden, false);
      assert.equal(roster().length, 6);
      advance(18);
      assert.equal(get("work").hidden, false);
      assert.equal(roster().length, 5);
      assert.equal(failures, 1);
      click("next");
      assert.equal(get("design").hidden, false);
    },
  );
}

test("la guía excluye la página, los recursos y la API del asistente", async (t) => {
  const { createPoc } = await server();
  const app = createPoc();
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    app.closeAllConnections();
    app.close();
  });
  const base = "http://127.0.0.1:" + app.address().port;
  const get = (path, options) => fetch(base + path, options);
  const page = await get("/");
  assert.equal(page.status, 200);
  assert.match(
    page.headers.get("content-security-policy"),
    /frame-ancestors 'none'/,
  );
  assert.equal(page.headers.get("referrer-policy"), "no-referrer");
  assert.equal(page.headers.get("cache-control"), "no-store");
  assert.doesNotMatch(
    await page.text(),
    /asistente|assistant|send-prompt|share-report|segundo cerebro/i,
  );
  assert.equal(app.assistantAccess, undefined);
  for (const path of [
    "/asistente",
    "/asistente?access=otra",
    "/assistant.mjs",
    "/assistant.css",
    "/brain.mjs",
    "/poc-handoff.mjs",
    "/assistant/config",
    "/assistant/prepare",
    "/assistant/run",
  ]) {
    for (const method of ["GET", "HEAD", "POST"])
      assert.equal((await get(path, { method })).status, 404, path);
  }
});

// The normal entry point runs a fixed scenario. The original guided
// examples remain available without sharing the project's clock or draft.
test("un proyecto arranca con el encargo fijo, sigue el puesto activo y la guía conserva la decisión pendiente", async (t) => {
  const locations = [];
  const view = {
    configure() {},
    location(room, person) {
      locations.push([room.id, person?.id]);
    },
    draw() {},
    invalidate() {},
    magnify() {},
  };
  const { get, click, key, advance } = await textGuide(t, false, {
    projects: true,
    view,
  });
  assert.equal(get("project-panel").hidden, false);
  assert.equal(get("guide-panel").hidden, true);
  const prompt = get("project-prompt").textContent;
  assert.match(prompt, /correo obligatorio/);
  click("begin-project");
  assert.equal(get("run-index").textContent, "1 / 7");
  assert.match(get("run-speaker").textContent, /Vera/);
  assert.equal(locations.at(-1)[1], 1);
  advance(10);
  assert.equal(get("run-index").textContent, "2 / 7");
  click("pause");
  advance(20);
  assert.equal(get("run-index").textContent, "2 / 7");
  click("pause");
  click("run-next");
  click("run-next");
  assert.equal(get("run-gate").hidden, false);
  assert.equal(get("delivery-view").hidden, false);
  assert.equal(get("world").hidden, true);
  click("return-scene");
  assert.equal(get("world").hidden, false);
  assert.equal(locations.at(-1)[1], 4);
  click("guide-mode");
  assert.equal(get("project-panel").hidden, true);
  assert.equal(get("guide-panel").hidden, false);
  click("next");
  click("next");
  advance(14);
  click("project-mode");
  assert.equal(get("run-rail").hidden, false);
  assert.equal(
    get("run-rail").children[3].getAttribute("aria-current"),
    "step",
  );
  assert.equal(get("guide-panel").hidden, true);
  assert.equal(get("run-gate").hidden, false);
  assert.equal(get("project-prompt").textContent, prompt);
  key("End");
  key("ArrowRight");
  assert.equal(get("run-index").textContent, "4 / 7");
  click("run-approve");
  assert.equal(get("run-index").textContent, "5 / 7");
  assert.equal(get("delivery-view").hidden, true);
  click("run-next");
  assert.equal(get("run-approve").textContent, "Autorizar despliegue");
  assert.equal(get("run-next").hidden, true);
  click("run-approve");
  assert.match(get("run-outcome").textContent, /Muestra aviso/);
  assert.equal(get("delivery-view").hidden, false);
  click("view-first");
  click("view-second");
  assert.equal(get("view-second").getAttribute("aria-pressed"), "true");
  click("return-scene");
  click("inspect-project");
  assert.equal(document.activeElement, get("delivery-host"));
  get("view-first").focus();
  click("view-first");
  assert.equal(document.activeElement, get("view-first"));
  key("Home");
  assert.equal(get("project-prompt").textContent, prompt);
  assert.equal(get("project-work").hidden, true);
});

test("sin WebGL se puede continuar o aplazar cada uno de los seis proyectos", async (t) => {
  const { get, click, key, advance, roster } = await textGuide(t, true, {
    projects: true,
  });
  assert.equal(get("fallback").hidden, false);
  for (const id of ["dev", "sysadmin", "soc", "finance", "web", "consulting"]) {
    click("choose-" + id);
    let outcome;
    for (const second of [false, true]) {
      const fixed = get("project-prompt").textContent;
      assert.equal(get("begin-project").disabled, false, id);
      click("begin-project");
      advance(18);
      assert.match(get("run-index").textContent, /^1 \/ /);
      const floors = new Set();
      let approvals = 0;
      for (let n = 0; n < 13 && get("run-result").hidden; n++) {
        if (id === "consulting" && n >= 2 && n <= 7)
          floors.add(get("room").textContent);
        if (!get("run-gate").hidden) {
          const required = get("run-choice").hidden;
          if (!required) approvals++;
          key("ArrowRight");
          key("End");
          assert.equal(get("run-gate").hidden, false);
          click(second && !required ? "run-choice" : "run-approve");
        } else click("run-next");
      }
      assert.equal(approvals, id === "dev" && !second ? 2 : 1, id);
      assert.equal(get("run-result").hidden, false, id);
      if (id === "consulting") {
        assert.deepEqual(
          [...floors],
          ["Desarrollo", "Sistemas", "SOC", "Finanzas"],
        );
        assert.equal(get("run-result").dataset.hold, String(second));
        if (second)
          assert.ok(
            !get("people").children.some(
              (r) => r.children[2].textContent === "Aceptada",
            ),
          );
      }
      if (id === "web") assert.equal(get("save-site").hidden, second);
      if (!get("delivery-view").hidden) click("return-scene");
      assert.equal(get("list").hidden, false);
      assert.equal(roster().length, 5);
      click("run-history");
      assert.match(get("record-content").textContent, /Decisión tomada/);
      click("record-close");
      if (second) assert.notEqual(outcome, get("run-outcome").textContent, id);
      outcome = get("run-outcome").textContent;
      click("run-choice");
      assert.equal(get("project-prompt").textContent, fixed);
    }
  }
});

test("las tareas devueltas por el motor coinciden con el agente responsable de repetirlas", async () => {
  const { briefFor, planProject } = await import("../src/view/poc-briefs.mjs");
  const { story } = await server();
  const { frames, revisions } = story();
  for (const [id, states] of Object.entries(revisions)) {
    const { steps } = planProject(id, briefFor(id).prompt);
    const retry = steps[steps.findIndex((step) => step.gate) + 1];
    const changed = states.decision.findIndex((d) => d.state === "planned");
    assert.equal(changed + 1, retry.actor, id);
    assert.ok(states.working[changed].version > frames[3][changed].version);
  }
});

function panelFields(host) {
  const fields = {};
  function scan(node) {
    if (node.dataset?.staffing) fields[node.dataset.staffing] = node;
    node.children?.forEach(scan);
  }
  scan(host);
  return fields;
}

test("la oficina gana puestos con cada alta y mantiene su proyecto al cambiar el límite", async (t) => {
  const scenes = [];
  let follow;
  const view = {
    configure(config) {
      scenes.push(config);
    },
    location(room, person) {
      follow = person;
    },
    draw() {},
    invalidate() {},
  };
  const { get, click, roster, key, advance } = await textGuide(t, false, {
    projects: true,
    view,
  });
  click("choose-consulting");
  assert.equal(get("staff-count").textContent, "5/12");
  assert.equal(scenes.at(-1).staff.length, 5);
  const prompt = get("project-prompt").textContent;
  click("begin-project");
  click("staff-open");
  assert.equal(get("staff-dialog").open, true);
  advance(15);
  assert.equal(key("ArrowRight"), false);
  assert.equal(get("run-index").textContent, "1 / 10");
  const f = panelFields(get("staff-controls"));
  f.team.value = "Soporte";
  f.size.value = "7";
  await f.add.onclick();
  assert.equal(get("staff-count").textContent, "12/12");
  assert.equal(roster().length, 12);
  assert.ok(roster().some((name) => name.includes("Líder · Soporte")));
  const first = scenes.at(-1).staff;
  assert.equal(first.length, 12);
  assert.ok(!first.find((p) => p.id === 9));
  assert.equal(f.add.disabled, true);
  f.limit.value = "14";
  await f.save.onclick();
  assert.equal(get("staff-count").textContent, "12/14");
  assert.equal(scenes.at(-1).staff.length, 12);
  f.team.value = "Datos";
  f.size.value = "1";
  await f.add.onclick();
  assert.equal(get("staff-count").textContent, "13/14");
  const scene = scenes.at(-1);
  assert.equal(scene.staff.length, 13);
  assert.deepEqual(scene.staff.slice(0, 12), first);
  const added = scene.staff.slice(5);
  const positions = added.map((p) => {
    const pose = scene.sample(p);
    assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.z));
    return [pose.x, pose.z].join();
  });
  assert.equal(new Set(positions).size, added.length);
  assert.equal(follow, undefined);
  click("staff-done");
  assert.equal(get("staff-dialog").open, false);
  assert.equal(get("project-prompt").textContent, prompt);
  click("team-view");
  get("people").children.at(-1).children[1].onclick();
  assert.equal(follow.id, scene.staff.at(-1).id);
  assert.equal(get("world").hidden, false);
  click("run-next");
  assert.equal(get("run-index").textContent, "2 / 10");
  assert.equal(roster().length, 13);
  click("choose-soc");
  assert.equal(get("staff-count").textContent, "5/12");
  click("choose-consulting");
  assert.equal(get("staff-count").textContent, "13/14");
});

test("la consultora permite recorrer y ampliar sus cuatro suboficinas de forma independiente sin WebGL", async (t) => {
  const { get, click, roster } = await textGuide(t, true, { projects: true });
  click("choose-consulting");
  click("staff-open");
  const picker = get("staff-floor");
  assert.equal(picker.children.length, 5);
  const show = (i) => {
    picker.value = String(i);
    picker.onchange();
  };
  for (let i = 0; i < 4; i++) {
    show(i);
    const f = panelFields(get("staff-controls"));
    assert.equal(get("staff-count").textContent, "5/12");
    f.team.value = "Apoyo " + i;
    f.size.value = String(i + 1);
    f.limit.value = String(14 + i);
    await f.save.onclick();
    await f.add.onclick();
    assert.equal(roster().length, 6 + i);
  }
  show(-1);
  assert.equal(get("staff-count").textContent, "5/12");
  for (let i = 3; i >= 0; i--) {
    show(i);
    assert.equal(get("staff-count").textContent, 6 + i + "/" + (14 + i));
    assert.ok(
      roster()
        .at(-1)
        .includes("Apoyo " + i),
    );
  }
  click("staff-done");
  assert.equal(get("room").textContent, "Desarrollo");
  click("staff-back");
  assert.equal(roster().length, 5);
  assert.equal(get("staff-back").hidden, true);
  click("begin-project");
  click("run-next");
  assert.equal(get("staff-count").textContent, "5/12");
  for (let i = 0; i < 4; i++) {
    click("run-next");
    assert.equal(get("staff-count").textContent, 6 + i + "/" + (14 + i));
    if (i === 0) {
      click("run-next");
      assert.equal(get("staff-count").textContent, "12/12");
      assert.equal(get("run-approve").textContent, "Ampliar a 18 plazas");
      click("run-approve");
      assert.equal(get("staff-count").textContent, "18/18");
    }
  }
  click("staff-open");
  show(0);
  assert.equal(get("staff-count").textContent, "6/14");
  click("staff-done");
  click("choose-sysadmin");
  assert.equal(get("staff-count").textContent, "5/12");
});

test("la visita no consume plazas permanentes ni permite ajustar equipos en Desarrollo", async (t) => {
  const { get, click, jump, roster } = await textGuide(t, true);
  jump(4);
  click("meeting");
  assert.equal(get("staff-count").textContent, "5/12");
  assert.equal(roster().length, 6);
  click("outbound");
  assert.equal(get("staff-count").textContent, "1/12");
  assert.equal(get("staff-open").hidden, true);
  click("meeting");
  assert.equal(get("staff-count").textContent, "5/12");
});

test("las altas de la demo sobreviven a la recarga de la pestaña sin guardar los prompts y solo se restablecen con confirmación", async (t) => {
  const data = new Map();
  let ui = await textGuide(t, true, { projects: true, storage: data });
  ui.get("project-prompt").textContent = "Encargo único";
  ui.click("choose-consulting");
  ui.click("staff-open");
  const fields = panelFields(ui.get("staff-controls"));
  fields.team.value = "Datos";
  await fields.add.onclick();
  ui.click("staff-done");
  assert.equal(data.size, 1);
  assert.deepEqual(JSON.parse(Array.from(data.values())[0]), {
    agentLimit: 12,
    agentTeams: ["Datos", "Datos", "Datos"],
  });
  ui = await textGuide(t, true, { projects: true, storage: data });
  ui.click("choose-consulting");
  assert.equal(ui.roster().length, 8);
  ui.click("staff-open");
  ui.click("staff-reset");
  ui.click("staff-cancel");
  ui.click("staff-clear");
  assert.equal(ui.roster().length, 8);
  ui.click("staff-reset");
  ui.click("staff-clear");
  assert.equal(ui.roster().length, 5);
  data.set(Array.from(data.keys())[0], "{");
  ui = await textGuide(t, true, { projects: true, storage: data });
  ui.click("choose-consulting");
  assert.equal(ui.get("staff-count").textContent, "5/12");
});

test("un enlace antiguo de transferencia no carga texto ni abre otra pestaña", async (t) => {
  const { get } = await textGuide(t, true, { projects: true });
  const { briefFor } = await import("../src/view/poc-briefs.mjs");
  assert.equal(get("project-prompt").textContent, briefFor("dev").prompt);
  const code = await readFile(
    new URL("../src/view/poc.mjs", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(code, /receiveDraft|poc-handoff|assistant-link/);
});

test("una visita de Sistemas identifica la sede central al añadir personal en Dirección", async (t) => {
  const { get, click, jump, roster } = await textGuide(t, true);
  click("choose-consulting");
  jump(2);
  const controls = (name) =>
    get("story-page").children[2].children.find((n) => n.className === name)
      .children;
  controls("departments")[1].onclick();
  controls("stops")[1].onclick();
  click("overview");
  assert.equal(get("room").textContent, "Sede central");
  click("staff-open");
  assert.equal(get("staff-title").textContent, "Sede central");
  const fields = panelFields(get("staff-controls"));
  fields.team.value = "Compras";
  await fields.add.onclick();
  click("staff-done");
  assert.equal(get("room").textContent, "Sede central");
  assert.equal(get("staff-count").textContent, "8/12");
  assert.equal(roster().length, 9);
  controls("stops")[0].onclick();
  assert.equal(get("staff-count").textContent, "5/12");
  assert.equal(get("room").textContent, "Planta de Sistemas");
  assert.ok(!roster().some((name) => name.includes("Compras")));
});

test("si se pierde la vista 3D, la lista deja de ofrecer botones sin destino", async (t) => {
  const view = { configure() {}, location() {}, invalidate() {}, draw() {} };
  const { get, advance } = await textGuide(t, false, { view });
  const first = () => get("people").children[0].children[1];
  assert.equal(typeof first().onclick, "function");
  view.draw = () => {
    throw Error("Fallo gráfico de prueba");
  };
  advance(0.3);
  assert.equal(get("list").hidden, false);
  assert.equal(first().onclick, undefined);
});

function floorCamera() {
  const scenes = [];
  let room, person;
  return {
    scenes,
    get room() {
      return room;
    },
    get follow() {
      return person;
    },
    view: {
      configure(c) {
        scenes.push(c);
      },
      location(value, target) {
        room = value;
        person = target;
      },
      draw() {},
      invalidate() {},
    },
  };
}
test("subir el máximo redimensiona toda la planta vacía y cada alta solo ocupa puestos existentes", async (t) => {
  const camera = floorCamera();
  const { get, click, roster } = await textGuide(t, true, {
    view: camera.view,
    projects: true,
  });
  click("choose-consulting");
  const latest = () => camera.scenes.at(-1);
  const first = latest().site;
  assert.equal(first.limit, 12);
  assert.equal(first.meetings, 2);
  assert.equal(first.seats.length, 12);
  assert.equal(roster().length, 5);
  assert.equal(get("scene").dataset.expanded, "true");
  click("staff-open");
  const f = panelFields(get("staff-controls"));
  f.limit.value = "18";
  await f.save.onclick();
  const resize = latest().site;
  assert.ok(resize.width > first.width && resize.depth > first.depth);
  assert.equal(resize.meetings, 3);
  assert.equal(resize.seats.length, 18);
  assert.equal(roster().length, 5);
  f.team.value = "Web";
  f.size.value = "4";
  await f.add.onclick();
  f.team.value = "QA";
  f.size.value = "3";
  await f.add.onclick();
  assert.deepEqual(latest().site, resize);
  assert.equal(roster().length, 12);
  for (const p of latest().staff.slice(5)) {
    const pose = latest().sample(p);
    const seat = resize.seats[p.desk - 1];
    assert.deepEqual(
      [pose.x, pose.z, pose.angle],
      [seat.x, seat.z, seat.angle],
    );
  }
  f.limit.value = "11";
  await f.save.onclick();
  assert.equal(latest().site.limit, 18);
  f.limit.value = "12";
  await f.save.onclick();
  assert.deepEqual(latest().site, first);
  assert.equal(roster().length, 12);
  click("staff-done");
  click("begin-project");
  click("run-next");
  assert.deepEqual(latest().site, first);
});
test("la consultora conserva cinco planos distintos y recupera su sede y la fase de trabajo", async (t) => {
  const camera = floorCamera();
  const { get, click } = await textGuide(t, true, {
    view: camera.view,
    projects: true,
  });
  const site = () => camera.scenes.at(-1).site;
  click("choose-consulting");
  const headquarters = site();
  assert.equal(headquarters.limit, 12);
  click("staff-open");
  const picker = get("staff-floor");
  const select = (n) => {
    picker.value = String(n);
    picker.onchange();
  };
  const sites = [];
  for (let i = 0; i < 4; i++) {
    select(i);
    sites.push(site());
  }
  assert.equal(
    new Set(
      [headquarters, ...sites].map((s) => s.rooms.map((r) => r.id).join()),
    ).size,
    5,
  );
  const f = panelFields(get("staff-controls"));
  f.limit.value = "24";
  await f.save.onclick();
  assert.equal(site().meetings, 4);
  sites[3] = site();
  select(0);
  assert.deepEqual(site(), sites[0]);
  click("staff-done");
  click("staff-back");
  assert.deepEqual(site(), headquarters);
  click("begin-project");
  click("run-next");
  for (const expected of sites) {
    click("run-next");
    assert.deepEqual(site(), expected);
    if (expected === sites[0]) {
      click("run-next");
      const before = site();
      assert.equal(before.limit, 12);
      assert.equal(get("run-choice").hidden, true);
      click("run-approve");
      assert.equal(site().limit, 18);
      assert.equal(site().meetings, 3);
      assert.ok(site().width > before.width && site().depth > before.depth);
    }
  }
  click("choose-web");
  assert.notDeepEqual(site(), sites[0]);
});
test("Clara está en su despacho sin ocupar plaza y atiende una llamada sin ampliar la planta", async (t) => {
  const camera = floorCamera();
  const storage = new Map([
    [
      "TheAIOffice:demo:staff:1:web:-1",
      JSON.stringify({ agentLimit: 5, agentTeams: [] }),
    ],
  ]);
  const original = new Map(storage);
  const { get, click } = await textGuide(t, true, {
    view: camera.view,
    projects: true,
    storage,
  });
  click("choose-web");
  const latest = () => camera.scenes.at(-1);
  const site = latest().site;
  assert.ok(site.hrSeat);
  assert.equal(latest().selectOnly, true);
  assert.equal(get("staff-count").textContent, "5/12");
  assert.match(get("team-hr-status").textContent, /En espera/);
  assert.ok(!latest().staff.some((p) => p.role === "hr"));
  click("begin-project");
  click("run-next");
  click("run-next");
  click("run-next");
  assert.equal(get("run-approve").textContent, "Llamar a RRHH");
  assert.equal(get("staff-count").textContent, "5/12");
  click("run-approve");
  assert.equal(get("run-speaker").textContent, "Clara · RRHH");
  assert.match(get("run-action").textContent, /pagos/);
  assert.equal(get("staff-count").textContent, "6/12");
  assert.equal(latest().site, site);
  assert.equal(latest().staff.filter((p) => p.role === "hr").length, 1);
  const resident = latest().staff.find((p) => p.role === "hr");
  assert.equal(resident.name, "Clara");
  const pose = latest().sample(resident);
  assert.equal(pose.place, "hr");
  assert.equal(pose.x, site.hrSeat.x);
  assert.equal(pose.z, site.hrSeat.z);
  assert.deepEqual(storage, original);
  assert.equal(camera.room.id, "hr");
  assert.ok(!get("staff-dialog").open);
  assert.equal(get("hr-card").hidden, false);
  click("inspect-project");
  assert.equal(get("hr-card").hidden, true);
  click("return-scene");
  assert.equal(get("hr-card").hidden, false);
  assert.equal(get("staff-count").textContent, "6/12");
  click("team-view");
  assert.equal(get("hr-card").hidden, true);
  click("team-view");
  assert.equal(get("hr-card").hidden, false);
  assert.equal(camera.room.id, "hr");
  click("map-open");
  assert.match(get("map-summary").textContent, /6 de 12.*6 libres/);
  const picker = get("map-select");
  picker.value = "hr";
  picker.onchange();
  assert.match(get("map-detail").textContent, /Clara.*En consulta/);
  const rooms = get("map-image").children[0].children;
  const hr = rooms.find((n) => n.getAttribute("data-zone") === "hr");
  assert.equal(hr.getAttribute("data-hr"), "active");
  assert.equal(
    rooms
      .flatMap((n) => n.children)
      .filter((s) => s.getAttribute("data-used") === "true").length,
    5,
  );
  click("map-view");
  click("run-next");
  assert.match(get("run-action").textContent, /habilidad/);
  assert.equal(get("staff-count").textContent, "5/12");
  assert.match(get("team-hr-status").textContent, /En espera/);
  assert.equal(latest().site, site);
  assert.equal(latest().staff.length, 5);
  click("overview");
  assert.equal(get("hr-card").hidden, true);
  latest().onResident();
  assert.equal(camera.room.id, "hr");
  assert.equal(get("hr-card").hidden, false);
  assert.equal(get("staff-count").textContent, "5/12");
});

test("solo Agencia web pide llamar a Clara y la llamada es obligatoria", async (t) => {
  const { get, click } = await textGuide(t, true, { projects: true });
  for (const id of ["dev", "sysadmin", "soc", "finance", "consulting", "web"]) {
    click("choose-" + id);
    click("begin-project");
    for (
      let n = 0;
      n < 8 && get("run-gate").hidden && get("run-result").hidden;
      n++
    )
      click("run-next");
    assert.equal(
      get("run-approve").textContent === "Llamar a RRHH",
      id === "web",
    );
    click("run-choice");
    if (id === "web") assert.equal(get("run-gate").hidden, false);
    assert.equal(
      get("staff-count").textContent,
      id === "consulting" ? "12/12" : "5/12",
    );
    assert.match(get("team-hr-status").textContent, /En espera/);
  }
});

test("visitar el despacho en el recorrido guiado no llama a Clara", async (t) => {
  const camera = floorCamera();
  const { get, jump } = await textGuide(t, true, { view: camera.view });
  jump(3);
  assert.equal(camera.room.id, "hr");
  assert.equal(get("staff-count").textContent, "5/12");
  assert.match(get("hr-guide").textContent, /En espera/);
});

test("el plano interactivo cuenta plazas y enfoca la sala de la planta visible sin avanzar el proyecto", async (t) => {
  const camera = floorCamera();
  const { get, click, advance, key } = await textGuide(t, false, {
    view: camera.view,
    projects: true,
  });
  click("choose-consulting");
  click("begin-project");
  click("map-open");
  assert.equal(get("map-dialog").open, true);
  advance(20);
  assert.equal(key("ArrowRight"), false);
  assert.equal(get("run-index").textContent, "1 / 10");
  assert.match(get("map-summary").textContent, /5 de 12.*7 libres.*2 salas/);
  assert.equal(get("map-select").children.length, 8);
  const svg = get("map-image").children[0];
  assert.ok(svg.getAttribute("viewBox"));
  const picker = get("map-select");
  picker.value = "moon";
  picker.onchange();
  click("map-view");
  assert.equal(get("map-dialog").open, false);
  assert.equal(camera.room.id, "moon");
  assert.equal(get("room").textContent, "Sala Luna");
  assert.equal(camera.follow, undefined);
  click("overview");
  assert.equal(camera.room.id, "all");
  click("map-open");
  click("map-edit");
  assert.equal(get("staff-dialog").open, true);
  const f = panelFields(get("staff-controls"));
  f.limit.value = "6";
  await f.save.onclick();
  click("staff-done");
  click("map-open");
  assert.match(
    get("map-summary").textContent,
    /5 de 6.*1 libre.*1 sala de reuniones/,
  );
  assert.equal(get("map-select").children.length, 6);
  assert.ok(!get("map-select").children.some((o) => o.value === "moon"));
  click("map-close");
});
test("el plano explica el mobiliario de la sala sin sumar sillas a la plantilla", async (t) => {
  const { get, click } = await textGuide(t, true, { projects: true });
  click("choose-consulting");
  const numbers = [];
  for (const limit of [12, 25, 19, 12]) {
    click("staff-open");
    const f = panelFields(get("staff-controls"));
    f.limit.value = String(limit);
    await f.save.onclick();
    click("staff-done");
    click("map-open");
    const picker = get("map-select");
    const counts = [];
    for (const [id, noun] of [
      ["sun", "sillas"],
      ["break", "asientos"],
    ]) {
      picker.value = id;
      picker.onchange();
      const words = get("map-detail").textContent;
      const count = Number(words.match(new RegExp("(\\d+) " + noun))?.[1]);
      assert.ok(count >= 3, words);
      counts.push(count);
    }
    numbers.push(counts);
    assert.equal(get("staff-count").textContent, "5/" + limit);
    click("map-close");
  }
  assert.ok(numbers[1][0] > numbers[0][0]);
  assert.ok(numbers[2][1] > numbers[0][1]);
  assert.deepEqual(numbers.at(-1), numbers[0]);
});
test("las salas de descanso se pueden recorrer y desaparecen al reducir el máximo", async (t) => {
  const camera = floorCamera();
  const { get, click } = await textGuide(t, false, {
    view: camera.view,
    projects: true,
  });
  click("choose-consulting");
  for (const limit of [13, 18, 24, 25, 100, 12]) {
    click("staff-open");
    const f = panelFields(get("staff-controls"));
    f.limit.value = String(limit);
    await f.save.onclick();
    click("staff-done");
    const n = Math.ceil(limit / 12);
    const label = n + (n === 1 ? " sala" : " salas") + " de descanso";
    assert.ok(get("map-open").getAttribute("aria-label").includes(label));
    click("map-open");
    assert.ok(get("map-summary").textContent.includes(label));
    const picker = get("map-select");
    const lounges = picker.children.filter((o) => o.value.startsWith("break"));
    assert.equal(lounges.length, n);
    const last = lounges.at(-1);
    const zone = get("map-image").children[0].children.find(
      (g) => g.getAttribute("data-zone") === last.value,
    );
    zone.onclick();
    assert.equal(picker.value, last.value);
    assert.match(get("map-detail").textContent, /descanso y café/);
    click("map-view");
    assert.equal(camera.room.id, n === 1 ? "break" : "break-" + n);
    assert.equal(
      get("room").textContent,
      n === 1 ? "Descanso" : "Descanso " + n,
    );
  }
});

test("el plano sigue disponible sin WebGL y la visita no figura como puesto adicional", async (t) => {
  const { get, click, jump } = await textGuide(t, true);
  jump(4);
  click("meeting");
  click("map-open");
  assert.equal(get("map-view").hidden, true);
  assert.match(get("map-summary").textContent, /5 de 12.*7 libres/);
  click("map-close");
  click("outbound");
  click("map-open");
  assert.match(get("map-summary").textContent, /1 de 12.*11 libres/);
  assert.equal(get("map-edit").hidden, true);
  click("map-close");
  click("meeting");
  click("map-open");
  assert.match(get("map-summary").textContent, /5 de 12.*7 libres/);
});

test("la ampliación del plano conserva la sala elegida y el texto permite localizar puestos sin 3D", async (t) => {
  const { get, click } = await textGuide(t, true, { projects: true });
  click("choose-consulting");
  click("staff-open");
  const f = panelFields(get("staff-controls"));
  f.limit.value = "100";
  await f.save.onclick();
  click("staff-done");
  click("map-open");
  const picker = get("map-select");
  picker.value = "break-9";
  picker.onchange();
  assert.match(get("map-detail").textContent, /descanso y café/);
  assert.equal(get("map-view").hidden, true);
  picker.value = "desks-17";
  picker.onchange();
  assert.match(get("map-detail").textContent, /Libres [0-9]+, [0-9]+/);
  assert.equal(get("map-image").dataset.zoom, "false");
  click("map-zoom");
  assert.equal(get("map-image").dataset.zoom, "true");
  assert.equal(picker.value, "desks-17");
  click("map-zoom");
  assert.equal(get("map-image").dataset.zoom, "false");
  const svg = get("map-image").children[0];
  const zone = svg.children.find((g) => g.getAttribute("data-zone") === "ceo");
  zone.onclick();
  assert.equal(picker.value, "ceo");
  assert.match(get("map-detail").textContent, /Dirección.*1 de 1.*Ocupado.*1/);
  click("map-close");
});

test("una confirmación abierta no puede restablecer la plantilla de otra oficina", async (t) => {
  const { get, click } = await textGuide(t, true, { projects: true });
  click("choose-consulting");
  click("staff-open");
  const f = panelFields(get("staff-controls"));
  f.team.value = "Turno";
  f.size.value = "2";
  await f.add.onclick();
  click("staff-done");
  click("staff-open");
  click("staff-reset");
  // Forzar una actualización de la vista entre la confirmación y su evento.
  click("choose-dev");
  assert.equal(get("staff-dialog").open, false);
  click("choose-consulting");
  assert.equal(get("staff-count").textContent, "7/12");
  click("staff-clear");
  assert.equal(get("staff-count").textContent, "7/12");
});
test("el cierre pendiente del panel anterior no desmonta el de la nueva planta", async (t) => {
  const { get, click } = await textGuide(t, true, { projects: true });
  click("choose-consulting");
  click("staff-open");
  click("staff-done");
  click("staff-open");
  get("staff-dialog").onclose();
  const f = panelFields(get("staff-controls"));
  assert.ok(f.team);
  f.team.value = "Edición";
  f.size.value = "1";
  await f.add.onclick();
  assert.equal(get("staff-count").textContent, "6/12");
});

test("la ida y la vuelta permanecen en la suboficina al reducir el máximo y al restablecer la plantilla", async (t) => {
  const { get, click, jump, roster } = await textGuide(t, true);
  click("choose-consulting");
  click("staff-open");
  const main = panelFields(get("staff-controls"));
  main.size.value = "2";
  main.team.value = "Compras";
  await main.add.onclick();
  click("staff-done");
  jump(2);
  const controls = (name) =>
    get("story-page").children[2].children.find((n) => n.className === name)
      .children;
  for (const [number, name] of [
    "Desarrollo",
    "Sistemas",
    "SOC",
    "Finanzas",
  ].entries()) {
    controls("departments")[number].onclick();
    for (const i of [0, 2]) {
      controls("stops")[i].onclick();
      assert.equal(get("room").textContent, "Planta de " + name);
      click("staff-open");
      const f = panelFields(get("staff-controls"));
      for (const limit of [6, 100, 5, 12, 6]) {
        f.limit.value = String(limit);
        await f.save.onclick();
        assert.equal(
          get("staff-count").textContent,
          "5/" + limit,
          name + " con " + limit,
        );
        assert.equal(get("room").textContent, "Planta de " + name);
        assert.ok(!roster().some((row) => row.includes("Compras")));
      }
      f.team.value = "Turno";
      f.size.value = "1";
      await f.add.onclick();
      assert.equal(get("staff-count").textContent, "6/6");
      click("staff-reset");
      click("staff-clear");
      assert.equal(get("staff-count").textContent, "5/12");
      click("staff-done");
      controls("stops")[1].onclick();
      assert.equal(get("staff-count").textContent, "7/12");
      assert.ok(roster().some((row) => row.includes("Compras")));
    }
  }
});
test("el cambio de máximo respeta cada cruce de planta en ambos sentidos durante el viaje", async () => {
  const { shot, chapters } = await guide();
  const { officeLayout } = await import("../src/view/site.mjs");
  const { story } = await server();
  const { frames } = story();
  const cue = chapters.find((c) => c.id === "floors");
  const visitor = { id: 9 };
  const sites = [5, 12, 100].map((n) =>
    officeLayout("demo/office/consulting", n),
  );
  const upper = officeLayout("demo/office/consulting", 12, 2);
  for (const initial of sites) {
    const route = visit(1, "both", { main: initial, upper });
    const stops = [
      route.enterMain - 0.01,
      route.enterMain + 0.01,
      route.meeting + 2.6,
      route.enterUpper - 0.01,
      route.enterUpper + 0.01,
    ];
    for (const instant of stops) {
      const scene = shot(frames, cue, 0, true, false, {
        id: "consulting",
        floor: "Sistemas",
      });
      scene.locate(initial, upper);
      scene.stop("outbound");
      // Avanzar con el mismo reloj que la guía, incluso si se alarga el viaje.
      const delta = scene.remaining - (route.duration - instant) / 1.8;
      assert.ok(delta >= 0);
      scene.step(delta);
      const expected = route.at(instant);
      assert.equal(scene.sample(visitor).floor, expected.floor);
      const phase = scene.phase;
      for (const target of sites.toReversed()) {
        scene.locate(target, upper);
        assert.equal(scene.phase, phase);
        assert.equal(scene.sample(visitor).floor, expected.floor);
      }
      scene.locate(initial, upper);
      const pose = scene.sample(visitor);
      assert.ok(Math.hypot(pose.x - expected.x, pose.z - expected.z) < 1e-5);
    }
  }
});
for (const limit of [55, 100])
  test(
    "la guía automática espera la vuelta a la planta de origen con " +
      limit +
      " puestos",
    async (t) => {
      const storage = new Map(
        [-1, 0].map((floor) => [
          "TheAIOffice:demo:staff:1:dev:" + floor,
          JSON.stringify({ agentLimit: limit, agentTeams: [] }),
        ]),
      );
      const { get, click, jump, advance, roster } = await textGuide(t, false, {
        storage,
      });
      jump(4);
      assert.equal(get("staff-count").textContent, "1/" + limit);
      click("auto");
      // El recorrido dura más cuanto más alejada esté la dirección del ascensor.
      const phases = [];
      let seconds = 0;
      while (seconds < 75 && !get("floors").hidden) {
        const phase = get("trip-status").textContent + " · " + roster().length;
        if (phases.at(-1) !== phase) phases.push(phase);
        if (roster().length === 1)
          assert.equal(get("staff-count").textContent, "1/" + limit);
        advance(1);
        seconds++;
      }
      assert.deepEqual(phases, [
        "Ida · 1",
        "Ida · 6",
        "Entrega · 6",
        "Vuelta · 6",
        "Vuelta · 1",
      ]);
      // En esta semilla la planta de 55 plazas tiene los despachos más lejos.
      const { officeLayout } = await import("../src/view/site.mjs");
      const layout = (floor) => officeLayout("demo/office/dev", limit, floor);
      const route = visit(1, "both", { main: layout(0), upper: layout(1) });
      const elapsed =
        (route.duration - Math.min(10, route.enterMain - 2.7)) / 1.8;
      assert.ok(
        seconds >= Math.max(26, elapsed) && seconds < Math.max(26, elapsed) + 2,
      );
      if (limit === 55) assert.ok(seconds > 27 && seconds < 75);
      assert.equal(get("work").hidden, false);
    },
  );

test("los controles se muestran solo si la oficina carga correctamente", async (t) => {
  const html = await readFile(
    new URL("../src/view/poc.html", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(html, /assistant-link|transfer-status/);
  for (const available of [true, false]) {
    const { get } = await textGuide(t, true, { projects: true, available });
    for (const id of ["restart", "keys", "routes"])
      assert.equal(get(id).hidden, !available, id);
  }
});

test("el zoom solo se activa cuando la vista 3D está lista y visible", async (t) => {
  const camera = floorCamera();
  let pending;
  const { get, click } = await textGuide(t, true, {
    projects: true,
    view: camera.view,
    beforeStage(node) {
      pending = node("zoom").hidden;
      node("team-view").onclick();
      node("team-view").onclick();
      pending &&= node("zoom").hidden;
    },
  });
  assert.equal(pending, true);
  assert.equal(get("zoom").hidden, false);
  click("team-view");
  assert.equal(get("zoom").hidden, true);
  click("team-view");
  assert.equal(get("zoom").hidden, false);
  camera.view.draw = () => {
    throw Error("Fallo de prueba");
  };
  click("overview");
  assert.equal(get("zoom").hidden, true);
});

test("solo Consultora TI puede modificar plantillas desde la oficina y el plano", async (t) => {
  const { click, get } = await textGuide(t, true, { projects: true });
  for (const id of [
    "dev",
    "sysadmin",
    "soc",
    "finance",
    "web",
    "consulting",
    "dev",
  ]) {
    click("choose-" + id);
    const enabled = id === "consulting";
    assert.equal(get("staff-open").hidden, !enabled, id);
    click("staff-open");
    assert.equal(Boolean(get("staff-dialog").open), enabled, id);
    if (enabled) click("staff-done");
    click("map-open");
    assert.equal(get("map-edit").hidden, !enabled, id);
    click("map-edit");
    assert.equal(Boolean(get("staff-dialog").open), enabled, id);
    if (enabled) click("staff-done");
    else click("map-close");
  }
});

test("Desarrollo llena los puestos antes y después de incorporar seis agentes", async (t) => {
  const camera = floorCamera();
  const { get, click, roster } = await textGuide(t, true, {
    view: camera.view,
    projects: true,
  });
  click("choose-consulting");
  click("begin-project");
  for (let i = 0; i < 3; i++) click("run-next");
  for (const [count, next] of [
    [12, "run-approve"],
    [18, "run-back"],
    [12, "run-next"],
    [18, "run-next"],
  ]) {
    const scene = camera.scenes.at(-1);
    assert.equal(scene.staff.length, count);
    assert.equal(roster().length, count);
    assert.equal(
      scene.staff.filter((p) => p.team === "Pruebas de carga").length,
      count - 12,
    );
    assert.ok(
      get("people").children.every(
        (row) => row.children[2].textContent === "En pruebas",
      ),
    );
    assert.equal(get("trial-count").hidden, false);
    assert.equal(get("trial-count").textContent, count + "/" + count);
    const desks = new Set();
    for (const p of scene.staff) {
      const pose = scene.sample(p);
      assert.equal(pose.action, "type");
      assert.ok(!pose.carry);
      desks.add([pose.x, pose.z].join());
    }
    assert.equal(desks.size, count);
    click("map-open");
    assert.ok(get("map-summary").textContent.includes(count + " de " + count));
    click("map-close");
    click(next);
  }
  assert.equal(get("trial-count").hidden, true);
  assert.equal(roster().length, 5);
});

test("Sistemas muestra el reparto en paralelo, lo restaura al volver y lo recoge en el acta", async (t) => {
  const camera = floorCamera();
  const { get, click, roster, key } = await textGuide(t, true, {
    projects: true,
    view: camera.view,
  });
  click("choose-sysadmin");
  click("begin-project");
  const board = get("run-teams");
  assert.ok(board && board.hidden);
  assert.equal(roster().length, 5);
  click("run-next");
  click("run-next");
  assert.equal(board.hidden, true);
  click("run-approve");
  assert.equal(board.hidden, false);
  assert.equal(get("staff-count").textContent, "11/12");
  const scene = camera.scenes.at(-1);
  assert.deepEqual(
    scene.staff.slice(5).map((p) => p.team),
    ["BBDD", "BBDD", "Servidores", "Servidores", "Logs", "Logs"],
  );
  for (const person of scene.staff.slice(5))
    assert.equal(scene.sample(person).action, "type");
  for (const lead of scene.staff.slice(2, 5)) {
    assert.equal(lead.role, "leader");
    const agents = scene.staff.filter(
      (p) => p.role === "specialist" && p.group === lead.id,
    );
    assert.equal(agents.length, 2);
    for (const agent of agents) {
      assert.equal(agent.team, lead.team);
      assert.ok(roster().includes(agent.name + " · " + lead.team));
    }
  }
  click("map-open");
  assert.match(get("map-summary").textContent, /11 de 12/);
  click("map-close");
  const tasks = () =>
    get("team-tasks").children.map((row) =>
      row.children.map((cell) => cell.textContent),
    );
  assert.deepEqual(
    tasks().map(([name]) => name),
    [
      "Lía · Team Leader de BBDD",
      "Omar · Team Leader de Servidores",
      "Ada · Team Leader de Logs",
    ],
  );
  assert.deepEqual(
    roster().slice(2, 5),
    tasks().map(([name]) => name),
  );
  click("run-back");
  assert.equal(board.hidden, true);
  assert.equal(roster().length, 5);
  click("run-next");
  click("run-next");
  const replica = tasks();
  assert.ok(replica.every(([, task]) => task.includes("BD-B")));
  assert.equal(camera.follow, undefined);
  assert.equal(camera.room.id, "all");
  assert.equal(get("trial-count").hidden, false);
  assert.equal(get("trial-count").textContent, "11/12");
  const details = replica.flatMap((row) => row.slice(2));
  assert.equal(details.length, 6);
  assert.equal(new Set(details.map((line) => line.split(" · ")[0])).size, 6);
  for (const line of details)
    assert.ok(
      get("people").children.some(
        (row) =>
          line ===
          row.children[1].textContent.split(" · ")[0] +
            " · " +
            row.children[2].textContent,
      ),
    );
  click("run-next");
  const supervision = tasks();
  assert.match(supervision[1][1], /espera/i);
  key("ArrowLeft");
  assert.deepEqual(tasks(), replica);
  click("guide-mode");
  assert.equal(board.hidden, true);
  click("project-mode");
  assert.equal(board.hidden, false);
  assert.deepEqual(tasks(), replica);
  click("run-next");
  click("run-next");
  assert.ok(tasks().every(([, task]) => task.includes("BD-A")));
  click("run-history");
  const report = get("record-content").textContent;
  for (const [name, task] of [...replica, ...supervision, ...tasks()])
    assert.ok(report.includes(name + " · " + task));
  for (const line of details) assert.ok(report.includes(line));
  click("record-close");
  click("run-next");
  assert.equal(board.hidden, true);
  assert.equal(roster().length, 5);
  assert.equal(get("trial-count").hidden, true);
  click("run-back");
  assert.equal(roster().length, 11);
  click("run-next");
  click("run-choice");
  assert.equal(board.hidden, true);
  click("begin-project");
  click("run-next");
  click("run-next");
  click("run-approve");
  click("choose-dev");
  click("begin-project");
  assert.equal(board.hidden, true);
});

test("al aplazar Sistemas sin WebGL no se forman los equipos temporales", async (t) => {
  const { get, click } = await textGuide(t, true, { projects: true });
  click("choose-sysadmin");
  click("begin-project");
  click("run-next");
  click("run-next");
  click("run-choice");
  assert.equal(get("run-teams")?.hidden, true);
  click("run-history");
  const report = get("record-content").textContent;
  assert.doesNotMatch(report, /Team Leader/);
  assert.doesNotMatch(report, /v5|09:07|09:12/);
});

test("Desarrollo muestra la delegación de la CEO al Team Leader y de este a sus agentes", async (t) => {
  const { get, click, roster } = await textGuide(t, true, { projects: true });
  click("choose-dev");
  click("begin-project");
  assert.equal(get("run-speaker").textContent, "Vera · CEO");
  assert.match(get("run-action").textContent, /Nico.*Team Leader/);
  assert.match(get("run-artifact").textContent, /CEO → Team Leader/);
  click("run-next");
  assert.equal(get("run-speaker").textContent, "Nico · Team Leader");
  assert.deepEqual(roster().slice(1, 4), [
    "Nico · Team Leader",
    "Lía · Desarrollo",
    "Omar · Pruebas",
  ]);
  assert.match(get("run-artifact").textContent, /Team Leader → Agentes/);
  click("run-history");
  const report = get("record-content").textContent;
  assert.match(
    report,
    /Vera · CEO[\s\S]*Nico · Team Leader[\s\S]*Lía · .*formulario[\s\S]*Omar · .*pruebas/,
  );
});
