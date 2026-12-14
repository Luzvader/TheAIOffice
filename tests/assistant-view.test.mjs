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
  budget: {
    mode: "efficient",
    maxTokens: 320,
    inputChars: 39,
    fullInputChars: 72,
    duplicateNotes: 0,
    excerptedNotes: [],
  },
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

const firstAccess = "A".repeat(43);
const nextAccess = "a_b-".repeat(10) + "123";

async function setup({
  hash = "#access=" + firstAccess,
  connection = null,
  book,
  send = () => success,
  brain = {},
  transfer,
  duringMount,
  beforeMount,
} = {}) {
  const { mountAssistant } = await import("../src/view/assistant.mjs");
  const html = await source("assistant.html");
  const els = new Map(
    Array.from(html.matchAll(/<[^>]*\bid="([^"]+)"[^>]*>/g), ([tag, id]) => [
      id,
      { ...element(), hidden: /\shidden\b/.test(tag) },
    ]),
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
    // Match fetch's rejection of characters forbidden in an HTTP header.
    new Headers(options.headers);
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
    ...brain,
  });
  beforeMount?.({ get, page });
  const mounted = mountAssistant({
    root,
    page,
    request,
    transfer,
    loadBrain: async () => ({ createBrain: factory }),
  });
  duringMount?.({ get, events, page });
  await mounted;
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

test("oculta el formulario y la vuelta a la oficina hasta preparar el primer envío", async () => {
  const html = await source("assistant.html");
  const main = html.match(/<main\b[^>]*>[\s\S]*?<\/main>/)[0];
  assert.match(main, /^<main\b[^>]*\shidden\b[^>]*>/);
  assert.match(main, /id="request-form"[\s\S]*id="send"/);
  assert.match(html, /id="loading" role="status">[^<]+</);
  let first;
  const { get, calls } = await setup({
    hash: "#web",
    transfer: await import("../src/view/poc-handoff.mjs"),
    beforeMount({ get }) {
      assert.equal(get("guide").hidden, true);
      assert.equal(get("loading").hidden, false);
    },
    duringMount({ get }) {
      // The config request has not resolved yet.
      assert.equal(get("loading").hidden, true);
      assert.equal(get("assistant").hidden, false);
      assert.equal(get("guide").hidden, false);
      assert.equal(get("guide").href, "/#web");
      assert.equal(get("case").value, "web");
      assert.equal(get("send").disabled, false);
      get("example").click();
      first = get("request-form").onsubmit({ preventDefault() {} });
    },
  });
  await first;
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "/assistant/config");
  assert.equal(calls[1].url, "/assistant/run");
  assert.equal(calls[1].body.caseId, "web");
  assert.match(calls[1].body.prompt, /panadería/);
  assert.equal(get("answer").textContent, success.text);
});

test("seis casos con ejemplos distintos y ejecución local sin credenciales ni historial", async () => {
  const { get, change, calls, click, submit } = await setup({ hash: "#soc" });
  assert.equal(get("case").value, "soc");
  const html = await source("assistant.html");
  assert.doesNotMatch(html, /value="personal"/);
  assert.match(html, /value="finance">Finanzas/);
  const examples = new Set();
  const { briefFor } = await import("../src/view/poc-briefs.mjs");
  for (const id of ["dev", "sysadmin", "soc", "finance", "web", "consulting"]) {
    await change("case", id);
    assert.equal(get("prompt").value, "");
    assert.equal(get("guide").href, "/#" + id);
    click("example");
    assert.equal(get("prompt").value, briefFor(id).prompt);
    examples.add(get("prompt").value);
  }
  assert.equal(examples.size, 6);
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

test("retira el permiso antes de esperar al módulo opcional y respeta un enlace posterior", async () => {
  for (const next of ["", "#web", "#access=" + nextAccess]) {
    const { get, calls, page } = await setup({
      hash: "#access=" + firstAccess,
      duringMount({ get, page }) {
        assert.equal(page.location.hash, "");
        assert.equal(get("assistant").hidden, true);
        assert.equal(get("guide").hidden, true);
        page.location.hash = next;
      },
    });
    const target = next === "#web" ? "#web" : "#dev";
    assert.equal(page.location.hash, target);
    assert.equal(get("guide").hidden, false);
    assert.equal(get("guide").href, "/" + target);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/assistant/config");
    assert.equal(
      new Headers(calls[0].options.headers).get("X-Office-Session"),
      next === "#web" ? null : next ? nextAccess : firstAccess,
    );
  }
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
    firstAccess,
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

test("otro enlace de terminal retira el código e invalida el envío y el cuaderno anteriores", async () => {
  let locked = false;
  const { page, calls, events, click, get, unlock, submit, change } =
    await setup({
      connection: profile,
      send: () => ticket,
      book: {
        list: async () => [],
        lock() {
          locked = true;
        },
      },
    });
  await unlock();
  await change("provider", "agent");
  click("example");
  await submit("request-form");
  page.location.hash = "#access=" + nextAccess;
  await events.hashchange();
  assert.ok(locked);
  assert.equal(get("prompt").value, "");
  assert.equal(get("approval").open, false);
  assert.doesNotMatch(page.location.hash, /access/);
  assert.equal(get("provider").value, "builtin");
  assert.equal(
    new Headers(calls.at(-1).options.headers).get("X-Office-Session"),
    nextAccess,
  );
  click("confirm-send");
  assert.equal(calls.at(-1).url, "/assistant/config");
  page.location.hash = "#personal";
  await events.hashchange();
  assert.equal(get("case").value, "finance");
});

test("el conflicto de otra pestaña descarta los adjuntos y la autorización", async () => {
  let locked = false;
  const book = {
    list: async (id, q) => {
      if (q) throw Error("CONFLICT");
      return [{ id: "1", text: "Nota de ejemplo", updatedAt: 10 }];
    },
    lock() {
      locked = true;
    },
  };
  const { unlock, get, click, calls, submit, change } = await setup({
    book,
    connection: profile,
    send: () => ticket,
  });
  await unlock();
  const box = get("notes").children[0].children[0].children[0];
  box.checked = true;
  box.onchange();
  await change("provider", "agent");
  click("example");
  await submit("request-form");
  assert.equal(get("approval").open, true);
  get("search").value = "nuevo";
  await get("search").oninput();
  assert.ok(locked);
  assert.equal(get("approval").open, false);
  assert.equal(get("selection").textContent, "Sin notas adjuntas");
  await click("confirm-send");
  assert.equal(calls.length, 2);
});

test("las notas se guardan por elección y el borrado se limita al caso confirmado", async () => {
  const data = new Map(),
    commands = [];
  const book = {
    list: async (id) => [...data.values()].filter((n) => n.caseId === id),
    async save(caseId, text, id = "1") {
      commands.push(["save", caseId, text, id]);
      data.set(id, { caseId, text, id, updatedAt: 123 });
    },
    async remove(caseId, id) {
      commands.push(["remove", caseId, id]);
      data.delete(id);
    },
    async clear(caseId) {
      commands.push(["clear", caseId]);
      data.clear();
    },
    lock() {},
  };
  const { page, get, submit, click, unlock } = await setup({ book });
  await unlock();
  click("example");
  await submit("request-form");
  assert.equal(data.size, 0);
  click("save-answer");
  assert.equal(get("note").value, success.text);
  await submit("note-form");
  const tools = () => get("notes").children[0].children[1].children;
  tools()[1].click();
  get("note").value = "Actualizada";
  await submit("note-form");
  assert.deepEqual(commands.at(-1), ["save", "dev", "Actualizada", "1"]);
  page.confirm = () => false;
  await tools()[2].click();
  await click("clear");
  assert.equal(commands.length, 2);
  page.confirm = () => true;
  await tools()[2].click();
  assert.deepEqual(commands.at(-1), ["remove", "dev", "1"]);
  click("new-note");
  get("note").value = "Otra nota";
  await submit("note-form");
  await click("clear");
  assert.deepEqual(commands.at(-1), ["clear", "dev"]);
});

test("el nombre del cuaderno acepta guiones y restringe los caracteres con la sintaxis HTML", async () => {
  const html = await source("assistant.html");
  const pattern = new RegExp(
    "^" + html.match(/pattern="([^"]+)"/)[1] + "$",
    "v",
  );
  assert.ok(pattern.test("mi-cuaderno"));
  assert.ok(!pattern.test("Usar espacios"));
});

test("crear, restaurar y descargar una copia del cuaderno no realizan solicitudes", async () => {
  const restored = [],
    downloaded = [];
  const book = {
    list: async () => [],
    lock() {},
    backup: async () => {
      downloaded.push(true);
      return "copia ficticia";
    },
  };
  const brain = {
    exists: async () => false,
    restore: async (name, pass, data) => {
      restored.push([name, data]);
      return book;
    },
  };
  const { get, click, calls, submit } = await setup({ book, brain });
  const enter = () => {
    get("book-name").value = "notas";
    get("password").value = "frase de ensayo";
    return submit("access-form");
  };
  click("create-book");
  await enter();
  assert.equal(get("workspace").hidden, false);
  await click("backup");
  assert.equal(downloaded.length, 1);
  click("lock");
  click("restore-book");
  get("file").files = [{ size: 4 * 1024 * 1024 + 1 }];
  await enter();
  assert.match(get("access-status").textContent, /4 MiB/);
  assert.equal(restored.length, 0);
  get("file").files = [{ size: 10, text: async () => "copia ficticia" }];
  await enter();
  assert.deepEqual(restored, [["notas", "copia ficticia"]]);
  assert.equal(get("password").value, "");
  assert.deepEqual(
    calls.map((c) => c.url),
    ["/assistant/config"],
  );
});

test("cancelar la apertura bloquea el resultado tardío y no muestra su contenido", async () => {
  let finish,
    locked = false;
  const { get, click, submit } = await setup({
    brain: {
      unlock: async () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    },
  });
  click("open-book");
  get("book-name").value = "prueba";
  get("password").value = "frase de ensayo";
  const pending = submit("access-form");
  await Promise.resolve();
  click("close-access");
  finish({
    lock() {
      locked = true;
    },
  });
  await pending;
  assert.equal(locked, true);
  assert.equal(get("workspace").hidden, true);
  assert.equal(get("password").value, "");
});

test("un fallo externo informa de cuota sin sustituir el destino ni revelar detalles", async () => {
  const { get, click, calls, change, submit } = await setup({
    connection: {
      ...profile,
      id: "nvidia",
      origin: "https://example.invalid",
      remote: true,
    },
    send: ({ url }) => {
      if (url.endsWith("prepare")) return ticket;
      throw Error("detalle interno");
    },
  });
  await change("provider", "nvidia");
  click("example");
  await submit("request-form");
  assert.match(get("cost").textContent, /cuota/);
  await click("confirm-send");
  assert.match(get("notice").textContent, /cuota/);
  assert.doesNotMatch(get("notice").textContent, /detalle interno/);
  assert.equal(calls.length, 3);
  assert.equal(get("provider").value, "nvidia");
  assert.equal(calls[2].body.provider, "nvidia");
  assert.equal(calls[2].options.redirect, "error");
});

test("el acceso inválido y los mensajes incompletos no habilitan un envío", async () => {
  const { get, click, change, submit, calls } = await setup();
  await change("provider", "agent");
  click("example");
  await submit("request-form");
  assert.equal(calls.length, 1);
  const second = await setup({
    connection: profile,
    send: () => ({ ticket: "x", messages: [] }),
  });
  await second.change("provider", "agent");
  second.click("example");
  await second.submit("request-form");
  assert.ok(!second.get("approval").open);
  assert.match(second.get("notice").textContent, /formato/);
  assert.equal(second.calls.length, 2);
});

test("los campos admiten el máximo en Unicode y la ayuda explica el presupuesto", async () => {
  const html = await source("assistant.html");
  for (const [id, max] of [
    ["password", 256],
    ["prompt", 2000],
    ["search", 6000],
    ["note", 6000],
  ]) {
    const tag = html.match(
      new RegExp('<(?:input|textarea)[^>]*id="' + id + '"[^>]*>'),
    )[0];
    const limit = tag.match(/maxlength="(\d+)"/);
    if (limit) assert.ok(Number(limit[1]) >= 2 * max, id);
  }
  assert.match(html, /12 intentos/);
  assert.match(html, /1024 tokens/);
});

test("la frase admite de 12 a 256 puntos de código y rechaza sustitutos aislados", async () => {
  const phrases = [];
  const book = { list: async () => [], lock() {} };
  const { get, click, submit } = await setup({
    brain: {
      unlock: async (n, p) => {
        phrases.push([...p].length);
        return book;
      },
    },
  });
  for (const phrase of [
    "🧭".repeat(11),
    "a".repeat(12) + "\ud800",
    "🧭".repeat(257),
    "🧭".repeat(12),
    "🧭".repeat(256),
  ]) {
    click("open-book");
    get("book-name").value = "demo";
    get("password").value = phrase;
    await submit("access-form");
    assert.equal(get("password").value, "");
    if (get("access").open) click("close-access");
    else click("lock");
  }
  assert.deepEqual(phrases, [12, 256]);
});

test("el contador y el envío aceptan 2000 puntos de código sin fragmentar emojis", async () => {
  const { get, calls, submit } = await setup();
  const value = "🧭".repeat(2000);
  get("prompt").value = value;
  get("prompt").oninput();
  assert.equal(get("count").textContent, "2000 / 2000");
  await submit("request-form");
  assert.equal(calls.at(-1).body.prompt, value);
  for (const invalid of [value + "x", "a\udc00"]) {
    get("prompt").value = invalid;
    get("prompt").oninput();
    await submit("request-form");
  }
  assert.equal(calls.length, 2);
});

test("ni búsqueda ni guardado admiten textos mal formados o de más de 6000 puntos", async () => {
  const searched = [],
    saved = [];
  const book = {
    async list(id, q) {
      if (q) searched.push([...q].length);
      return [];
    },
    async save(id, value) {
      saved.push([...value].length);
    },
    lock() {},
  };
  const { get, submit, click, unlock } = await setup({ book });
  await unlock();
  const limit = "🧭".repeat(6000);
  for (const value of [limit + "a", "mal\ud800", limit]) {
    get("search").value = value;
    await get("search").oninput();
    click("new-note");
    get("note").value = value;
    await submit("note-form");
    if (get("edit").open) click("close-edit");
  }
  assert.deepEqual(searched, [6000]);
  assert.deepEqual(saved, [6000]);
});

const chosenNote = { id: "nota", text: "Solo esta nota", updatedAt: 10 };
async function selectedDraft(read) {
  let locks = 0;
  const book = {
    async list(id, query) {
      return query === undefined ? read(id) : [chosenNote];
    },
    lock() {
      locks++;
    },
  };
  const ui = await setup({
    connection: profile,
    book,
    send: ({ url }) => (url.endsWith("prepare") ? ticket : success),
  });
  await ui.unlock();
  const mark = ui.get("notes").children[0].children[0].children[0];
  mark.checked = true;
  mark.onchange();
  ui.click("example");
  return { ...ui, locks: () => locks, mark };
}

for (const [phase, latest] of [
  ["plan local", []],
  ["preparación", [{ ...chosenNote, text: "Cambio en otra pestaña" }]],
  ["confirmación", [{ ...chosenNote, id: "otra-nota" }]],
]) {
  test("revalida el ID y el texto de cada nota antes de " + phase, async () => {
    let records = [chosenNote];
    const { click, get, submit, calls, change, locks } = await selectedDraft(
      () => records,
    );
    if (phase !== "plan local") await change("provider", "agent");
    if (phase === "confirmación") {
      await submit("request-form");
      assert.equal(get("approval").open, true);
    }
    records = latest;
    const before = calls.length;
    if (phase === "confirmación") await click("confirm-send");
    else await submit("request-form");
    assert.equal(calls.length, before);
    assert.equal(locks(), 1);
    assert.equal(get("selection").textContent, "Sin notas adjuntas");
    assert.match(get("memory-status").textContent, /otra pestaña/);
    assert.doesNotMatch(get("notice").textContent, /cuota/);
  });
}

test("una lectura tardía no envía ni bloquea el contexto que la reemplazó", async () => {
  for (const next of [
    "prompt",
    "case",
    "selection",
    "book",
    "cancel",
    "input",
  ]) {
    const read = Promise.withResolvers();
    const { submit, change, calls, click, get, mark, locks } =
      await selectedDraft(() => read.promise);
    const pending = submit("request-form");
    if (next === "case") await change("case", "soc");
    if (next === "book") click("lock");
    if (next === "cancel") click("cancel");
    if (next === "selection") {
      mark.checked = false;
      mark.onchange();
    }
    if (next === "prompt" || next === "input") {
      get("prompt").value = "Otro encargo";
      if (next === "input") get("prompt").oninput();
    }
    read.resolve([]);
    await pending;
    assert.equal(calls.length, 1, next);
    assert.equal(locks(), next === "book" ? 1 : 0, next);
    assert.equal(get("send").disabled, false);
  }
});

test("la confirmación revalida sin duplicados y no expone identificadores del cuaderno", async () => {
  const reads = [];
  const { get, change, calls, submit, click } = await selectedDraft((id) => {
    reads.push(id);
    return [chosenNote];
  });
  await change("provider", "agent");
  await submit("request-form");
  await Promise.all([click("confirm-send"), click("confirm-send")]);
  assert.deepEqual(reads, ["dev", "dev"]);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.at(-1).body, {
    ...calls[1].body,
    ticket: ticket.ticket,
  });
  assert.deepEqual(calls.at(-1).body.notes, [chosenNote.text]);
  for (const call of calls)
    assert.equal(
      new Headers(call.options.headers).get("X-Office-Session"),
      firstAccess,
    );
  assert.equal(get("answer").textContent, success.text);
});

const mixedLinks = [
  "#access=" + nextAccess + "&draft=example",
  "#draft=example&access=" + nextAccess,
  "#%61ccess=" + nextAccess + "&dr%61ft=example",
  "#%64raft=example&acc%65ss=" + nextAccess,
  "#web&draft&access=" + nextAccess,
];

test("al arrancar descarta los enlaces mixtos sin consultar ni activar perfiles", async () => {
  for (const hash of mixedLinks) {
    const { get, page, calls, click, submit, events } = await setup({
      hash,
      connection: profile,
      duringMount({ page }) {
        assert.equal(page.location.hash, "");
      },
    });
    assert.equal(calls.length, 0);
    assert.equal(get("provider").children.length, 0);
    assert.match(get("draft-status").textContent, /no se pudo/i);
    page.location.hash = "#web";
    await events.hashchange();
    click("example");
    await submit("request-form");
    assert.equal(calls[0].body.caseId, "web");
    assert.equal(calls[0].body.provider, "builtin");
    assert.equal(
      new Headers(calls[0].options.headers).has("X-Office-Session"),
      false,
    );
  }
});

test("al navegar un enlace mixto retira la conexión anterior y permite volver a entrar", async () => {
  const { get, page, events, calls, change } = await setup({
    connection: profile,
  });
  for (const hash of mixedLinks) {
    await change("provider", profile.id);
    const count = calls.length;
    page.location.hash = hash;
    await events.hashchange();
    assert.equal(page.location.hash, "");
    assert.equal(calls.length, count);
    assert.equal(get("provider").value, "builtin");
    assert.deepEqual(
      get("provider").children.map((option) => option.value),
      ["builtin"],
    );
    assert.match(get("draft-status").textContent, /no se pudo/i);
    page.location.hash = "#%61ccess=" + firstAccess;
    await events.hashchange();
    assert.equal(
      new Headers(calls.at(-1).options.headers).get("X-Office-Session"),
      firstAccess,
    );
    assert.equal(get("provider").children.at(-1).value, profile.id);
    page.location.hash = "#web";
    await events.hashchange();
    assert.equal(get("guide").href, "/#web");
  }
});

test("una configuración pendiente no reactiva el perfil tras rechazar un enlace mixto", async () => {
  const { get, calls } = await setup({
    connection: profile,
    transfer: null,
    duringMount({ page, events }) {
      page.location.hash = mixedLinks[1];
      events.hashchange();
    },
  });
  assert.equal(calls.length, 1);
  assert.ok(calls[0].options.signal.aborted);
  assert.equal(get("provider").children.length, 1);
  assert.equal(get("provider").children[0].value, "builtin");
});

test("un fragmento mal formado no impide usar el planificador ni se usa como cabecera", async () => {
  const { calls, page, events, get, click, submit } = await setup({
    hash: "#access=mal%0Aformado",
  });
  click("example");
  await submit("request-form");
  assert.equal(get("answer").textContent, success.text);
  for (const invalid of [
    "a".repeat(42),
    "a".repeat(44),
    "a".repeat(42) + "=",
    "%F0%9F%A7%AD",
    "%0D%0A",
    firstAccess + "&access=" + nextAccess,
  ]) {
    page.location.hash = "#access=" + invalid;
    await events.hashchange();
    assert.doesNotMatch(page.location.hash, /access/);
    assert.match(get("connection").textContent, /no válido/);
    click("example");
    await submit("request-form");
    assert.equal(get("answer").textContent, success.text);
  }
  for (const call of calls)
    assert.equal(
      new Headers(call.options.headers).has("X-Office-Session"),
      false,
    );
});

test("el planificador omite la sesión incluso con acceso válido y conserva el origen", async () => {
  const { click, calls, submit } = await setup({ connection: profile });
  click("example");
  await submit("request-form");
  assert.equal(
    new Headers(calls[0].options.headers).get("X-Office-Session"),
    firstAccess,
  );
  assert.equal(
    new Headers(calls[1].options.headers).has("X-Office-Session"),
    false,
  );
  assert.equal(calls[1].options.referrerPolicy, "same-origin");
});

test("la lectura que falla tras cancelar una confirmación no bloquea la siguiente solicitud", async () => {
  const pending = Promise.withResolvers();
  let requests = 0;
  const { get, change, calls, submit, click, locks } = await selectedDraft(
    () => (++requests === 2 ? pending.promise : [chosenNote]),
  );
  await change("provider", "agent");
  await submit("request-form");
  const confirmation = click("confirm-send");
  click("cancel");
  assert.doesNotMatch(get("notice").textContent, /cuota/);
  await submit("request-form");
  pending.reject(new Error("CONFLICT"));
  await confirmation;
  assert.equal(locks(), 0);
  assert.equal(get("approval").open, true);
  assert.deepEqual(
    calls.map((c) => c.url),
    ["/assistant/config", "/assistant/prepare", "/assistant/prepare"],
  );
});

test("la guía conserva los seis casos al volver del asistente, cambiar y recargar", async (t) => {
  const { openGuide } = await import("../src/view/poc.mjs");
  await import("../src/view/assistant.mjs");
  const { story } = await import("../examples/poc.mjs");
  const ids = [...(await source("poc.html")).matchAll(/\bid="([^"]+)"/g)].map(
    ([, id]) => id,
  );
  const node = () =>
    Object.assign(element(), {
      dataset: {},
      classList: { toggle() {}, remove() {} },
      getContext() {
        return null;
      },
      addEventListener() {},
      removeAttribute(key) {
        delete this[key];
      },
      querySelector() {
        return this;
      },
      contains() {
        return false;
      },
    });
  const location = new URL("http://127.0.0.1:4174/#web");
  const nodes = new Map();
  const env = {
    location,
    history: {
      replaceState(state, title, url) {
        location.href = new URL(url, location).href;
      },
    },
    document: {
      getElementById: (key) => nodes.get(key),
      createElement: node,
      addEventListener() {},
    },
    fetch: async (path) => {
      assert.equal(path, "/story.json");
      return Response.json(story());
    },
    requestAnimationFrame() {},
    matchMedia: () => ({ matches: true, addEventListener() {} }),
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() =>
      previous
        ? Object.defineProperty(globalThis, key, previous)
        : Reflect.deleteProperty(globalThis, key),
    );
  }
  async function reload(id) {
    for (const key of ids) nodes.set(key, node());
    await openGuide();
    assert.equal(nodes.get("poc").hidden, false);
    assert.equal(nodes.get("choose-" + id)["aria-current"], "true");
  }
  location.hash = "#personal";
  await reload("finance");
  assert.equal(location.hash, "#finance");
  location.hash = "#web";
  await reload("web");
  for (const id of ["web", "soc", "sysadmin", "finance", "consulting", "dev"]) {
    nodes.get("choose-" + id).click();
    assert.equal(location.hash, "#" + id);
    await reload(id);
    const target = new URL(nodes.get("assistant-link").href, location);
    assert.equal(target.pathname, "/asistente");
    const assistant = await setup({ hash: target.hash });
    assert.equal(assistant.get("case").value, id);
    location.href = new URL(assistant.get("guide").href, location).href;
    await reload(id);
  }
});

test("la ayuda enlaza a NVIDIA Build sin cargar recursos externos ni compartir el origen", async () => {
  const html = await source("assistant.html");
  const help = html.slice(html.indexOf('<dialog id="connections"'));
  const matches = [...help.matchAll(/<a\b([^>]*)>([\s\S]+?)<\/a\s*>/g)];
  assert.equal(matches.length, 1);
  const [, attrs, content] = matches[0];
  assert.ok(
    attrs.includes(
      'href="https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b"',
    ),
  );
  assert.match(attrs, /target="_blank"/);
  assert.match(attrs, /rel="noopener noreferrer"/);
  assert.match(attrs, /referrerpolicy="no-referrer"/);
  assert.match(content, /NVIDIA Build/);
  assert.match(content, /clave/);
  assert.match(content, /cuota/);
  assert.match(content, /nueva pestaña/);
  assert.doesNotMatch(
    html,
    /<(?:script|link|img|iframe)\b[^>]*(?:src|href)="https?:/i,
  );
});

test("el aviso distingue la referencia recortada del plan local del límite de salida del modelo", async () => {
  const { get, change, click, submit } = await setup({
    connection: profile,
    send: ({ url, body }) =>
      url.endsWith("prepare")
        ? ticket
        : { ...success, provider: body.provider, truncated: true },
  });
  click("example");
  await submit("request-form");
  assert.equal(get("partial").hidden, false);
  assert.match(get("partial").textContent, /referencia.*600 caracteres/i);
  assert.doesNotMatch(get("partial").textContent, /límite de salida/);
  await change("provider", "agent");
  await submit("request-form");
  await click("confirm-send");
  assert.match(get("partial").textContent, /límite de salida/);
  assert.doesNotMatch(get("partial").textContent, /600 caracteres/);
});

test("los errores del proveedor explican cómo recuperar el acceso o comprobar la cuota", async () => {
  for (const error of ["AUTH", "LIMIT"]) {
    const { get, change, click, submit, calls } = await setup({
      connection: profile,
      send: () => ({ error }),
    });
    await change("provider", "agent");
    click("example");
    await submit("request-form");
    const message = get("notice").textContent;
    if (error === "AUTH") assert.match(message, /clave.*terminal/i);
    else assert.match(message, /intentos.*vistas.*cuota/i);
    assert.equal(calls.length, 2);
  }
});

test("recibe texto editable sin acceso, solicitud, adjuntos ni guardado automático", async () => {
  const saved = [];
  const draft = { caseId: "finance", prompt: "Ensayo <b>mensual</b> 🪴" };
  const ui = await setup({
    hash: "#draft=example",
    connection: profile,
    transfer: {
      isDraftLink: () => true,
      receiveDraft: async (destination, apply) => {
        assert.equal(destination, "assistant");
        assert.equal(apply(draft), true);
        return draft;
      },
    },
    book: {
      list: async () => [],
      save: async (...args) => saved.push(args),
      lock() {},
    },
  });
  const { get, click, calls, unlock, submit, page } = ui;
  assert.equal(page.location.hash, "#finance");
  assert.equal(get("case").value, "finance");
  assert.equal(get("guide").href, "/#finance");
  assert.equal(get("provider").value, "builtin");
  assert.equal(get("provider").children.length, 0);
  assert.equal(get("prompt").value, draft.prompt);
  assert.equal(get("selection").textContent, "Sin notas adjuntas");
  assert.equal(get("save-prompt").hidden, true);
  assert.match(get("draft-status").textContent, /borrador/i);
  assert.deepEqual(calls, []);
  await unlock();
  assert.equal(get("save-prompt").hidden, false);
  get("prompt").value += " corregido";
  get("prompt").oninput();
  click("save-prompt");
  assert.equal(get("note").value, get("prompt").value);
  assert.deepEqual(saved, []);
  click("close-edit");
  assert.deepEqual(saved, []);
  click("save-prompt");
  await submit("note-form");
  assert.deepEqual(saved, [
    ["finance", draft.prompt + " corregido", undefined],
  ]);
  assert.deepEqual(calls, []);
  assert.equal(get("selection").textContent, "Sin notas adjuntas");
  await submit("request-form");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.provider, "builtin");
  assert.deepEqual(calls[0].body.notes, []);
  assert.equal(
    new Headers(calls[0].options.headers).has("X-Office-Session"),
    false,
  );
});

test("el botón pasa solo el caso y el encargo actual aunque haya sesión, respuesta y nota", async () => {
  const sent = [];
  let finish;
  const { get, click, unlock, submit, calls, change } = await setup({
    connection: profile,
    book: {
      list: async () => [{ id: "n1", text: "Nota del ejemplo", updatedAt: 1 }],
      lock() {},
    },
    transfer: {
      isDraftLink: () => false,
      sendDraft: (...args) => {
        sent.push(args);
        return new Promise((resolve) => {
          finish = resolve;
        });
      },
    },
  });
  await change("case", "consulting");
  await unlock();
  const mark = get("notes").children[0].children[0].children[0];
  mark.checked = true;
  mark.onchange();
  get("prompt").value = "  Encargo con espacios  ";
  get("prompt").oninput();
  await submit("request-form");
  assert.equal(get("answer").textContent, success.text);
  assert.equal(get("guide").href, "/#consulting");
  assert.deepEqual(sent, []);
  const pending = click("to-office");
  assert.equal(get("to-office").disabled, true);
  click("to-office");
  assert.deepEqual(sent, [
    ["office", { caseId: "consulting", prompt: "  Encargo con espacios  " }],
  ]);
  finish(true);
  await pending;
  assert.match(get("draft-status").textContent, /recib/i);
  assert.equal(get("to-office").disabled, false);
  assert.equal(get("answer").textContent, success.text);
  assert.equal(get("selection").textContent, "1 nota adjunta");
  assert.equal(calls.length, 2);
});

test("los fallos no envían nada al proveedor ni destruyen la edición", async () => {
  for (const fail of [
    async () => false,
    async () => {
      throw new Error("detalle interno");
    },
  ]) {
    const { get, click, calls } = await setup({
      hash: "#draft=example",
      transfer: {
        isDraftLink: () => true,
        receiveDraft: async () => {
          throw new Error("detalle interno");
        },
        sendDraft: fail,
      },
    });
    assert.equal(get("prompt").value, "");
    assert.match(get("draft-status").textContent, /no se pudo/i);
    assert.doesNotMatch(get("draft-status").textContent, /detalle interno/);
    click("example");
    const prompt = get("prompt").value;
    await click("to-office");
    assert.equal(get("prompt").value, prompt);
    assert.match(get("draft-status").textContent, /no se pudo/i);
    assert.equal(get("to-office").disabled, false);
    assert.deepEqual(calls, []);
  }
});

test("evita entregas inválidas y descarta avisos tardíos tras editar, cambiar de caso o salir", async () => {
  for (const mode of ["edit", "case", "exit"]) {
    let finish;
    const { get, click, change, events } = await setup({
      hash: "#web",
      transfer: {
        isDraftLink: () => false,
        sendDraft: () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      },
    });
    for (const value of ["", "\t", "\ud800", "🌐".repeat(2001)]) {
      get("prompt").value = value;
      get("prompt").oninput();
      assert.equal(get("to-office").disabled, true);
      await click("to-office");
      assert.equal(finish, undefined);
    }
    click("example");
    const pending = click("to-office");
    if (mode === "edit") get("prompt").oninput();
    if (mode === "case") await change("case", "finance");
    if (mode === "exit") events.pagehide();
    finish(true);
    await pending;
    assert.equal(get("draft-status").textContent, "");
  }
});

test("explica el destino y el acceso privado sin convertir el botón en envío de formulario", async () => {
  const html = await source("assistant.html");
  assert.match(
    html,
    /<button[^>]*id="to-office"[^>]*type="button"[^>]*>[\s\S]*?Probar en la oficina/,
  );
  assert.match(
    html,
    /id="draft-help"[\s\S]*?notas[\s\S]*?respuesta[\s\S]*?acceso/,
  );
  assert.match(html, /id="connections"[\s\S]*?pestaña privada/);
});

test("reabre una nota como encargo, pide permiso para sustituir texto y borra todas las marcas", async () => {
  const data = [];
  const book = {
    list: async (id) => data.filter((n) => n.caseId === id),
    save: async (caseId, text) =>
      data.push({ id: String(data.length), caseId, text, updatedAt: 1 }),
    lock() {},
  };
  const writes = [];
  const transfer = {
    isDraftLink: () => false,
    sendDraft: (...args) => writes.push(args),
  };
  const first = await setup({ hash: "#personal", book, transfer });
  await first.unlock();
  for (const text of ["Presupuesto ficticio", "Gasto de ejemplo"]) {
    first.get("prompt").value = text;
    first.get("prompt").oninput();
    first.click("save-prompt");
    await first.submit("note-form");
  }
  first.click("lock");
  const { unlock, get, page, click, change, calls } = await setup({
    hash: "#personal",
    book,
    transfer,
  });
  await unlock();
  const use = () =>
    get("notes").children[0].children[1].children.find(
      (button) => button.textContent === "Usar como encargo",
    );
  page.confirm = () => assert.fail("El editor está vacío");
  await use().click();
  assert.equal(get("prompt").value, data[0].text);
  click("example");
  const original = get("prompt").value;
  for (const row of get("notes").children) {
    const checkbox = row.children[0].children[0];
    checkbox.checked = true;
    checkbox.onchange();
  }
  page.confirm = (warning) => {
    assert.match(warning, /sustituir|reemplazar/i);
    return false;
  };
  await use().click();
  assert.equal(get("prompt").value, original);
  assert.equal(get("selection").textContent, "2 notas adjuntas");
  page.confirm = () => true;
  await use().click();
  assert.equal(get("prompt").value, data[0].text);
  assert.equal(get("selection").textContent, "Sin notas adjuntas");
  assert.ok(
    get("notes").children.every((row) => !row.children[0].children[0].checked),
  );
  assert.equal(get("result").hidden, true);
  const old = use();
  await change("case", "dev");
  await old.click();
  assert.equal(get("prompt").value, "");
  assert.deepEqual(writes, []);
  assert.equal(calls.length, 1);
});

test("avisa si la nota supera el límite sin recortarla ni sustituir el borrador", async () => {
  const { get, click, unlock } = await setup({
    book: {
      list: async () => [{ id: "n", text: "🍊".repeat(2001), updatedAt: 1 }],
    },
  });
  await unlock();
  click("example");
  const original = get("prompt").value;
  const actions = get("notes").children[0].children[1].children;
  await actions
    .find((button) => button.textContent === "Usar como encargo")
    .click();
  assert.equal(get("prompt").value, original);
  assert.match(get("memory-status").textContent, /2000/);
});

test("una entrega pendiente respeta la cancelación, la edición y la salida sin dejar la espera abierta", async () => {
  for (const action of ["cancel", "edit", "exit"]) {
    const incoming = Promise.withResolvers();
    const ui = await setup({
      hash: "#draft=example",
      transfer: {
        isDraftLink: () => true,
        receiveDraft: async (_, apply) => {
          const value = await incoming.promise;
          if (apply(value) !== true) throw new Error("Discarded");
          return value;
        },
      },
      duringMount({ get, events }) {
        get("open-book").click();
        get("close-access").click();
        if (action === "edit") {
          get("prompt").value = "Cambio";
          get("prompt").oninput();
        }
        if (action === "exit") events.pagehide();
        incoming.resolve({ caseId: "finance", prompt: "Entrega" });
      },
    });
    assert.equal(
      ui.get("prompt").value,
      action === "edit" ? "Cambio" : action === "exit" ? "" : "Entrega",
    );
    assert.doesNotMatch(ui.get("draft-status").textContent, /recibiendo/i);
    assert.deepEqual(ui.calls, []);
  }
});

test("comprueba la vigencia de la nota y respeta ediciones posteriores al pulsar Usar como encargo", async () => {
  for (const action of ["conflict", "edit", "lock", "case", "error"]) {
    const read = Promise.withResolvers();
    const { get, click, change, calls } = await selectedDraft(
      () => read.promise,
    );
    const original = get("prompt").value;
    const tools = get("notes").children[0].children[1].children;
    const pending = tools
      .find((button) => button.textContent === "Usar como encargo")
      .click();
    if (action === "edit") {
      get("prompt").value = "Otro borrador";
      get("prompt").oninput();
    }
    if (action === "case") await change("case", "web");
    if (action === "lock") click("lock");
    if (action === "error") read.reject(new Error("STORAGE"));
    else
      read.resolve(
        action === "conflict"
          ? [{ ...chosenNote, text: "Actualizada" }]
          : [chosenNote],
      );
    await pending;
    if (action === "conflict")
      assert.match(get("memory-status").textContent, /otra pestaña/);
    if (action === "error")
      assert.match(get("memory-status").textContent, /almacenamiento/i);
    assert.equal(
      get("prompt").value,
      action === "edit" ? "Otro borrador" : action === "error" ? original : "",
    );
    assert.equal(calls.length, 1);
  }
});

test("si falta el módulo de transferencia, el asistente sigue disponible y los borradores fallan sin credenciales", async () => {
  for (const hash of [
    "#personal",
    "#access=" + firstAccess,
    "#draft=example&access=" + firstAccess,
  ]) {
    const { get, click, calls, page, submit } = await setup({
      hash,
      transfer: null,
    });
    assert.equal(get("assistant").hidden, false);
    assert.equal(get("guide").hidden, false);
    assert.doesNotMatch(page.location.hash, /access|draft/);
    if (hash.startsWith("#draft")) {
      assert.deepEqual(calls, []);
      assert.match(get("draft-status").textContent, /no se pudo/i);
    } else {
      assert.equal(calls.length, 1);
      assert.equal(
        new Headers(calls[0].options.headers).get("X-Office-Session"),
        hash === "#personal" ? null : firstAccess,
      );
    }
    click("example");
    assert.equal(get("to-office").disabled, true);
    assert.match(get("draft-help").textContent, /no está disponible/i);
    await submit("request-form");
    assert.equal(get("answer").textContent, success.text);
  }
});

test("la vuelta espera al borrador, al fallo o a la elección manual del caso", async () => {
  for (const action of ["receive", "fail", "edit", "choose"]) {
    const incoming = Promise.withResolvers();
    const draft = { caseId: "web", prompt: "Encargo recibido" };
    let deliver;
    const { get, calls } = await setup({
      hash: "#draft=example",
      transfer: {
        isDraftLink: () => true,
        receiveDraft(_, apply) {
          deliver = apply;
          return incoming.promise;
        },
      },
      duringMount({ get }) {
        assert.equal(get("assistant").hidden, false);
        assert.equal(get("guide").hidden, true);
        if (action === "fail") return incoming.reject(new Error("TIMEOUT"));
        if (action === "choose") {
          get("case").value = "soc";
          get("case").onchange();
          assert.equal(get("guide").hidden, false);
          assert.equal(get("guide").href, "/#soc");
        }
        if (action === "edit") {
          get("prompt").value = "Texto propio";
          get("prompt").oninput();
          assert.equal(get("guide").hidden, true);
        }
        const applied = deliver(draft);
        assert.equal(applied, action === "receive");
        if (applied) {
          assert.equal(get("guide").hidden, false);
          assert.equal(get("guide").href, "/#web");
        }
        incoming.resolve(applied ? draft : null);
      },
    });
    const id =
      action === "receive" ? "web" : action === "choose" ? "soc" : "dev";
    assert.equal(get("guide").hidden, false);
    assert.equal(get("guide").href, "/#" + id);
    if (action === "edit") assert.equal(get("prompt").value, "Texto propio");
    assert.deepEqual(calls, []);
  }
});

test("espera al caso del borrador antes de habilitar los diálogos del cuaderno", async () => {
  for (const success of [true, false]) {
    const incoming = Promise.withResolvers();
    const ui = await setup({
      hash: "#draft=example",
      transfer: {
        isDraftLink: () => true,
        receiveDraft: async (_, apply) => {
          const value = await incoming.promise;
          if (apply(value) !== true) throw new Error("Discarded");
          return value;
        },
      },
      duringMount({ get }) {
        assert.equal(get("locked").inert, true);
        get("create-book").click();
        assert.ok(!get("access").open);
        if (success) incoming.resolve({ caseId: "finance", prompt: "Entrega" });
        else incoming.reject(new Error("TIMEOUT"));
      },
    });
    assert.equal(ui.get("locked").inert, false);
    ui.click("create-book");
    assert.equal(ui.get("access").open, true);
  }
});

test("solo acepta tras escribir caso y texto, y no vuelve a aplicarlos al resolverse el canal", async () => {
  const incoming = Promise.withResolvers();
  let deliver;
  const draft = { caseId: "finance", prompt: "Entrega original" };
  const ui = await setup({
    hash: "#draft=example",
    transfer: {
      isDraftLink: () => true,
      receiveDraft(destination, apply) {
        assert.equal(destination, "assistant");
        deliver = apply;
        return incoming.promise;
      },
    },
    duringMount({ get, page }) {
      assert.equal(typeof deliver, "function");
      page.history.replaceState(null, "", "/asistente");
      assert.equal(deliver(draft), true);
      assert.equal(get("case").value, draft.caseId);
      assert.equal(get("prompt").value, draft.prompt);
      assert.equal(get("guide").href, "/#finance");
      assert.equal(page.location.hash, "#finance");
      get("prompt").value = "Nueva edición";
      get("prompt").oninput();
      incoming.resolve(draft);
    },
  });
  assert.equal(ui.get("prompt").value, "Nueva edición");
  assert.deepEqual(ui.calls, []);
});

test("rechaza sin sustituir el trabajo si el texto o el contexto han cambiado antes de la entrega", async () => {
  for (const action of [
    "before",
    "beforeCase",
    "beforeRole",
    "edit",
    "silent",
    "clear",
    "case",
    "role",
    "hash",
    "access",
    "exit",
  ]) {
    const incoming = Promise.withResolvers();
    let deliver;
    const ui = await setup({
      hash: "#draft=example",
      transfer: {
        isDraftLink: () => true,
        receiveDraft(_, apply) {
          deliver = apply;
          return incoming.promise;
        },
      },
      beforeMount({ get }) {
        if (action === "before") get("prompt").value = "Antes de cargar";
        if (action === "beforeCase") get("case").value = "web";
        if (action === "beforeRole") get("role").value = "auditor";
      },
      duringMount({ get, page, events }) {
        assert.equal(get("assistant").hidden, false);
        assert.equal(typeof deliver, "function");
        page.history.replaceState(null, "", "/asistente");
        if (["edit", "silent", "clear"].includes(action)) {
          get("prompt").value = "Escrito aquí";
          if (action !== "silent") get("prompt").oninput();
          if (action === "clear") {
            get("prompt").value = "";
            get("prompt").oninput();
          }
        }
        if (action === "case") {
          get("case").value = "web";
          get("case").onchange();
        }
        if (action === "role") {
          get("role").value = "auditor";
          get("role").onchange();
        }
        if (action === "hash") {
          page.location.hash = "#soc";
          events.hashchange();
        }
        if (action === "access") page.location.hash = "#access=" + nextAccess;
        if (action === "exit") events.pagehide();
        const previous = page.location.hash;
        assert.equal(
          deliver({ caseId: "finance", prompt: "Entrega descartada" }),
          false,
          action,
        );
        assert.equal(page.location.hash, previous, action);
        incoming.reject(new Error("Discarded"));
      },
    });
    const text =
      action === "before"
        ? "Antes de cargar"
        : ["edit", "silent"].includes(action)
          ? "Escrito aquí"
          : "";
    assert.equal(ui.get("prompt").value, text, action);
    assert.equal(
      ui.get("case").value,
      ["case", "beforeCase"].includes(action)
        ? "web"
        : action === "hash"
          ? "soc"
          : "dev",
      action,
    );
    if (action === "beforeRole") assert.equal(ui.get("role").value, "auditor");
    assert.doesNotMatch(
      ui.get("draft-status").textContent,
      /recibido|recibiendo/i,
    );
    assert.deepEqual(ui.calls, []);
  }
});

test("ahorro visible para modelos, vista previa exacta y caché incluida en el consumo declarado", async () => {
  const notes = [
    "Referencia",
    "Texto de ejemplo. ".repeat(90).trim(),
    "Referencia",
  ].map((text, id) => ({ text, id: String(id), updatedAt: 10 }));
  const { get, change, calls, click, submit, unlock } = await setup({
    book: { list: async () => notes },
    connection: profile,
    send: ({ url, body }) =>
      url.endsWith("prepare")
        ? {
            ...ticket,
            budget: {
              mode: body.tokenMode,
              maxTokens: 320,
              inputChars: 39,
              fullInputChars: 1950,
              duplicateNotes: 1,
              excerptedNotes: [2],
            },
          }
        : { ...success, usage: { input: 120, output: 31, cachedInput: 80 } },
  });
  assert.equal(get("token-settings").hidden, true);
  await unlock();
  for (const row of get("notes").children) {
    const control = row.children[0].children[0];
    control.checked = true;
    control.onchange();
  }
  await change("provider", "agent");
  assert.equal(get("token-settings").hidden, false);
  assert.equal(get("token-mode").value, "efficient");
  await change("token-mode", "focus");
  click("example");
  await submit("request-form");
  assert.equal(calls[1].body.tokenMode, "focus");
  const info = get("budget").textContent;
  for (const text of [
    /39/,
    /320/,
    /caracteres/,
    /duplicada/,
    /extractos/i,
    /2/,
  ])
    assert.match(info, text);
  await click("confirm-send");
  assert.equal(calls[2].body.tokenMode, "focus");
  assert.equal(get("budget").textContent, "");
  assert.match(get("usage").textContent, /120 tokens de entrada/);
  assert.match(get("usage").textContent, /80 .*caché/i);
  assert.match(get("usage").textContent, /31 de salida/);
  await change("provider", "builtin");
  assert.equal(get("token-settings").hidden, true);
  await submit("request-form");
  assert.equal(calls.at(-1).body.tokenMode, undefined);
});

test("cambiar ahorro descarta la revisión y exige otra autorización sin repetir el envío", async () => {
  const { get, click, change, submit, calls } = await setup({
    connection: profile,
    send: ({ body }) => ({
      ...ticket,
      budget: {
        ...ticket.budget,
        mode: body.tokenMode,
        ...(body.tokenMode === "full" && {
          maxTokens: 400,
          fullInputChars: 39,
        }),
      },
    }),
  });
  await change("provider", "agent");
  click("example");
  await submit("request-form");
  assert.equal(calls[1].body.tokenMode, "efficient");
  await change("token-mode", "full");
  assert.equal(get("approval").open, false);
  assert.equal(get("messages").children.length, 0);
  await click("confirm-send");
  assert.equal(calls.length, 2);
  await submit("request-form");
  assert.equal(calls.at(-1).body.tokenMode, "full");
  get("token-mode").value = "efficient";
  await click("confirm-send");
  assert.equal(calls.length, 3);
  assert.match(get("notice").textContent, /cambió/);
});

test("una revisión sin presupuesto válido o de otro modo no habilita la confirmación", async () => {
  for (const budget of [
    undefined,
    { ...ticket.budget, mode: "full" },
    { ...ticket.budget, maxTokens: 401 },
    { ...ticket.budget, inputChars: 1 },
    { ...ticket.budget, excerptedNotes: "privada" },
    { ...ticket.budget, excerptedNotes: [1] },
    { ...ticket.budget, duplicateNotes: 1 },
  ]) {
    const { get, change, click, submit, calls } = await setup({
      connection: profile,
      send: () => ({ ...ticket, budget }),
    });
    await change("provider", "agent");
    click("example");
    await submit("request-form");
    assert.ok(!get("approval").open);
    await click("confirm-send");
    assert.equal(calls.length, 2);
    assert.match(get("notice").textContent, /formato/);
  }
});

test("un perfil sin techo válido no permite preparar consultas", async () => {
  for (const maxTokens of [undefined, 0, 2000, 1.5, "512"]) {
    const { change, click, submit, calls, get } = await setup({
      connection: { ...profile, maxTokens },
    });
    await change("provider", "agent");
    click("example");
    await submit("request-form");
    assert.equal(calls.length, 1);
    assert.ok(!get("approval").open);
  }
});
