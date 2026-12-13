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
  const { frames, budget } = story();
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
  assert.deepEqual(story(), { frames, budget });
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
    "simulaci",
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
  const assets = [
    "/poc.mjs",
    "/tour.mjs",
    "/poc.css",
    "/stage.mjs",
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
