import test from "node:test";
import assert from "node:assert/strict";
import {
  sendDraft,
  receiveDraft,
  isDraftLink,
} from "../src/view/poc-handoff.mjs";

const draft = { caseId: "web", prompt: "  Pan de prueba 🥖\n<texto>  " };
const routes = { office: "/", assistant: "/asistente" };
const origin = "http://localhost:4174";
const token = "b".repeat(48);

function tabs(t) {
  const prior = Object.getOwnPropertyDescriptor(globalThis, "window");
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, "window", prior);
    else delete globalThis.window;
  });
  const channels = new Set(),
    posts = [],
    opened = [],
    pages = [];
  class Channel {
    constructor(name) {
      this.name = name;
      channels.add(this);
    }
    postMessage(data) {
      assert.ok(channels.has(this));
      posts.push(structuredClone(data));
      for (const other of channels) {
        if (other !== this && this.name === other.name) {
          const message = structuredClone(data);
          queueMicrotask(() => other.onmessage?.({ data: message, origin }));
        }
      }
    }
    close() {
      channels.delete(this);
    }
  }
  function visit(url = "/") {
    const listeners = new Set(),
      timers = new Set();
    const page = {
      crypto: globalThis.crypto,
      BroadcastChannel: Channel,
      location: new URL(url, origin),
      history: {
        replaceState(_state, _title, href) {
          page.location = new URL(href, origin);
        },
      },
      open(...args) {
        opened.push(args);
        return null;
      },
      addEventListener(type, fn) {
        assert.equal(type, "pagehide");
        listeners.add(fn);
      },
      removeEventListener(type, fn) {
        assert.equal(type, "pagehide");
        listeners.delete(fn);
      },
      setTimeout(fn, ms) {
        assert.ok(ms > 0 && ms <= 10000);
        timers.add(fn);
        return fn;
      },
      clearTimeout(fn) {
        timers.delete(fn);
      },
      expire() {
        for (const fire of timers) fire();
      },
      hide() {
        for (const fire of listeners) fire();
      },
      check() {
        assert.equal(timers.size + listeners.size, 0);
      },
    };
    pages.push(page);
    globalThis.window = page;
    return page;
  }
  function clean() {
    assert.equal(channels.size, 0);
    for (const page of pages) page.check();
  }
  return { visit, clean, opened, posts, channels };
}

test("abre en el clic, espera a la otra pestaña y solo confirma la recepción exacta", async (t) => {
  const { visit, clean, opened, posts } = tabs(t);
  for (const [destination, path] of Object.entries(routes)) {
    visit(destination === "office" ? "/asistente#web" : "/#web");
    const payload = { ...draft };
    const sent = sendDraft(destination, payload);
    payload.prompt = "Cambio posterior";
    const [href, target, features] = opened.at(-1);
    assert.equal(target, "_blank");
    assert.equal(features, "noopener,noreferrer");
    assert.equal(href.split("#")[0], path);
    const page = visit(href);
    assert.match(page.location.hash, /^#draft=[a-f0-9]{48}$/);
    assert.equal(isDraftLink(), true);
    assert.deepEqual(posts, []);
    const applied = [];
    const received = receiveDraft(destination, (value) => {
      applied.push({ value, types: posts.map((m) => m.type) });
      return true;
    });
    assert.equal(page.location.hash, "");
    assert.equal(isDraftLink(), false);
    assert.equal(await receiveDraft(destination), null);
    assert.deepEqual(await received, draft);
    assert.deepEqual(applied, [{ value: draft, types: ["ready", "draft"] }]);
    assert.equal(await sent, true);
    assert.deepEqual(
      posts.map((m) => m.type),
      ["ready", "draft", "ack"],
    );
    assert.equal(
      posts.filter((m) => JSON.stringify(m).includes("Pan de prueba")).length,
      1,
    );
    posts.length = 0;
    clean();
    const again = visit(href);
    const stale = receiveDraft(destination, () => true);
    again.expire();
    await assert.rejects(stale);
    posts.length = 0;
    clean();
  }
});

test("siete entregas simultáneas quedan aisladas incluso en orden inverso", async (t) => {
  const { visit, opened, clean, channels } = tabs(t);
  const items = [
    "dev",
    "sysadmin",
    "soc",
    "finance",
    "personal",
    "web",
    "consulting",
  ].map((caseId, i) => ({
    caseId,
    prompt: i ? "Caso " + i : "🌐".repeat(2000),
  }));
  visit("/asistente");
  const pending = items.map((item) => sendDraft("office", item));
  assert.equal(new Set(opened.map(([url]) => url)).size, items.length);
  assert.equal(new Set([...channels].map((c) => c.name)).size, items.length);
  for (const [i, [url]] of [...opened.entries()].reverse()) {
    visit(url);
    assert.deepEqual(await receiveDraft("office", () => true), items[i]);
  }
  assert.ok((await Promise.all(pending)).every(Boolean));
  clean();
});

test("rechaza datos adicionales, texto inválido y destinos desconocidos sin abrir pestañas", async (t) => {
  const { visit, opened, clean } = tabs(t);
  visit("/");
  for (const d of [
    null,
    [],
    {},
    { ...draft, notes: [] },
    { ...draft, [Symbol()]: 42 },
    { ...draft, caseId: "constructor" },
    ...[null, 1, "", " \t\n", "\ud800", "🌐".repeat(2001)].map((prompt) => ({
      ...draft,
      prompt,
    })),
  ]) {
    assert.equal(await sendDraft("assistant", d), false);
  }
  for (const id of ["toString", "other", null, ["office"]]) {
    assert.equal(await sendDraft(id, draft), false);
  }
  assert.deepEqual(opened, []);
  clean();
});

test("respeta enlaces ordinarios y consume el identificador incluso si la ruta o el enlace fallan", async (t) => {
  const { visit, posts, clean } = tabs(t);
  for (const hash of ["", "#access=example", "#dev", "#personal", "#drafts"]) {
    const page = visit("/asistente" + hash);
    assert.equal(isDraftLink(), false);
    assert.equal(await receiveDraft("assistant"), null);
    assert.equal(page.location.hash, hash);
  }
  for (const [url, id] of [
    ["/#draft=", "office"],
    ["/#draft=abc", "office"],
    ["/#draft=" + token + "&access=x", "office"],
    ["/asistente#draft=" + token, "office"],
    ["/#draft=" + token, "constructor"],
  ]) {
    const page = visit(url);
    assert.ok(isDraftLink());
    const result = receiveDraft(id, () => true);
    assert.equal(page.location.hash, "");
    await assert.rejects(result);
  }
  assert.deepEqual(posts, []);
  clean();
});

test("ignora orígenes, destinos y confirmaciones ajenos y nunca repite el contenido", async (t) => {
  const { visit, posts, channels, clean } = tabs(t);
  const page = visit();
  const result = sendDraft("assistant", draft);
  const [ch] = channels;
  const ready = { type: "ready", destination: "assistant", receiver: token };
  const deliver = (data, source = origin) =>
    ch.onmessage({ data, origin: source });
  deliver(null);
  deliver({ ...ready, type: "ack" });
  deliver({ ...ready, destination: "office" });
  deliver(ready, "https://example.invalid");
  deliver({ ...ready, receiver: "x" });
  assert.equal(posts.length, 0);
  deliver(ready);
  deliver(ready);
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].draft, draft);
  deliver({ ...posts[0], type: "ack", receiver: "a".repeat(48) });
  deliver({ ...ready, type: "ack", receipt: "x" });
  page.expire();
  assert.equal(await result, false);
  clean();
});

test("un mensaje erróneo o con adjuntos nunca se confirma ni se muestra", async (t) => {
  const { visit, posts, channels, clean } = tabs(t);
  for (const extra of [{ draft: { ...draft, notes: [] } }, { receipt: "" }]) {
    visit("/#draft=" + token);
    const result = receiveDraft("office", () => true);
    const [ch] = channels;
    const message = {
      ...posts.at(-1),
      type: "draft",
      receipt: token,
      draft,
      ...extra,
    };
    ch.onmessage({ origin, data: { ...message, receiver: "c".repeat(48) } });
    ch.onmessage({ origin, data: message });
    await assert.rejects(result);
    assert.ok(posts.every((m) => m.type === "ready"));
    clean();
  }
});

test("cierra los recursos al abandonar, perder el canal o fallar el navegador", async (t) => {
  const { visit, channels, clean } = tabs(t);
  for (const incoming of [false, true]) {
    for (const mode of [
      "hide",
      "expire",
      "messageerror",
      "channel",
      "crypto",
      "post",
      ...(incoming ? [] : ["open"]),
    ]) {
      const page = visit(incoming ? "/#draft=" + token : "/asistente");
      if (mode === "crypto") page.crypto = undefined;
      if (mode === "channel") page.BroadcastChannel = undefined;
      if (mode === "open")
        page.open = () => {
          throw new Error();
        };
      if (mode === "post")
        page.BroadcastChannel = class extends page.BroadcastChannel {
          postMessage() {
            throw new Error();
          }
        };
      const result = incoming
        ? receiveDraft("office", () => true)
        : sendDraft("office", draft);
      const [ch] = channels;
      if (mode === "hide") page.hide();
      if (mode === "expire") page.expire();
      if (mode === "messageerror") ch.onmessageerror();
      if (mode === "post" && !incoming)
        ch.onmessage({
          origin,
          data: { type: "ready", destination: "office", receiver: token },
        });
      if (incoming) await assert.rejects(result);
      else assert.equal(await result, false);
      clean();
    }
  }
});

test("una entrega descartada o pendiente nunca se confirma al emisor", async (t) => {
  const { visit, opened, posts, clean } = tabs(t);
  for (const apply of [
    undefined,
    null,
    () => false,
    () => undefined,
    () => 1,
    () => "true",
    () => ({}),
    () => Promise.resolve(true),
    async () => {
      throw new Error("Fallo fuera del contrato síncrono");
    },
    () => {
      throw new Error("Fallo al aplicar");
    },
  ]) {
    const source = visit("/");
    const sent = sendDraft("assistant", draft);
    const target = visit(opened.at(-1)[0]);
    const received = receiveDraft("assistant", apply);
    assert.equal(target.location.hash, "");
    await assert.rejects(received);
    assert.equal(
      posts.some((message) => message.type === "ack"),
      false,
    );
    if (typeof apply !== "function") assert.deepEqual(posts, []);
    source.expire();
    assert.equal(await sent, false);
    posts.length = 0;
    clean();
  }
});

test("aplica una sola vez incluso ante una entrega duplicada durante la aplicación o tras el cierre", async (t) => {
  const { visit, channels, posts, clean } = tabs(t);
  visit("/#draft=" + token);
  let count = 0;
  const received = receiveDraft("office", (value) => {
    count++;
    if (count === 1) deliver(event);
    value.prompt = "Copia local";
    return true;
  });
  const [ch] = channels;
  const deliver = ch.onmessage;
  const event = {
    origin,
    data: { ...posts[0], type: "draft", receipt: token, draft },
  };
  deliver(event);
  deliver(event);
  assert.deepEqual(await received, draft);
  assert.equal(count, 1);
  assert.deepEqual(
    posts.map((m) => m.type),
    ["ready", "ack"],
  );
  clean();
});

test("el cierre o la caducidad durante la aplicación impiden confirmar el texto", async (t) => {
  const { visit, channels, posts, clean } = tabs(t);
  for (const reason of ["hide", "expire", "messageerror"]) {
    const page = visit("/#draft=" + token);
    let count = 0;
    const received = receiveDraft("office", () => {
      count++;
      if (reason === "messageerror") ch.onmessageerror();
      else page[reason]();
      return true;
    });
    const [ch] = channels;
    ch.onmessage({
      origin,
      data: { ...posts.at(-1), type: "draft", receipt: token, draft },
    });
    await assert.rejects(received);
    assert.equal(count, 1);
    assert.ok(posts.every((message) => message.type === "ready"));
    clean();
  }
});
