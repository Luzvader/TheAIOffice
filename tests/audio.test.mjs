import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chapters, staff, sample } from "../src/view/day.mjs";

test("la oficina sirve el mezclador, los instrumentos y los controles independientes", async () => {
  const { asset } = await import("../examples/office.mjs");
  const page = readFileSync(asset("/"), "utf8");
  for (const id of [
    "effects",
    "music",
    "effects-level",
    "music-level",
    "music-style",
  ])
    assert.ok(page.includes('id="' + id + '"'), id);
  for (const name of ["audio-panel", "audio", "sounds", "score"])
    assert.ok(asset("/" + name + ".mjs"), name);
  assert.ok(asset("/audio.css"));
  assert.equal(asset("/audio.wav"), undefined);
});

test("la mezcla sigue las salas, agrupa agentes y evita conversaciones en solitario", async () => {
  const { layers } = await import("../src/view/audio.mjs");
  const chapter = (room) =>
    staff.map((p) => sample(p, chapters.find((c) => c.room === room).time));
  const meeting = chapter("ceo");
  const near = layers(meeting, "ceo"),
    far = layers(meeting, "desks");
  assert.ok(near.talk > far.talk && far.talk > 0);
  assert.ok(far.type > near.type && near.type > 0);
  assert.ok(near.sip > 0);
  assert.deepEqual(layers([...meeting, ...meeting], "ceo"), near);
  assert.ok(layers(chapter("desks")).type > 0);
  assert.ok(layers(chapter("break")).coffee > 0);
  assert.deepEqual(
    layers([
      { action: "talk", place: "sun" },
      { action: "talk", place: "moon" },
      { action: "walk" },
      { action: "stand" },
    ]),
    {},
  );
  assert.deepEqual(layers([{ action: "check", place: "desks" }]), { check: 1 });
  assert.deepEqual(layers([]), {});
});

test("tres partituras distintas tienen variación, pulso estable y muestras sin recorte", async () => {
  const { measure } = await import("../src/view/score.mjs");
  const { render } = await import("../src/view/sounds.mjs");
  const sounds = new Set(["voice", "reply", "keys", "click", "pour", "cup"]);
  const tempos = new Set();
  for (const [style, signature] of [
    ["standard", "felt"],
    ["lofi", "kick"],
    ["jazz", "brush"],
  ]) {
    const first = measure(style, 0);
    tempos.add(first.duration);
    assert.ok(first.notes.some((n) => n.sound === signature));
    assert.notDeepEqual(first, measure(style, 8));
    for (let i = 0; i < 64; i++) {
      const { notes, duration } = measure(style, i);
      assert.equal(first.duration, duration);
      assert.ok(notes.length > 2 && notes.length < 40);
      for (const { sound, time, level, rate } of notes) {
        assert.ok(
          time >= 0 &&
            time < duration &&
            level > 0 &&
            level < 1 &&
            rate > 0 &&
            rate < 4,
        );
        sounds.add(sound);
      }
    }
  }
  assert.equal(tempos.size, 3);
  for (const name of sounds) {
    const data = render(name);
    assert.ok(data instanceof Float32Array);
    assert.ok(
      data.every((v) => Number.isFinite(v) && Math.abs(v) < 1),
      name,
    );
    assert.ok(
      data.some((v) => Math.abs(v) > 0.05),
      name,
    );
    assert.ok(Math.abs(data[0]) + Math.abs(data.at(-1)) < 0.001, name);
  }
});

function rig() {
  const sources = [],
    timers = new Set(),
    timeouts = new Set();
  const clock = {
    setInterval(fn) {
      timers.add(fn);
      return fn;
    },
    clearInterval(fn) {
      timers.delete(fn);
    },
    setTimeout(fn) {
      timeouts.add(fn);
      return fn;
    },
    clearTimeout(fn) {
      timeouts.delete(fn);
    },
  };
  const gain = () => ({
    value: 0,
    setTargetAtTime(v) {
      this.value = v;
    },
  });
  const ctx = {
    currentTime: 0,
    state: "suspended",
    destination: {},
    async resume() {
      this.state = "running";
    },
    async close() {
      this.state = "closed";
    },
    async suspend() {
      this.state = "suspended";
    },
    createGain() {
      return {
        gain: gain(),
        connect(to) {
          this.to = to;
        },
      };
    },
    createStereoPanner() {
      return {
        pan: gain(),
        connect(to) {
          this.to = to;
        },
      };
    },
    createBuffer(channels, size) {
      const samples = new Float32Array(size);
      return {
        getChannelData() {
          return samples;
        },
      };
    },
    createBufferSource() {
      return {
        playbackRate: {},
        connect(to) {
          this.to = to;
        },
        start(time) {
          this.startTime = time;
          sources.push(this);
        },
        stop(time) {
          this.end = time;
        },
      };
    },
  };
  return {
    ctx,
    clock,
    sources,
    timers,
    step(dt) {
      ctx.currentTime += dt;
      for (const fn of timeouts) fn();
      timeouts.clear();
      for (const fn of timers) fn();
    },
  };
}

test("un reloj compartido, sin arranque automático, solapes de estilo ni sonidos atrasados", async () => {
  const { soundtrack } = await import("../src/view/audio.mjs");
  const { ctx, clock, sources, timers, step } = rig();
  let created = 0,
    scene = { type: 1 };
  const { mix } = soundtrack(
    () => scene,
    assert.fail,
    () => {
      created++;
      return ctx;
    },
    clock,
  );
  mix({ music: 0, effects: 0 });
  assert.equal(created, 0);
  mix({ music: 0, effects: 0.4 });
  step(0.2);
  assert.equal(created, 1);
  assert.equal(sources.length, 1);
  const keys = sources[0];
  const both = { style: "standard", music: 0.5, effects: 0.4 };
  mix(both);
  step(0.1);
  const piano = sources.slice(1);
  assert.ok(piano.length > 2);
  mix({ ...both, music: 0.2 });
  step(0.1);
  assert.equal(sources.length, piano.length + 1);
  assert.equal(timers.size, 1);
  mix({ ...both, style: "jazz" });
  assert.ok(piano.every((s) => s.end <= ctx.currentTime + 0.12));
  assert.equal(keys.end, undefined);
  mix({ music: 0, effects: 0.4 });
  assert.ok(sources.slice(1).every((s) => s.end !== undefined));
  scene = {};
  step(1);
  const before = sources.length;
  step(20);
  assert.equal(sources.length, before);
  scene = { talk: 1, coffee: 1, check: 1, sip: 1 };
  step(0.2);
  assert.equal(sources.length, before + 4);
  mix(both);
  mix({ ...both, effects: 0 });
  assert.ok(
    sources.slice(before, before + 4).every((s) => s.end !== undefined),
  );
  const n = sources.length;
  step(50);
  assert.ok(sources.length > n && sources.length - n < 40);
  assert.ok(sources.slice(n).every((s) => s.startTime >= ctx.currentTime));
  mix({ music: 0, effects: 0 });
  step(1);
  assert.equal(timers.size, 0);
  assert.equal(ctx.state, "suspended");
  assert.ok(sources.every((s) => s.end !== undefined));
  mix(both);
  assert.equal(ctx.state, "running");
  assert.equal(created, 1);
});

test("un contexto no disponible o bloqueado deja la oficina en silencio", async () => {
  const { soundtrack } = await import("../src/view/audio.mjs");
  for (const blocked of [false, true]) {
    const { ctx, clock, timers } = rig();
    let errors = 0;
    ctx.resume = async () => {
      throw new Error();
    };
    const { mix } = soundtrack(
      () => ({}),
      () => errors++,
      () => {
        if (!blocked) throw new Error();
        return ctx;
      },
      clock,
    );
    mix({ style: "lofi", music: 0.5, effects: 0 });
    await Promise.resolve();
    assert.equal(errors, 1);
    assert.equal(timers.size, 0);
  }
});

test("la pérdida de la escena detiene el reloj incluso después de arrancar", async () => {
  const { soundtrack } = await import("../src/view/audio.mjs");
  const { ctx, clock, timers, step } = rig();
  let errors = 0,
    available = true;
  const { mix } = soundtrack(
    () => {
      if (!available) throw new Error();
      return { talk: 1 };
    },
    () => errors++,
    () => ctx,
    clock,
  );
  mix({ music: 0, effects: 0.4 });
  available = false;
  step(0.2);
  assert.equal(errors, 1);
  assert.equal(timers.size, 0);
});

test("se puede recuperar un contexto interrumpido sin duplicar la música", async () => {
  const { soundtrack } = await import("../src/view/audio.mjs");
  const { ctx, clock, timers, sources } = rig();
  const { mix } = soundtrack(
    () => ({}),
    assert.fail,
    () => ctx,
    clock,
  );
  mix({ style: "standard", music: 0.3, effects: 0 });
  const count = sources.length;
  ctx.state = "interrupted";
  mix({ style: "standard", music: 0.6, effects: 0 });
  assert.equal(ctx.state, "running");
  assert.equal(sources.length, count);
  assert.equal(timers.size, 1);
});

test("desmontar cancela el reloj y cierra el contexto sin reactivarlo", async () => {
  const { soundtrack } = await import("../src/view/audio.mjs");
  const { ctx, clock, sources, timers, step } = rig();
  let closed = 0;
  ctx.close = async () => {
    closed++;
    ctx.state = "closed";
  };
  const player = soundtrack(
    () => ({ type: 1 }),
    assert.fail,
    () => ctx,
    clock,
  );
  const options = { music: 0.3, style: "lofi", effects: 0.4 };
  const { mix } = player;
  mix(options);
  const count = sources.length;
  player.dispose();
  player.dispose();
  mix(options);
  step(10);
  assert.equal(timers.size, 0);
  assert.equal(closed, 1);
  assert.equal(ctx.state, "closed");
  assert.equal(sources.length, count);
});

test("las voces se alternan con separación estéreo suave", async () => {
  const { soundtrack } = await import("../src/view/audio.mjs");
  const { ctx, clock, sources, step } = rig();
  const player = soundtrack(
    () => ({ talk: 1 }),
    assert.fail,
    () => ctx,
    clock,
  );
  player.mix({ effects: 0.5, music: 0 });
  step(2);
  const pans = sources.map((s) => s.to.to.pan?.value);
  assert.ok(pans[0] < 0 && pans[1] > 0);
  assert.ok(pans.every((p) => Math.abs(p) < 0.4));
  player.dispose();
});
