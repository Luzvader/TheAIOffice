import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = (name) =>
  readFile(new URL("../src/view/" + name, import.meta.url), "utf8");
const profile = {
  id: "agent",
  label: "Agente de prueba",
  model: "local-1",
  origin: "http://127.0.0.1:8080",
  remote: false,
  maxTokens: 400,
  fingerprint: "profile-a",
};
const success = {
  text: "<b>Resultado de prueba</b>",
  usage: { input: 7, output: 12 },
  model: "local-1",
  provider: "agent",
  truncated: false,
};
const ticket = {
  ticket: "example-ticket",
  messages: [
    { role: "system", content: "Instrucción de prueba" },
    { role: "user", content: "Texto exacto <img>" },
  ],
  expiresIn: 120,
};

function element() {
  return {
    value: "",
    children: [],
    textContent: "",
    hidden: false,
    files: [],
    append(...items) {
      this.children.push(...items);
    },
    replaceChildren(...items) {
      this.children = items;
      this.textContent = "";
    },
    setAttribute(name, value) {
      this[name] = value;
    },
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
    focus() {},
    scrollIntoView() {},
    click() {
      return this.onclick?.({ preventDefault() {} });
    },
  };
}

async function setup({
  hash = "#access=ficticio",
  connection = null,
  book,
  send = () => success,
} = {}) {
  const { mountAssistant } = await import("../src/view/assistant.mjs");
  const html = await source("assistant.html");
  const els = new Map(
    Array.from(html.matchAll(/\bid="([^"]+)"/g), ([, id]) => [id, element()]),
  );
  const get = (id) => {
    assert.ok(els.has(id), id);
    return els.get(id);
  };
  for (const id of ["role", "provider"])
    get(id).value = id === "role" ? "ceo" : "builtin";
  const calls = [],
    events = {};
  const page = {
    location: { hash, pathname: "/asistente" },
    history: {
      replaceState(a, b, url) {
        page.location.hash = url.includes("#")
          ? url.slice(url.indexOf("#"))
          : "";
      },
    },
    addEventListener(key, fn) {
      events[key] = fn;
    },
    confirm: () => true,
  };
  const root = { getElementById: get, createElement: element };
  const request = async (url, options) => {
    assert.doesNotMatch(page.location.hash, /access/);
    const call = {
      url,
      body: options.body && JSON.parse(options.body),
      options,
    };
    calls.push(call);
    const data =
      url === "/assistant/config" ? { connection } : await send(call);
    return Response.json(data, { status: data.error ? 400 : 200 });
  };
  const opened = [];
  const factory = () => ({
    exists: async () => true,
    unlock: async (...args) => {
      opened.push(args);
      return book;
    },
    create: async () => book,
    restore: async () => book,
  });
  await mountAssistant({
    root,
    page,
    request,
    loadBrain: async () => ({ createBrain: factory }),
  });
  const click = (id) => get(id).click();
  const change = (id, value) => {
    const el = get(id);
    el.value = value;
    return el.onchange?.();
  };
  const submit = (id) => get(id).onsubmit({ preventDefault() {} });
  const unlock = async () => {
    click("open-book");
    get("book-name").value = "demo";
    get("password").value = "frase de ensayo";
    await submit("access-form");
    assert.equal(get("password").value, "");
    assert.equal(opened.length, 1);
  };
  return { get, click, change, submit, unlock, calls, events, page };
}

test("la guía enlaza al caso actual, sin cargar la memoria, y el asistente enlaza de vuelta", async () => {
  const guide = await source("poc.html");
  assert.match(guide, /href="\/asistente#dev"/);
  const js = await source("poc.mjs");
  assert.match(js, /["']\/asistente#["'] \+ story.id/);
  assert.doesNotMatch(js, /brain\.mjs/);
  const html = await source("assistant.html");
  for (const path of ["/assistant.css", "/assistant.mjs", "/#dev"])
    assert.ok(html.includes(path));
  for (const flag of ["--nvidia", "--ollama", "--lm-studio", "--agent"])
    assert.ok(html.includes(flag));
  assert.doesNotMatch(
    await source("assistant.mjs"),
    /innerHTML|localStorage|sessionStorage|document\.cookie/,
  );
});

test("siete casos con ejemplos distintos y ejecución local sin credenciales ni historial", async () => {
  const { get, change, calls, click, submit } = await setup({ hash: "#soc" });
  assert.equal(get("case").value, "soc");
  const examples = new Set();
  for (const id of [
    "dev",
    "sysadmin",
    "soc",
    "finance",
    "personal",
    "web",
    "consulting",
  ]) {
    await change("case", id);
    assert.equal(get("prompt").value, "");
    assert.equal(get("guide").href, "/#" + id);
    click("example");
    examples.add(get("prompt").value);
  }
  assert.equal(examples.size, 7);
  await change("role", "auditor");
  const prompt = get("prompt").value;
  await submit("request-form");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, "/assistant/run");
  assert.deepEqual(calls[1].body, {
    caseId: "consulting",
    role: "auditor",
    provider: "builtin",
    prompt,
    notes: [],
  });
  assert.equal(
    new Headers(calls[1].options.headers).has("X-Office-Session"),
    false,
  );
  assert.equal(get("answer").textContent, success.text);
  assert.match(get("usage").textContent, /7.*12/);
});

test("el acceso se retira antes de consultar y cada envío usa una sola autorización", async () => {
  const { get, change, calls, page, click, submit } = await setup({
    connection: profile,
    send: ({ url }) =>
      url.endsWith("prepare") ? ticket : { ...success, truncated: true },
  });
  assert.doesNotMatch(page.location.hash, /access/);
  assert.equal(
    new Headers(calls[0].options.headers).get("X-Office-Session"),
    "ficticio",
  );
  await change("provider", "agent");
  get("prompt").value = "Mi ejemplo";
  await submit("request-form");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, "/assistant/prepare");
  assert.equal(get("approval").open, true);
  assert.match(get("destination").textContent, /local-1/);
  assert.match(get("destination").textContent, /127\.0\.0\.1/);
  const messages = get("messages")
    .children.map((node) => node.textContent)
    .join(" ");
  for (const { content } of ticket.messages)
    assert.ok(messages.includes(content));
  await Promise.all([click("confirm-send"), click("confirm-send")]);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[2].body, { ...calls[1].body, ticket: ticket.ticket });
  assert.equal(calls[2].url, "/assistant/run");
  assert.equal(get("partial").hidden, false);
  assert.equal(get("messages").children.length, 0);
});

test("cancelar la revisión, cambiar el texto o expirar el permiso no reenvía el encargo", async () => {
  const { get, change, calls, click, submit } = await setup({
    connection: profile,
    send: ({ url }) =>
      url.endsWith("prepare") ? ticket : { error: "EXPIRED" },
  });
  await change("provider", "agent");
  click("example");
  await submit("request-form");
  click("decline");
  click("confirm-send");
  assert.equal(calls.length, 2);
  await submit("request-form");
  get("prompt").value = "Otro texto";
  get("prompt").oninput();
  click("confirm-send");
  assert.equal(calls.length, 3);
  await submit("request-form");
  await click("confirm-send");
  assert.equal(calls.length, 5);
  assert.match(get("notice").textContent, /caduc/i);
  assert.equal(get("provider").value, "agent");
});

test("doble envío, cancelación y cambio de caso descartan resultados tardíos", async () => {
  let finish;
  const { get, calls, click, change, submit } = await setup({
    send: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  for (const action of [() => click("cancel"), () => change("case", "soc")]) {
    click("example");
    const pending = submit("request-form");
    const count = calls.length;
    await submit("request-form");
    assert.equal(calls.length, count);
    await action();
    assert.ok(calls.at(-1).options.signal.aborted);
    finish(success);
    await pending;
    assert.equal(get("answer").textContent, "");
  }
  assert.equal(get("prompt").value, "");
});

test("solo se envían notas explícitas del caso y bloquear borra el contexto", async () => {
  let locked = false;
  const notes = ["uno", "dos", "tres", "cuatro"].map((text, id) => ({
    id: String(id),
    text,
    updatedAt: 123,
  }));
  const book = {
    list: async (id) => (id === "dev" ? notes : []),
    lock() {
      locked = true;
    },
  };
  const { unlock, calls, click, get, change, submit } = await setup({ book });
  await unlock();
  const inputs = get("notes").children.map(
    (row) => row.children[0].children[0],
  );
  for (const node of inputs) {
    node.checked = true;
    node.onchange();
  }
  assert.equal(inputs[3].checked, false);
  click("example");
  await submit("request-form");
  assert.deepEqual(calls.at(-1).body.notes, ["uno", "dos", "tres"]);
  await change("case", "web");
  assert.equal(get("notes").children.length, 0);
  click("example");
  await submit("request-form");
  assert.deepEqual(calls.at(-1).body.notes, []);
  click("lock");
  assert.equal(locked, true);
  assert.equal(get("prompt").value, "");
  assert.equal(get("answer").textContent, "");
  assert.equal(get("workspace").hidden, true);
});

test("el bloqueo invalida una búsqueda en curso y cierra los datos al salir de la página", async () => {
  let finish;
  const book = {
    list: async (id, q) =>
      q
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : [],
    lock() {},
  };
  const { unlock, get, events, click } = await setup({ book });
  await unlock();
  click("example");
  get("search").value = "ensayo";
  const running = get("search").oninput();
  events.pagehide();
  finish([{ id: "a", text: "Nota antigua", updatedAt: 123 }]);
  await running;
  assert.equal(get("notes").children.length, 0);
  assert.equal(get("search").value, "");
  assert.equal(get("prompt").value, "");
});
