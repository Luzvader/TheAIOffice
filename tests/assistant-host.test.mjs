import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import http from "node:http";
import { PassThrough } from "node:stream";
import { createModel } from "../src/model-provider.ts";

const lib = () => import("../examples/assistant.mjs");
const key = "token-ficticio-de-prueba";
const task = {
  caseId: "soc",
  role: "specialist",
  provider: "agent",
  prompt: "Ordena los avisos",
  notes: [],
};
const mock = createModel({ id: "agent", model: "revisor" });
const answer = { text: "Avisos revisados", truncated: false, usage: null };
async function serve(t, complete = async () => answer) {
  const { createAssistantAPI } = await lib();
  const api = createAssistantAPI({ info: mock.info, complete });
  const app = http.createServer((req, res) =>
    api.handle(req, res, app.address().port),
  );
  app.listen(0, "127.0.0.1");
  await once(app, "listening");
  t.after(() => {
    api.revoke();
    app.closeAllConnections();
    app.close();
  });
  const origin = "http://127.0.0.1:" + app.address().port;
  const headers = {
    "X-Office-Session": api.access,
    "Content-Type": "application/json",
    Origin: origin,
  };
  const get = (name, opts) => fetch(origin + "/assistant/" + name, opts);
  const post = (name, body, extra = {}, signal) =>
    get(name, {
      method: "POST",
      headers: { ...headers, ...extra },
      body: typeof body === "string" ? body : JSON.stringify(body),
      signal,
    });
  return { api, get, post, headers, origin };
}

test("el inicio requiere una opción expresa y no toma claves de otro proveedor", async () => {
  const { configureAssistant } = await lib();
  const env = {
    NVIDIA_API_KEY: key,
    OFFICE_AGENT_TOKEN: "agente-ficticio",
    LM_STUDIO_API_TOKEN: "token-para-prueba",
  };
  const noPrompt = async () => assert.fail("pregunta innecesaria");
  const basic = await configureAssistant([], env, noPrompt);
  assert.equal(basic.port, 4174);
  assert.equal(basic.model, undefined);
  assert.equal((await configureAssistant(["4184"], env, noPrompt)).port, 4184);
  const cloud = await configureAssistant(["0", "--nvidia"], env, noPrompt);
  assert.equal(cloud.port, 0);
  assert.equal(cloud.model.info.id, "nvidia");
  assert.ok(!JSON.stringify(cloud).includes(key));
  let prompts = 0;
  const manual = await configureAssistant(["--nvidia"], {}, async () => {
    prompts++;
    return key;
  });
  assert.equal(manual.model.info.id, "nvidia");
  assert.equal(prompts, 1);
  for (const id of ["ollama", "lm-studio", "agent"]) {
    const c = await configureAssistant(
      ["--" + id, "modelo-local"],
      env,
      noPrompt,
    );
    assert.equal(c.model.info.id, id);
    assert.equal(c.model.info.model, "modelo-local");
    assert.ok(!JSON.stringify(c).includes(key));
  }
  for (const args of [
    ["-1"],
    ["65536"],
    ["--otro"],
    ["--ollama"],
    ["--agent", "a", "b"],
    ["--nvidia", "mi-clave"],
    ["--lm-studio", "--agent"],
    ["--ollama", "prueba:cloud"],
  ]) {
    await assert.rejects(configureAssistant(args, env, noPrompt), {
      message: "INVALID",
    });
  }
  await assert.rejects(
    configureAssistant(["--nvidia"], {}, async () => ""),
    { message: "INVALID" },
  );
});

test("la terminal pide el secreto sin eco y se cierra al cancelar", async () => {
  const { readKey } = await lib();
  const prompt = new PassThrough();
  const output = new PassThrough();
  let visible = "";
  output.on("data", (b) => {
    visible += b.toString();
  });
  await assert.rejects(readKey(prompt, output), { message: "LOCKED" });
  prompt.isTTY = true;
  const modes = [];
  prompt.setRawMode = (enabled) => modes.push(enabled);
  const pending = readKey(prompt, output);
  prompt.write(key + "\r");
  assert.equal(await pending, key);
  assert.equal(visible.includes(key), false);
  assert.ok(visible.includes("NVIDIA"));
  const stopped = readKey(prompt, output);
  prompt.write("\u0003");
  await assert.rejects(stopped, { message: "CANCELLED" });
  assert.equal(prompt.listenerCount("data"), 0);
  assert.deepEqual(modes, [true, false, true, false]);
});

test("el enlace privado habilita solo esta conexión y el servidor exige confirmar su vista previa", async (t) => {
  const seen = [];
  const { api, get, post, headers } = await serve(t, async (messages) => {
    seen.push(messages);
    return answer;
  });
  const r = await get("config");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(await r.json(), { connection: null });
  const config = await (await get("config", { headers })).json();
  assert.deepEqual(config, { connection: mock.info });
  assert.ok(!JSON.stringify(config).includes(api.access));
  for (const token of ["", "inválido", "0".repeat(43)]) {
    const denied = await post("prepare", task, { "X-Office-Session": token });
    assert.equal(denied.status, 403);
    assert.deepEqual(await denied.json(), { error: "LOCKED" });
  }
  const offline = await post(
    "run",
    { ...task, provider: "builtin" },
    { "X-Office-Session": "" },
  );
  assert.equal((await offline.json()).provider, "builtin");
  const preview = await (await post("prepare", task)).json();
  assert.equal(seen.length, 0);
  const { ticket } = preview;
  const result = await (await post("run", { ...task, ticket })).json();
  assert.deepEqual(result, { ...answer, provider: "agent", model: "revisor" });
  assert.deepEqual(seen, [preview.messages]);
  assert.deepEqual(await (await post("run", { ...task, ticket })).json(), {
    error: "EXPIRED",
  });
  api.revoke();
  assert.deepEqual(await (await get("config", { headers })).json(), {
    connection: null,
  });
  assert.equal((await post("prepare", task)).status, 403);
});

test("se rechazan otros orígenes, tipos, métodos y cuerpos dañados o demasiado grandes", async (t) => {
  const { get, post, headers, origin } = await serve(t);
  const outsider = "https://example.invalid";
  assert.equal(
    (await get("config", { headers: { ...headers, Origin: outsider } })).status,
    404,
  );
  assert.equal(
    (
      await get("config", {
        headers: { ...headers, "Sec-Fetch-Site": "cross-site" },
      })
    ).status,
    404,
  );
  assert.equal((await get("config?more")).status, 404);
  assert.equal((await get("run")).status, 404);
  assert.equal((await post("config", task)).status, 404);
  assert.equal(
    (
      await get("prepare", {
        method: "POST",
        body: "{}",
        headers: { "Content-Type": "application/json" },
      })
    ).status,
    404,
  );
  assert.equal((await post("prepare", task, { Origin: outsider })).status, 404);
  assert.equal(
    (await post("prepare", task, { "Content-Type": "text/plain" })).status,
    400,
  );
  const hostStatus = await new Promise((resolve, reject) => {
    http
      .get(
        origin + "/assistant/config",
        { headers: { host: "example.invalid" }, agent: false },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      )
      .on("error", reject);
  });
  assert.equal(hostStatus, 404);
  for (const body of [
    "{",
    "null",
    "1",
    "[]",
    JSON.stringify({ ...task, notes: ["x".repeat(140000)] }),
  ]) {
    const res = await post("prepare", body);
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: "INVALID" });
  }
  const tooBig = await new Promise((resolve, reject) => {
    const req = http.request(
      origin + "/assistant/prepare",
      { headers, agent: false, method: "POST" },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
    req.write("a".repeat(90000));
    req.end("a".repeat(90000));
  });
  assert.equal(tooBig, 400);
});

test("el cierre del cliente interrumpe el modelo sin reflejar errores internos", async (t) => {
  const started = Promise.withResolvers();
  const stopped = Promise.withResolvers();
  let n = 0;
  const { post } = await serve(t, async (messages, signal) => {
    if (!n++) throw new Error(key);
    started.resolve();
    await new Promise((resolve) =>
      signal.addEventListener("abort", resolve, { once: true }),
    );
    stopped.resolve();
    return answer;
  });
  async function run(signal) {
    const { ticket } = await (await post("prepare", task)).json();
    return post("run", { ...task, ticket }, {}, signal);
  }
  const failed = await run();
  assert.deepEqual(await failed.json(), { error: "UNAVAILABLE" });
  const cancel = new AbortController();
  const pending = run(cancel.signal);
  await started.promise;
  cancel.abort();
  await assert.rejects(pending, { name: "AbortError" });
  await stopped.promise;
});

test("el servidor confirma modo, entrada y techo de la consulta sin aceptar presupuestos del cliente", async (t) => {
  const received = [];
  const { post } = await serve(t, async (messages, signal, maxTokens) => {
    received.push({ messages, maxTokens });
    return answer;
  });
  const input = {
    ...task,
    tokenMode: "efficient",
    notes: ["Ejemplo", "Ejemplo"],
  };
  const preview = await (await post("prepare", input)).json();
  assert.equal(preview.budget.maxTokens, 768);
  assert.equal(preview.budget.duplicateNotes, 1);
  assert.equal(
    (await post("prepare", { ...input, maxTokens: 9999 })).status,
    400,
  );
  assert.equal(
    (await post("run", { ...input, ticket: preview.ticket, tokenMode: "full" }))
      .status,
    409,
  );
  assert.equal(received.length, 0);
  const next = await (await post("prepare", input)).json();
  assert.equal(
    (await post("run", { ...input, ticket: next.ticket })).status,
    200,
  );
  assert.deepEqual(received, [{ messages: next.messages, maxTokens: 768 }]);
});

test("la conexión pertenece a un proceso, viaja por cabecera y se aísla de otras sesiones", async (t) => {
  const { createAssistantAPI } = await lib();
  const calls = [];
  const model = {
    info: {
      id: "agent",
      label: "Ejemplo",
      model: "local-1",
      origin: "http://127.0.0.1:8080",
      fingerprint: "huella",
      remote: false,
      maxTokens: 1024,
    },
    async complete(messages) {
      calls.push(messages);
      return {
        text: "Respuesta local de prueba",
        usage: null,
        truncated: false,
      };
    },
  };
  async function start() {
    const api = createAssistantAPI(model);
    const app = http.createServer((req, res) =>
      api.handle(req, res, app.address().port),
    );
    app.once("close", api.revoke);
    app.listen(0, "127.0.0.1");
    await once(app, "listening");
    t.after(() => {
      app.closeAllConnections();
      app.close();
    });
    return {
      base: "http://127.0.0.1:" + app.address().port,
      access: api.access,
    };
  }
  const { base, access } = await start();
  assert.match(access, /^[a-zA-Z0-9_-]{43}$/);
  const headers = {
    "Content-Type": "application/json",
    Origin: base,
    "X-Office-Session": access,
  };
  const config = await (
    await fetch(base + "/assistant/config", { headers })
  ).json();
  assert.deepEqual(config, { connection: model.info });
  const second = await start();
  const old = await fetch(second.base + "/assistant/config", {
    headers: { ...headers, Origin: second.base },
  });
  assert.deepEqual(await old.json(), { connection: null });
  const task = {
    caseId: "dev",
    role: "ceo",
    prompt: "Propón una validación",
    provider: "agent",
    notes: [],
  };
  const post = async (path, payload) =>
    (
      await fetch(base + "/assistant/" + path, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      })
    ).json();
  const preview = await post("prepare", task);
  assert.equal(calls.length, 0);
  const result = await post("run", { ...task, ticket: preview.ticket });
  assert.equal(result.text, "Respuesta local de prueba");
  assert.deepEqual(calls, [preview.messages]);
  for (const path of ["/assistant/config"]) {
    const value = await (await fetch(base + path)).text();
    assert.ok(
      !value.includes(access) &&
        !value.includes(task.prompt) &&
        !value.includes(result.text),
    );
  }
});
