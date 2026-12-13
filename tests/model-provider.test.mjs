import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import http from "node:http";
import https from "node:https";

const load = () => import("../src/model-provider.ts");
const key = "credencial-ficticia-de-prueba";
const conversation = [
  { role: "system", content: "Redacta un plan breve." },
  { role: "user", content: "Prepara dos pantallas." },
];
const result = {
  choices: [
    {
      finish_reason: "stop",
      message: {
        role: "assistant",
        content: "  Propuesta de prueba. ",
        reasoning_content: "dato descartado",
      },
    },
  ],
  usage: { prompt_tokens: 20, completion_tokens: 12, total_tokens: 32 },
};
const expected = {
  text: "Propuesta de prueba.",
  usage: { input: 20, output: 12 },
  truncated: false,
};

function intercept(t, answers) {
  const calls = [];
  for (const client of [http, https])
    t.mock.method(client, "request", (url, options, receive) => {
      const req = new EventEmitter();
      req.end = (body) => {
        calls.push({
          client,
          url: url.toString(),
          options,
          body: JSON.parse(body),
        });
        queueMicrotask(() => {
          const next = answers.shift();
          if (next instanceof Error) {
            req.emit("error", next);
            return;
          }
          if (next === null) {
            options.signal.addEventListener(
              "abort",
              () => req.emit("error", options.signal.reason),
              { once: true },
            );
            return;
          }
          const res = Readable.from(
            next.chunks ?? [Buffer.from(JSON.stringify(next.body ?? result))],
          );
          res.headers = {
            "content-type": "application/json; charset=utf-8",
            ...next.headers,
          };
          res.statusCode = next.status ?? 200;
          receive(res);
        });
      };
      return req;
    });
  return calls;
}

test("el destino y el modelo se fijan en el servidor sin exponer claves", async () => {
  const { createModel } = await load();
  const provider = createModel({ id: "nvidia", key });
  const profile = provider.info;
  assert.equal(profile.id, "nvidia");
  assert.equal(profile.model, "nvidia/nemotron-3.5-lightning-30b-a3b");
  assert.equal(profile.origin, "https://integrate.api.nvidia.com");
  assert.equal(profile.remote, true);
  assert.equal(profile.maxTokens, 1024);
  assert.match(profile.fingerprint, /^[a-f0-9]{64}$/);
  assert.ok(Object.isFrozen(profile));
  assert.equal(JSON.stringify(provider).includes(key), false);
  assert.equal(
    createModel({ id: "nvidia", key: "otra-clave-de-prueba" }).info.fingerprint,
    profile.fingerprint,
  );
  const a = createModel({ id: "agent", model: "oficina" });
  const b = createModel({ id: "agent", model: "otro" });
  assert.notEqual(a.info.fingerprint, b.info.fingerprint);
  assert.equal(a.info.remote, false);
  for (const config of [
    null,
    {},
    { id: "nvidia" },
    { id: "nvidia", key, origin: "https://example.invalid" },
    { id: "nvidia", key, model: "otro" },
    { id: "nvidia", key: " " },
    { id: "nvidia", key: "no\ncabecera" },
    { id: "otros", key },
    { id: "ollama", key, model: "modelo" },
    { id: "agent", model: "local", port: 88 },
    ...[
      "",
      " x",
      "modelo:cloud",
      "modelo-CLOUD",
      "cloud/nombre",
      "https://example.invalid",
      "host:8080/modelo",
      "user/../id",
      "a\nb",
    ].map((model) => ({ id: "ollama", model })),
  ]) {
    assert.throws(() => createModel(config), { message: "INVALID" });
  }
});

test("Nemotron recibe una única solicitud de texto y solo entrega la respuesta final", async (t) => {
  const { createModel } = await load();
  const calls = intercept(t, [{}]);
  const provider = createModel({ id: "nvidia", key });
  assert.deepEqual(await provider.complete(conversation), expected);
  assert.equal(calls.length, 1);
  const [{ client, url, options, body }] = calls;
  assert.equal(client, https);
  assert.equal(url, "https://integrate.api.nvidia.com/v1/chat/completions");
  assert.equal(options.method, "POST");
  assert.equal(options.agent, false);
  assert.equal(options.headers.Authorization, "Bearer " + key);
  assert.equal(options.headers["Content-Type"], "application/json");
  assert.deepEqual(body, {
    messages: conversation,
    model: provider.info.model,
    max_tokens: 1024,
    stream: false,
    chat_template_kwargs: { enable_thinking: false },
  });
});

test("Ollama, LM Studio y agente solo alcanzan el puerto local previsto y usan su propia identidad", async (t) => {
  const { createModel } = await load();
  const calls = intercept(t, [{}, {}, {}, {}]);
  const local = "token-local-ficticio";
  for (const [id, model, port, bearer] of [
    ["ollama", "nemotron-3-nano:4b", 11434],
    ["lm-studio", "equipo/nemo.Q4_K_M", 1234, local],
    ["agent", "ejemplo", 8080],
    ["lm-studio", "a", 1234],
  ]) {
    const provider = createModel({
      id,
      model,
      ...(bearer ? { key: bearer } : {}),
    });
    assert.deepEqual(await provider.complete(conversation), expected);
    const { client, url, options, body } = calls.at(-1);
    assert.equal(client, http);
    assert.equal(options.agent, false);
    assert.equal(url, "http://127.0.0.1:" + port + "/v1/chat/completions");
    assert.equal(
      options.headers.Authorization,
      bearer ? "Bearer " + bearer : undefined,
    );
    assert.equal(body.model, model);
    assert.equal(body.chat_template_kwargs, undefined);
    assert.ok(!JSON.stringify(provider).includes(local));
  }
  assert.equal(calls.length, 4);
});

test("no sigue redirecciones ni reintenta, y no reenvía diagnósticos del proveedor", async (t) => {
  const { createModel } = await load();
  const scenarios = [
    [202, "UNAVAILABLE"],
    [301, "UNAVAILABLE"],
    [307, "UNAVAILABLE"],
    [400, "UNAVAILABLE"],
    [401, "AUTH"],
    [403, "AUTH"],
    [429, "RATE_LIMIT"],
    [503, "UNAVAILABLE"],
  ];
  const calls = intercept(t, [
    ...scenarios.map(([status]) => ({
      status,
      headers: { location: "https://example.invalid" },
      body: { message: key },
    })),
    new Error(key),
  ]);
  const provider = createModel({ id: "nvidia", key });
  for (const [, message] of scenarios)
    await assert.rejects(provider.complete(conversation), { message });
  await assert.rejects(provider.complete(conversation), {
    message: "UNAVAILABLE",
  });
  assert.equal(calls.length, scenarios.length + 1);
});

test("respuestas acotadas, sin instrucciones de herramienta, reflejos de clave ni trazas de razonamiento", async (t) => {
  const { createModel } = await load();
  const invalid = [
    { headers: { "content-type": "text/event-stream" } },
    { headers: { "content-length": "9999999" } },
    { chunks: [Buffer.alloc(66000), Buffer.alloc(66000)] },
    { chunks: [Buffer.from("{")] },
    { chunks: [Buffer.from([255])] },
    { body: { choices: [] } },
    ...[
      "",
      " ",
      "<think>privado</think> final",
      "interno</think>",
      key,
      "x".repeat(6001),
    ].map((content) => ({
      body: { choices: [{ message: { content }, finish_reason: "stop" }] },
    })),
    {
      body: {
        choices: [
          {
            message: { content: "Texto", tool_calls: [{}] },
            finish_reason: "stop",
          },
        ],
      },
    },
    {
      body: {
        choices: [
          { message: { content: "Texto" }, finish_reason: "tool_calls" },
        ],
      },
    },
  ];
  const calls = intercept(t, [
    ...invalid,
    {
      body: {
        choices: [{ message: { content: "visible" }, finish_reason: "length" }],
        usage: { prompt_tokens: -1, completion_tokens: 7 },
      },
    },
    { body: { choices: result.choices } },
  ]);
  const provider = createModel({ id: "nvidia", key });
  for (const _ of invalid)
    await assert.rejects(provider.complete(conversation), {
      message: "INVALID_RESPONSE",
    });
  assert.deepEqual(await provider.complete(conversation), {
    text: "visible",
    truncated: true,
    usage: null,
  });
  assert.deepEqual(await provider.complete(conversation), {
    ...expected,
    usage: null,
  });
  assert.equal(calls.length, invalid.length + 2);
});

test("cancelar no abre una conexión nueva y el plazo cubre la respuesta", async (t) => {
  const { createModel } = await load();
  const provider = createModel({ id: "agent", model: "equipo" });
  const calls = intercept(t, [null, null]);
  await assert.rejects(provider.complete(conversation, AbortSignal.abort()), {
    message: "CANCELLED",
  });
  assert.equal(calls.length, 0);
  const c = new AbortController();
  const pending = provider.complete(conversation, c.signal);
  await new Promise((resolve) => setImmediate(resolve));
  c.abort();
  await assert.rejects(pending, { message: "CANCELLED" });
  const short = new AbortController();
  t.mock.method(AbortSignal, "timeout", (ms) => {
    assert.ok(ms >= 1000 && ms <= 90000);
    return short.signal;
  });
  const delayed = provider.complete(conversation);
  await new Promise((resolve) => setImmediate(resolve));
  short.abort();
  await assert.rejects(delayed, { message: "TIMEOUT" });
  assert.equal(calls.length, 2);
});

test("una clave pegada por error no se usa como texto, modelo ni credencial de otro destino", async (t) => {
  const { createModel } = await load();
  const calls = intercept(t, [{}]);
  const provider = createModel({ id: "nvidia", key });
  await assert.rejects(
    provider.complete([{ role: "user", content: "Texto " + key }]),
    { message: "INVALID" },
  );
  const token = ["nvapi", "ejemplo-sintetico"].join("-");
  for (const id of ["ollama", "lm-studio", "agent"]) {
    assert.throws(() => createModel({ id, model: token }), {
      message: "INVALID",
    });
    assert.throws(() => createModel({ id, model: "modelo", key: token }), {
      message: "INVALID",
    });
  }
  assert.equal(calls.length, 0);
});

test("la información pública de un perfil nunca contiene su credencial local", async () => {
  const { createModel } = await load();
  for (const id of ["lm-studio", "agent"]) {
    assert.throws(() => createModel({ id, model: "oficina/" + key, key }), {
      message: "INVALID",
    });
  }
});

test("se comprueba el identificador de modelo declarado por el servidor", async (t) => {
  const { createModel } = await load();
  const model = "nvidia/nemotron-3.5-lightning-30b-a3b";
  intercept(
    t,
    [
      "modelo-distinto",
      model,
      "nemotron-3.5-lightning-30b-a3b",
      "prueba:latest",
      "otro:latest",
    ].map((id) => ({ body: { ...result, model: id } })),
  );
  const provider = createModel({ id: "nvidia", key });
  await assert.rejects(provider.complete(conversation), {
    message: "INVALID_RESPONSE",
  });
  assert.deepEqual(await provider.complete(conversation), expected);
  assert.deepEqual(await provider.complete(conversation), expected);
  const local = createModel({ id: "ollama", model: "prueba" });
  assert.deepEqual(await local.complete(conversation), expected);
  await assert.rejects(local.complete(conversation), {
    message: "INVALID_RESPONSE",
  });
});
test(
  "la cancelación se mantiene al leer un cuerpo de respuesta detenido",
  { timeout: 3000 },
  async (t) => {
    const { createModel } = await load();
    const started = Promise.withResolvers();
    let stream;
    t.mock.method(http, "request", (url, options, resolve) => {
      const req = new EventEmitter();
      req.end = () => {
        stream = new Readable({
          read() {
            started.resolve();
          },
        });
        stream.statusCode = 200;
        stream.headers = { "content-type": "application/json" };
        resolve(stream);
      };
      return req;
    });
    const control = new AbortController();
    const pending = createModel({ id: "agent", model: "ejemplo" }).complete(
      conversation,
      control.signal,
    );
    await started.promise;
    const cancelled = assert.rejects(pending, { message: "CANCELLED" });
    control.abort();
    const guard = setTimeout(
      () => stream.destroy(new Error("sin cierre")),
      150,
    );
    try {
      await new Promise((resolve) => setImmediate(resolve));
      const closed = stream.destroyed;
      await cancelled;
      assert.equal(closed, true);
    } finally {
      clearTimeout(guard);
    }
  },
);

test("el presupuesto aprobado alcanza la API y los tres servicios locales con los mismos mensajes", async (t) => {
  const { createModel } = await load();
  const { createAssistant } = await import("../src/assistant.ts");
  const calls = intercept(
    t,
    Array.from({ length: 12 }, () => ({})),
  );
  for (const id of ["nvidia", "ollama", "lm-studio", "agent"]) {
    const model = createModel(
      id === "nvidia" ? { id, key } : { id, model: "ejemplo" },
    );
    const service = createAssistant(model);
    for (const mode of ["efficient", "focus", "full"]) {
      const params = {
        provider: id,
        caseId: "soc",
        role: "auditor",
        prompt: "Revisa los eventos.",
        notes: [
          "EV-12",
          "EV-12",
          ["Eventos", "Otra referencia. ".repeat(100).trim(), "Fin"].join(
            "\n\n",
          ),
        ],
        tokenMode: mode,
      };
      const count = calls.length;
      const preview = service.prepare(params);
      assert.equal(calls.length, count);
      const response = await service.run({ ...params, ticket: preview.ticket });
      assert.deepEqual(response.usage, expected.usage);
      assert.equal(calls.length, count + 1);
      const { body, client, url } = calls.at(-1);
      assert.equal(client, id === "nvidia" ? https : http);
      assert.equal(url, model.info.origin + "/v1/chat/completions");
      assert.deepEqual(body.messages, preview.messages);
      assert.equal(body.max_tokens, mode === "full" ? 1024 : 640);
      assert.equal(
        body.messages[1].content.includes("Otra referencia"),
        mode !== "focus",
      );
      assert.equal(body.max_tokens, preview.budget.maxTokens);
      assert.equal(body.tokenMode, undefined);
      assert.equal(body.budget, undefined);
      assert.equal(body.cache_control, undefined);
      assert.equal(model.info.maxTokens, 1024);
    }
  }
});

test("el adaptador rechaza límites de salida inválidos antes de conectar", async (t) => {
  const { createModel } = await load();
  const calls = intercept(t, [{}]);
  const model = createModel({ id: "agent", model: "ejemplo" });
  for (const cap of [0, -1, NaN, Infinity, 1.5, 1025, "512", null]) {
    await assert.rejects(model.complete(conversation, undefined, cap), {
      message: "INVALID",
    });
  }
  assert.equal(calls.length, 0);
});

test("los aciertos de caché comunicados son un subconjunto de la entrada, nunca ahorro supuesto", async (t) => {
  const { createModel } = await load();
  const counters = [0, 12, 20, -1, 1.2, 21, "10", null];
  intercept(
    t,
    counters.map((cached_tokens) => ({
      body: {
        ...result,
        usage: { ...result.usage, prompt_tokens_details: { cached_tokens } },
      },
    })),
  );
  const model = createModel({ id: "agent", model: "ejemplo" });
  for (const [index, n] of counters.entries()) {
    const response = await model.complete(conversation);
    assert.deepEqual(
      response.usage,
      index < 3 ? { ...expected.usage, cachedInput: n } : expected.usage,
    );
  }
});
