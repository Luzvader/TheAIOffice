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
