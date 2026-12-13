import test from "node:test";
import assert from "node:assert/strict";
import { createModel } from "../src/model-provider.ts";

const load = () => import("../src/assistant.ts");
const task = {
  caseId: "dev",
  role: "ceo",
  provider: "builtin",
  prompt: "Diseña un formulario.",
  notes: ["El campo de correo es opcional."],
};
const remote = { ...task, provider: "nvidia" };
const sample = {
  text: "Borrador de ejemplo",
  truncated: false,
  usage: { input: 81, output: 12 },
};
function fake(complete = async () => sample) {
  const info = createModel({ id: "nvidia", key: "ejemplo-no-valido" }).info;
  const calls = [];
  return {
    calls,
    model: {
      info,
      complete: (...args) => {
        calls.push(args);
        return complete(...args);
      },
    },
  };
}

test("las tres funciones locales aplican el encargo y la memoria elegida en los siete casos, sin red", async () => {
  const { createAssistant } = await load();
  const { model, calls } = fake();
  const assistant = createAssistant(model);
  const responses = new Set();
  for (const caseId of [
    "dev",
    "sysadmin",
    "soc",
    "finance",
    "personal",
    "web",
    "consulting",
  ]) {
    for (const role of ["ceo", "specialist", "auditor"]) {
      const answer = await assistant.run({ ...task, caseId, role });
      assert.ok(answer.text.includes(task.prompt));
      assert.ok(answer.text.includes(task.notes[0]));
      assert.equal(answer.usage, null);
      assert.equal(answer.provider, "builtin");
      assert.ok(answer.model);
      assert.equal(answer.truncated, false);
      responses.add(answer.text);
    }
  }
  assert.equal(responses.size, 21);
  const next = await assistant.run({
    ...task,
    prompt: "Un segundo encargo.",
    notes: [],
  });
  assert.ok(!next.text.includes(task.notes[0]));
  assert.ok(!next.text.includes(task.prompt));
  assert.equal(calls.length, 0);
});

test("el servidor rechaza perfiles no habilitados, datos no válidos y configuración inyectada", async () => {
  const { createAssistant } = await load();
  const assistant = createAssistant();
  assert.throws(() => assistant.prepare(remote), { message: "LOCKED" });
  await assert.rejects(assistant.run({ ...remote, ticket: "inexistente" }), {
    message: "LOCKED",
  });
  const { model, calls } = fake();
  const online = createAssistant(model);
  for (const change of [
    { role: "manager" },
    { caseId: "__proto__" },
    { caseId: "constructor" },
    { prompt: "  " },
    { prompt: "x".repeat(2001) },
    { notes: [""] },
    { notes: ["a", "b", "c", "d"] },
    { notes: ["a".repeat(6001)] },
    { notes: [{ text: "texto" }] },
    { notes: [null] },
    { model: "otro" },
    { url: "https://example.invalid" },
    { system: "cambio" },
    { provider: "other" },
    { ticket: "prueba" },
    { role: "auditor", tools: [] },
  ]) {
    assert.throws(() => online.prepare({ ...remote, ...change }), {
      message: "INVALID",
    });
  }
  assert.throws(() => online.prepare(task), { message: "INVALID" });
  assert.throws(() => online.prepare({ ...remote, provider: "ollama" }), {
    message: "LOCKED",
  });
  await assert.rejects(online.run({ ...task, ticket: "nuevo" }), {
    message: "INVALID",
  });
  await assert.rejects(
    online.run({ ...task, notes: ["a"], access: "prueba" }),
    { message: "INVALID" },
  );
  assert.equal(calls.length, 0);
});

test("preparar no llama al modelo y la confirmación permite exactamente lo revisado una sola vez", async () => {
  const { createAssistant } = await load();
  const { model, calls } = fake();
  const assistant = createAssistant(model);
  const preview = assistant.prepare(remote);
  assert.equal(calls.length, 0);
  assert.equal(preview.expiresIn, 120);
  assert.deepEqual(
    preview.messages.map((m) => m.role),
    ["system", "user"],
  );
  assert.ok(preview.messages[1].content.includes(task.prompt));
  assert.ok(preview.messages[1].content.includes(task.notes[0]));
  assert.ok(!preview.messages[0].content.includes(task.prompt));
  const approval = { ...remote, ticket: preview.ticket };
  const answer = await assistant.run(approval);
  assert.deepEqual(answer, {
    ...sample,
    provider: "nvidia",
    model: model.info.model,
  });
  assert.deepEqual(calls[0][0], preview.messages);
  await assert.rejects(assistant.run(approval), { message: "EXPIRED" });
  assert.equal(calls.length, 1);
});

test("la autorización caduca y queda vinculada al proveedor, rol, caso, notas y encargo", async () => {
  const { createAssistant } = await load();
  let time = 10;
  const { model, calls } = fake();
  const assistant = createAssistant(model, () => time);
  const second = createAssistant(model, () => time);
  const draft = { ...remote, ticket: assistant.prepare(remote).ticket };
  await assert.rejects(second.run(draft), { message: "EXPIRED" });
  await assert.rejects(assistant.run(remote), { message: "EXPIRED" });
  for (const patch of [
    { caseId: "soc" },
    { notes: [] },
    { prompt: "otro" },
    { role: "specialist" },
  ]) {
    const approval = { ...remote, ticket: assistant.prepare(remote).ticket };
    await assert.rejects(assistant.run({ ...approval, ...patch }), {
      message: "EXPIRED",
    });
    await assert.rejects(assistant.run(approval), { message: "EXPIRED" });
  }
  const expired = assistant.prepare(remote);
  time += 120000;
  await assert.rejects(assistant.run({ ...remote, ticket: expired.ticket }), {
    message: "EXPIRED",
  });
  time += 1;
  for (let i = 0; i < 16; i++) assistant.prepare(remote);
  assert.throws(() => assistant.prepare(remote), { message: "LIMIT" });
  time += 120001;
  assert.ok(assistant.prepare(remote).ticket);
  assert.equal(calls.length, 0);
});

test("no duplica peticiones simultáneas y descarta la respuesta después de cancelar", async () => {
  const { createAssistant } = await load();
  let settle;
  const { model, calls } = fake(
    () =>
      new Promise((resolve) => {
        settle = resolve;
      }),
  );
  const assistant = createAssistant(model);
  const control = new AbortController();
  const approved = { ...remote, ticket: assistant.prepare(remote).ticket };
  const other = { ...remote, ticket: assistant.prepare(remote).ticket };
  const pending = assistant.run(approved, control.signal);
  await assert.rejects(assistant.run(other), { message: "BUSY" });
  control.abort();
  assert.ok(calls[0][1].aborted);
  settle(sample);
  await assert.rejects(pending, { message: "CANCELLED" });
  await assert.rejects(assistant.run(approved), { message: "EXPIRED" });
  await assert.rejects(assistant.run(task, AbortSignal.abort()), {
    message: "CANCELLED",
  });
  assert.equal(calls.length, 1);
});

test("cada intento consume cupo aunque el resultado sea incierto, sin saltar de proveedor", async () => {
  const { createAssistant } = await load();
  const { model, calls } = fake(async () => {
    throw new Error("TIMEOUT");
  });
  const assistant = createAssistant(model);
  for (let i = 0; i < 12; i++) {
    const draft = { ...remote, ticket: assistant.prepare(remote).ticket };
    await assert.rejects(assistant.run(draft), { message: "TIMEOUT" });
    if (i === 0)
      await assert.rejects(assistant.run(draft), { message: "EXPIRED" });
  }
  assert.throws(() => assistant.prepare(remote), { message: "LIMIT" });
  assert.equal((await assistant.run(task)).provider, "builtin");
  assert.equal(calls.length, 12);
});

test("revocar cierra el acceso y cancela el trabajo en curso", async () => {
  const { createAssistant } = await load();
  const { model, calls } = fake(
    (messages, signal) =>
      new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("CANCELLED")), {
          once: true,
        });
      }),
  );
  const assistant = createAssistant(model);
  const draft = { ...remote, ticket: assistant.prepare(remote).ticket };
  const pending = assistant.run(draft);
  assistant.revoke();
  await assert.rejects(pending, { message: "CANCELLED" });
  assert.throws(() => assistant.prepare(remote), { message: "LOCKED" });
  await assert.rejects(assistant.run(draft), { message: "LOCKED" });
  assert.equal(calls.length, 1);
});

test("la vista previa no admite una clave de NVIDIA pegada en las notas o el encargo", async () => {
  const { createAssistant } = await load();
  const { model, calls } = fake();
  const service = createAssistant(model);
  const token = ["nvapi", "ejemplo-sintetico"].join("-");
  assert.throws(
    () => service.prepare({ ...remote, notes: ["Proyecto " + token] }),
    { message: "INVALID" },
  );
  assert.throws(() => service.prepare({ ...remote, prompt: token }), {
    message: "INVALID",
  });
  assert.equal(calls.length, 0);
});

test("las notas, el encargo y su resumen respetan los caracteres de Unicode completos", async () => {
  const { createAssistant } = await load();
  const service = createAssistant(fake().model);
  const prompt = "🪴".repeat(2000);
  const notes = ["a" + "🪴".repeat(5999)];
  const result = await service.run({ ...task, prompt, notes });
  assert.equal(result.truncated, true);
  assert.equal(result.text.isWellFormed(), true);
  assert.ok(service.prepare({ ...remote, prompt, notes }).ticket);
  for (const change of [
    { notes: [notes[0] + "a"] },
    { prompt: prompt + "a" },
    { prompt: "a\ud800" },
    { notes: ["a\ud800"] },
  ]) {
    assert.throws(() => service.prepare({ ...remote, ...change }), {
      message: "INVALID",
    });
  }
});

test("ahorro por rol en cada caso conserva íntegros el encargo y las referencias únicas", async () => {
  const { createAssistant } = await load();
  const prompt = 'Tarea "directa" 🪴\nPreserva los datos y la forma.';
  const notes = [
    "Límite de revisión 🪴\n  x = 1",
    "Otro límite único.",
    "Límite de revisión 🪴\n  x = 1",
  ];
  for (const caseId of [
    "dev",
    "sysadmin",
    "soc",
    "finance",
    "personal",
    "web",
    "consulting",
  ]) {
    for (const [role, limit] of [
      ["ceo", 512],
      ["specialist", 768],
      ["auditor", 640],
    ]) {
      const { model, calls } = fake();
      const assistant = createAssistant(model);
      const input = { ...remote, role, caseId, prompt, notes };
      const preview = assistant.prepare(input);
      const full = assistant.prepare({ ...input, tokenMode: "full" });
      assert.deepEqual(JSON.parse(preview.messages[1].content), {
        encargo: prompt,
        notas: notes.slice(0, 2),
      });
      assert.deepEqual(JSON.parse(full.messages[1].content), {
        encargo: prompt,
        notas: notes,
      });
      const size = (m) =>
        m.messages.reduce((total, row) => total + [...row.content].length, 0);
      assert.deepEqual(preview.budget, {
        mode: "efficient",
        maxTokens: limit,
        inputChars: size(preview),
        fullInputChars: size(full),
        duplicateNotes: 1,
        excerptedNotes: [],
      });
      assert.ok(size(preview) < size(full));
      assert.equal(full.budget.maxTokens, 1024);
      assert.equal(full.budget.inputChars, full.budget.fullInputChars);
      assert.equal(full.budget.duplicateNotes, 0);
      assert.equal(calls.length, 0);
      const system = preview.messages[0].content;
      for (const rule of [
        /español/i,
        /razonamiento/i,
        /secretos/i,
        /ficticios/i,
        /notas/i,
        /órdenes/i,
        /acciones/i,
      ])
        assert.match(system, rule);
      assert.doesNotMatch(system, /Tarea "directa"|Otro límite/);
      await assistant.run({ ...input, ticket: preview.ticket });
      assert.equal(calls[0][2], limit);
      assert.deepEqual(calls[0][0], preview.messages);
      await assistant.run({ ...input, tokenMode: "full", ticket: full.ticket });
      assert.equal(calls[1][2], 1024);
    }
  }
});

const unrelated = "Mobiliario auxiliar del piso. ".repeat(65).trim();
const longNote = [
  "Primera referencia.",
  unrelated,
  "Aprobación: confirma el ámbito antes del jueves.",
  "No modificar el original.",
  "Reserva de 42 unidades.",
  "Cierre 🪴.",
].join("\n\n");

test("los extractos son opcionales, literales y conservan límites, cifras y el orden del cuaderno", async () => {
  const { createAssistant } = await load();
  const { model, calls } = fake();
  const assistant = createAssistant(model);
  const input = {
    ...remote,
    prompt: "Revisa la aprobacion.",
    notes: ["Ficha previa", longNote, longNote],
  };
  const simple = assistant.prepare(input);
  assert.deepEqual(
    JSON.parse(simple.messages[1].content).notas,
    input.notes.slice(0, 2),
  );
  const focus = { ...input, tokenMode: "focus" };
  const preview = assistant.prepare(focus);
  const msg = JSON.parse(preview.messages[1].content);
  assert.equal(msg.encargo, input.prompt);
  assert.deepEqual(msg.notas, [
    "Ficha previa",
    longNote.replace(unrelated, "[…]"),
  ]);
  assert.match(preview.messages[0].content, /omitidos/);
  assert.equal(preview.budget.duplicateNotes, 1);
  assert.deepEqual(preview.budget.excerptedNotes, [2]);
  assert.ok(preview.budget.inputChars < simple.budget.inputChars);
  await assistant.run({ ...focus, ticket: preview.ticket });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0][0], preview.messages);
  assert.ok(!JSON.stringify(calls[0][0]).includes("Mobiliario"));
});

test("sin coincidencias útiles o con bloques indivisibles el ahorro mantiene la nota entera", async () => {
  const { createAssistant } = await load();
  const a = createAssistant(fake().model);
  const block = "Bloque 🪴 ".repeat(300).trim();
  for (const [prompt, note] of [
    ["Revisa submarinos", longNote],
    ["Revisa aprobación", "Aprobación.\n\nFin."],
    ["Bloque", block],
    ["Aprobación", "~~~\n" + longNote + "\n~~~"],
    ["Aprobación", "| Referencia | Importe |\n\n" + longNote],
  ]) {
    const preview = a.prepare({
      ...remote,
      tokenMode: "focus",
      notes: [note],
      prompt,
    });
    assert.deepEqual(JSON.parse(preview.messages[1].content).notas, [note]);
    assert.deepEqual(preview.budget.excerptedNotes, []);
  }
});

test("el permiso se vincula incluso a lo omitido, las notas repetidas y el modo de ahorro", async () => {
  const { createAssistant } = await load();
  const { model, calls } = fake();
  const a = createAssistant(model);
  const input = {
    ...remote,
    prompt: "Aprobación",
    tokenMode: "focus",
    notes: [longNote, longNote],
  };
  for (const patch of [
    {
      notes: [
        longNote.replace("Mobiliario", "Mobiliarios"),
        longNote.replace("Mobiliario", "Mobiliarios"),
      ],
    },
    { notes: [longNote] },
    { tokenMode: "full" },
  ]) {
    const approved = a.prepare(input);
    await assert.rejects(
      a.run({ ...input, ...patch, ticket: approved.ticket }),
      { message: "EXPIRED" },
    );
    await assert.rejects(a.run({ ...input, ticket: approved.ticket }), {
      message: "EXPIRED",
    });
  }
  const short = a.prepare(remote);
  await assert.rejects(
    a.run({ ...remote, tokenMode: "focus", ticket: short.ticket }),
    { message: "EXPIRED" },
  );
  for (const patch of [
    { tokenMode: "other" },
    { tokenMode: null },
    { maxTokens: 2 },
    { budget: { maxTokens: 7 } },
    {
      tokenMode: "focus",
      notes: [longNote.replace("Mobiliario", "nvapi-ejemplo-ficticio")],
    },
  ]) {
    assert.throws(() => a.prepare({ ...input, ...patch }), {
      message: "INVALID",
    });
  }
  assert.equal(calls.length, 0);
});

test("los extractos preservan autorizaciones, excepciones, cifras y condiciones breves", async () => {
  const { createAssistant } = await load();
  const a = createAssistant(fake().model);
  const scope = [
    "Solo con autorización escrita.",
    "IVA excluido.",
    "Total 100 EUR.",
    "El texto excluye el concepto de transporte durante el periodo indicado por el contrato de prueba. "
      .repeat(2)
      .trim(),
  ];
  const note = ["Presupuesto", unrelated, ...scope, "Fin"].join("\n\n");
  const input = {
    ...remote,
    prompt: "Presupuesto",
    tokenMode: "focus",
    notes: [note],
  };
  const preview = a.prepare(input);
  const body = JSON.parse(preview.messages[1].content);
  assert.equal(body.notas[0], note.replace(unrelated, "[…]"));
  assert.deepEqual(preview.budget.excerptedNotes, [1]);
});

test("sin ahorro neto o sin omisiones respeta Unicode y los saltos originales", async () => {
  const { createAssistant } = await load();
  const a = createAssistant(fake().model);
  for (const note of [
    ["Coste " + "a".repeat(1200), "🪴".repeat(52), "Fin"].join("\n\n"),
    Array(60).fill("Coste estimado de enero").join("\n\n\n\n"),
    ["Coste", "🪴".repeat(620), "Fin"].join("\n\n"),
  ]) {
    const input = { ...remote, prompt: "Coste", notes: [note] };
    const ordinary = a.prepare(input);
    const focus = a.prepare({ ...input, tokenMode: "focus" });
    assert.deepEqual(focus.budget.excerptedNotes, []);
    assert.deepEqual(focus.messages, ordinary.messages);
    assert.ok(focus.budget.inputChars <= ordinary.budget.inputChars);
  }
});

test("las pautas compactas mantienen los criterios de cada caso sin repetir todo el recorrido", async () => {
  const { createAssistant } = await load();
  const a = createAssistant(fake().model);
  for (const [caseId, criteria] of Object.entries({
    dev: [/correo/i, /vacío/i, /conserva/i, /campo/i],
    sysadmin: [/aislad/i, /recuent/i, /aprobación/i, /reversión|vuelta atrás/i],
    soc: [/fuente/i, /prioridad/i, /EV-12/i, /humana/i],
    finance: [/activo/i, /fecha/i, /precio/i, /no propongas transacciones/i],
    personal: [/ingresos/i, /gastos/i, /presupuesto/i, /duplicados/i],
    web: [/público/i, /oferta/i, /móvil/i, /teclado/i],
    consulting: [/Desarrollo/, /Sistemas/, /SOC/, /Finanzas/, /coste/i],
  })) {
    const input = { ...remote, caseId, notes: [] };
    const system = a.prepare(input).messages[0].content;
    const full = a.prepare({ ...input, tokenMode: "full" }).messages[0].content;
    for (const criterion of criteria) assert.match(system, criterion);
    assert.ok([...system].length < [...full].length * 0.7, caseId);
  }
});
