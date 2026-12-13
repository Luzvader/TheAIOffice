import assert from "node:assert/strict";
import test from "node:test";
import { createBrain } from "../src/view/brain.mjs";

const phrase = () => crypto.randomUUID();
const failure = (message) => ({ message });

function memory() {
  const values = new Map();
  return {
    values,
    async read(id) {
      return values.get(id);
    },
    async write(id, expected, next) {
      if (values.get(id) !== expected) return false;
      values.set(id, next);
      return true;
    },
  };
}

async function setup(store = memory()) {
  const brain = createBrain(store);
  const password = phrase();
  const book = await brain.create("uno", password);
  return { store, brain, password, book };
}

test("el módulo se importa sin DOM y no sustituye un almacén inaccesible por memoria volátil", async () => {
  await assert.rejects(createBrain().exists("uno"), failure("STORAGE"));
  const broken = createBrain({
    async read() {
      throw new Error(phrase());
    },
  });
  await assert.rejects(broken.unlock("uno", phrase()), failure("STORAGE"));
});

test("valida nombre y frase antes de usar el almacén, sin sobrescribir cuadernos", async () => {
  const { brain, password } = await setup();
  for (const name of ["", "A", "1a", "a\n", "a_", "á", "a".repeat(49), ["a"]]) {
    await assert.rejects(brain.exists(name), failure("INVALID"));
  }
  for (const value of [
    undefined,
    123,
    "x".repeat(11),
    "x".repeat(257),
    "\ud800".repeat(12),
  ]) {
    await assert.rejects(brain.create("otro", value), failure("INVALID"));
  }
  assert.equal(await brain.exists("uno"), true);
  assert.equal(await brain.exists("otro"), false);
  await assert.rejects(brain.unlock("otro", password), failure("NOT_FOUND"));
  await assert.rejects(brain.create("uno", phrase()), failure("EXISTS"));
  await assert.rejects(brain.unlock("uno", phrase()), failure("BAD_PASSWORD"));
  const name = "a" + "-9".repeat(23) + "z";
  for (const length of [12, 256]) {
    const value = phrase().repeat(8).slice(0, length);
    await brain.create(length === 12 ? "a" : name, value);
  }
});

test("solo devuelve copias de las notas del caso, por relevancia y fecha", async () => {
  const { brain, book, password } = await setup();
  const first = await book.save("dev", "  Presupúesto CAFÉ  ");
  assert.deepEqual(Object.keys(first).sort(), ["id", "text", "updatedAt"]);
  assert.equal(first.text, "Presupúesto CAFÉ");
  assert.ok(
    Number.isSafeInteger(first.updatedAt) && first.updatedAt <= Date.now(),
  );
  const second = await book.save("dev", "cafe");
  const third = await book.save("dev", "cambio de fase");
  assert.deepEqual(await book.list("dev"), [third, second, first]);
  assert.deepEqual(await book.list("dev", "  presupuesto cafe "), [
    first,
    second,
  ]);
  assert.deepEqual(await book.list("dev", "inexistente"), []);
  (await book.list("dev"))[0].text = "otra";
  first.text = "editada";
  assert.equal(
    (await book.list("dev", "presupuesto"))[0].text,
    "Presupúesto CAFÉ",
  );
  const updated = await book.save("dev", "nueva", first.id);
  assert.equal(updated.id, first.id);
  await book.remove("dev", second.id);
  assert.deepEqual(await (await brain.unlock("uno", password)).list("dev"), [
    updated,
    third,
  ]);
});

test("los identificadores no permiten saltar entre cuadernos ni entre casos", async () => {
  const { brain, book, password } = await setup();
  const other = await brain.create("dos", password);
  const { id } = await book.save("soc", "registro");
  for (const caseId of [
    "dev",
    "sysadmin",
    "finance",
    "personal",
    "web",
    "consulting",
  ]) {
    const note = await book.save(caseId, caseId);
    await assert.rejects(book.save(caseId, "cambio", id), failure("NOT_FOUND"));
    await assert.rejects(book.remove(caseId, id), failure("NOT_FOUND"));
    assert.deepEqual(await book.list(caseId), [note]);
  }
  await assert.rejects(other.save("soc", "cambio", id), failure("NOT_FOUND"));
  await assert.rejects(other.remove("soc", id), failure("NOT_FOUND"));
  assert.deepEqual(await other.list("soc"), []);
  await book.clear("soc");
  const reopened = await brain.unlock("uno", password);
  assert.deepEqual(await reopened.list("soc"), []);
  assert.equal((await reopened.list("web")).length, 1);
});

test("rechaza casos, textos y filtros inválidos, limita el total y permite editar al alcanzar el tope", async () => {
  const { book } = await setup();
  for (const value of ["", "   ", 7, null, "a".repeat(6001), "\udfff"]) {
    await assert.rejects(book.save("web", value), failure("INVALID"));
  }
  for (const op of [
    book.save("all", "x"),
    book.clear("__proto__"),
    book.list(["web"]),
    book.list("web", 3),
    book.save("web", "x", null),
    book.remove("dev"),
  ]) {
    await assert.rejects(op, failure("INVALID"));
  }
  const note = await book.save("web", "x".repeat(6000));
  for (let n = 1; n < 256; n++) await book.save("dev", String(n));
  await assert.rejects(book.save("web", "una más"), failure("LIMIT"));
  await book.save("web", "editada", note.id);
  await book.remove("web", note.id);
  await book.save("soc", "libre");
});

test("un respaldo autenticado solo se restaura con la frase y el nombre originales en un destino libre", async () => {
  const { store, book, password } = await setup();
  const before = JSON.parse(await book.backup());
  const note = await book.save("finance", phrase());
  const copy = await book.backup();
  const data = JSON.parse(copy);
  assert.notEqual(before.iv, data.iv);
  assert.equal(data.salt, before.salt);
  assert.equal(atob(data.salt).length, 16);
  assert.equal(atob(data.iv).length, 12);
  for (const field of [password, note.text, note.id, "finance"]) {
    assert.ok(!copy.includes(field));
    assert.ok(!JSON.stringify([...store.values]).includes(field));
  }
  book.lock();
  const destination = memory();
  const fresh = createBrain(destination);
  await assert.rejects(
    fresh.restore("dos", password, copy),
    failure("INVALID"),
  );
  await assert.rejects(
    fresh.restore("uno", phrase(), copy),
    failure("BAD_PASSWORD"),
  );
  assert.equal(destination.values.size, 0);
  const restored = await fresh.restore("uno", password, copy);
  assert.deepEqual(await restored.list("finance"), [note]);
  assert.notEqual(JSON.parse(await restored.backup()).salt, data.salt);
  restored.lock();
  assert.deepEqual(
    await (
      await createBrain(destination).unlock("uno", password)
    ).list("finance"),
    [note],
  );
  await assert.rejects(fresh.restore("uno", password, copy), failure("EXISTS"));
});

test("rechaza copias alteradas, ambiguas y sobredimensionadas sin persistirlas", async () => {
  const { book, password } = await setup();
  const fresh = createBrain(memory());
  const copy = await book.backup();
  const data = JSON.parse(copy);
  for (const invalid of [
    null,
    "",
    "null",
    "[]",
    "{",
    copy + " ",
    JSON.stringify({ ...data, version: 2 }),
    JSON.stringify({ ...data, extra: 1 }),
    JSON.stringify({ ...data, salt: null }),
    JSON.stringify({ ...data, iv: "!!!!!!!!!!!!!!!!!" }),
    JSON.stringify({ ...data, ciphertext: "AA==" }),
  ]) {
    await assert.rejects(
      fresh.restore("uno", password, invalid),
      failure("INVALID"),
    );
  }
  await assert.rejects(
    fresh.restore("uno", password, "a".repeat(4 * 1024 * 1024 + 1)),
    failure("LIMIT"),
  );
  for (const key of ["salt", "iv", "ciphertext"]) {
    const value = data[key];
    const changed = (value[0] === "A" ? "B" : "A") + value.slice(1);
    await assert.rejects(
      fresh.restore(
        "uno",
        password,
        JSON.stringify({ ...data, [key]: changed }),
      ),
      failure("BAD_PASSWORD"),
    );
  }
  assert.equal(await fresh.exists("uno"), false);
});

test("el bloqueo invalida incluso lecturas detenidas y evita escrituras aún sin iniciar", async () => {
  const { book, store, brain, password } = await setup();
  let resume;
  const gate = new Promise((resolve) => {
    resume = resolve;
  });
  const read = store.read;
  store.read = async (id) => {
    await gate;
    return read(id);
  };
  const pending = [
    book.list("web"),
    book.backup(),
    book.save("web", "pendiente"),
  ];
  book.lock();
  book.lock();
  for (const op of [
    ...pending,
    book.list("dev"),
    book.backup(),
    book.save("dev", "x"),
    book.remove("dev", "id"),
    book.clear("dev"),
  ]) {
    await assert.rejects(op, failure("LOCKED"));
  }
  resume();
  const reopened = await brain.unlock("uno", password);
  assert.deepEqual(await reopened.list("web"), []);
});

test("creación y guardado simultáneos se resuelven con un único ganador", async () => {
  const { book, brain, password } = await setup();
  async function race(ops, code) {
    const results = await Promise.allSettled(ops);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(
      results.find((r) => r.status === "rejected").reason.message,
      code,
    );
    return results.findIndex((r) => r.status === "fulfilled");
  }
  await race(
    [brain.create("dos", password), brain.create("dos", password)],
    "EXISTS",
  );
  const handles = [book, await brain.unlock("uno", password)];
  const winner = await race(
    handles.map((handle, i) => handle.save("dev", String(i))),
    "CONFLICT",
  );
  const stale = handles[1 - winner];
  await assert.rejects(stale.clear("dev"), failure("CONFLICT"));
  await assert.rejects(stale.backup(), failure("CONFLICT"));
  await assert.rejects(stale.list("dev"), failure("CONFLICT"));
  assert.equal((await handles[winner].list("dev"))[0].text, String(winner));
});

test("un error de almacenamiento no publica cambios en la sesión ni expone detalles", async () => {
  const { book, store } = await setup();
  const copy = await book.backup();
  store.write = async () => {
    throw new Error(phrase());
  };
  await assert.rejects(book.save("web", phrase()), failure("STORAGE"));
  assert.deepEqual(await book.list("web"), []);
  assert.equal(await book.backup(), copy);
});

test("mide los límites en puntos de código y descarta pares UTF-16 incompletos", async () => {
  const { brain, book } = await setup();
  await assert.rejects(
    brain.create("corto", "🌿".repeat(6)),
    failure("INVALID"),
  );
  const value = "🌿".repeat(256);
  const created = await brain.create("largo", value);
  created.lock();
  (await brain.unlock("largo", value)).lock();
  const text = "🌿".repeat(6000);
  const note = await book.save("dev", text);
  assert.deepEqual(await book.list("dev", text), [note]);
  await assert.rejects(book.save("dev", text + "a"), failure("INVALID"));
  await assert.rejects(book.list("dev", "\udfff"), failure("INVALID"));
});

test("valida tipos antes de procesar campos arbitrariamente anidados de una copia", async () => {
  const { book, password } = await setup();
  const data = JSON.parse(await book.backup());
  const nested = "[".repeat(20000) + "0" + "]".repeat(20000);
  const bad = JSON.stringify({ ...data, iv: null }).replace(
    '"iv":null',
    '"iv":' + nested,
  );
  const target = createBrain(memory());
  await assert.rejects(
    target.restore("uno", password, bad),
    failure("INVALID"),
  );
  assert.equal(await target.exists("uno"), false);
});

test("comprueba parámetros y contenido de una copia v1 aunque la autenticación sea correcta", async () => {
  const { book, password } = await setup();
  const sample = await book.save("dev", "cuaderno de prueba");
  const data = JSON.parse(await book.backup());
  const bytes = new TextEncoder();
  const material = await crypto.subtle.importKey(
    "raw",
    bytes.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: Buffer.from(data.salt, "base64"),
      iterations: 600000,
      hash: "SHA-256",
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const params = {
    name: "AES-GCM",
    iv: Buffer.from(data.iv, "base64"),
    additionalData: bytes.encode(
      JSON.stringify(["office-book", 1, data.owner, data.salt]),
    ),
  };
  const plain = await crypto.subtle.decrypt(
    params,
    key,
    Buffer.from(data.ciphertext, "base64"),
  );
  const note = { caseId: "dev", ...sample };
  assert.deepEqual(JSON.parse(new TextDecoder().decode(plain)), [note]);
  const fresh = createBrain(memory());
  for (const payload of [
    "{",
    "null",
    JSON.stringify([note, note]),
    JSON.stringify([{ ...note, caseId: "otro" }]),
    JSON.stringify([{ ...note, updatedAt: -1 }]),
    JSON.stringify([{ ...note, text: " " }]),
    JSON.stringify([{ ...note, extra: 1 }]),
  ]) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt(
      { ...params, iv },
      key,
      bytes.encode(payload),
    );
    const invalid = JSON.stringify({
      ...data,
      iv: Buffer.from(iv).toString("base64"),
      ciphertext: Buffer.from(cipher).toString("base64"),
    });
    await assert.rejects(
      fresh.restore("uno", password, invalid),
      failure("INVALID"),
    );
  }
  assert.equal(await fresh.exists("uno"), false);
});
