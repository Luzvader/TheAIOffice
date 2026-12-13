// Un único registro por cuaderno. La comparación y el reemplazo ocurren
// en la misma transacción, sin esperar a Web Crypto dentro de IndexedDB.
function transact(id, signal, change) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("the-ai-office.brain", 1);
    let blocked = false;
    opening.onupgradeneeded = () => opening.result.createObjectStore("books");
    opening.onerror = () => reject();
    opening.onblocked = () => {
      blocked = true;
      reject();
    };
    opening.onsuccess = () => {
      const db = opening.result;
      try {
        if (blocked || signal?.aborted) return reject();
        const tx = db.transaction("books", change ? "readwrite" : "readonly");
        const cancel = () => {
          // Un commit ya confirmado no se puede deshacer al bloquear.
          try {
            tx.abort();
          } catch {}
        };
        const finish = () => signal?.removeEventListener("abort", cancel);
        let result;
        tx.oncomplete = () => {
          finish();
          resolve(result);
        };
        tx.onabort = () => {
          finish();
          reject();
        };
        signal?.addEventListener("abort", cancel, { once: true });
        const books = tx.objectStore("books");
        const current = books.get(id);
        current.onsuccess = () => {
          if (!change) result = current.result;
          else {
            result = change.expected === current.result;
            if (result) books.put(change.next, id);
          }
        };
      } catch {
        reject();
      } finally {
        db.close();
      }
    };
  });
}

const indexedBooks = {
  read: (id, signal) => transact(id, signal),
  write: (id, expected, next, signal) =>
    transact(id, signal, { expected, next }),
};

const maxCopy = 4 * 1024 * 1024;
const maxNotes = 256;
const cases = new Set([
  "dev",
  "sysadmin",
  "soc",
  "finance",
  "personal",
  "web",
  "consulting",
]);
const encoder = new TextEncoder();
const encode = (value) => encoder.encode(value);

class BrainError extends Error {}
function check(condition, code = "INVALID") {
  if (!condition) throw new BrainError(code);
}

// La API nunca reenvía mensajes del navegador, del adaptador ni de datos externos.
function run(action, signal) {
  return new Promise((resolve, reject) => {
    const locked = () => reject(new BrainError("LOCKED"));
    if (signal?.aborted) return locked();
    signal?.addEventListener("abort", locked, { once: true });
    action()
      .then(resolve, (error) =>
        reject(error instanceof BrainError ? error : new BrainError("STORAGE")),
      )
      .finally(() => signal?.removeEventListener("abort", locked));
  });
}

function base64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}

function decode(value, size) {
  check(
    typeof value === "string" &&
      (!size || value.length === 4 * Math.ceil(size / 3)),
  );
  let binary;
  try {
    binary = atob(value);
  } catch {
    throw new BrainError("INVALID");
  }
  check(
    btoa(binary) === value &&
      (size ? binary.length === size : binary.length >= 16),
  );
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function parse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    throw new BrainError("INVALID");
  }
}

async function identity(name) {
  check(typeof name === "string" && /^[a-z][a-z0-9-]{0,47}$/.test(name));
  return base64(
    new Uint8Array(await crypto.subtle.digest("SHA-256", encode(name))),
  );
}

function validateLength(value, min, max) {
  check(
    typeof value === "string" &&
      value.length <= max * 2 &&
      value.isWellFormed(),
  );
  const length = [...value].length;
  check(length >= min && length <= max);
}

async function derive(password, salt) {
  const bytes = encode(password);
  try {
    const material = await crypto.subtle.importKey(
      "raw",
      bytes,
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    bytes.fill(0);
  }
}

function algorithm(owner, salt, iv) {
  return {
    name: "AES-GCM",
    iv,
    additionalData: encode(JSON.stringify(["office-book", 1, owner, salt])),
    tagLength: 128,
  };
}

async function encrypt(owner, salt, key, notes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = encode(JSON.stringify(notes));
  check(bytes.length < (maxCopy * 3) / 4, "LIMIT");
  const encrypted = await crypto.subtle.encrypt(
    algorithm(owner, salt, iv),
    key,
    bytes,
  );
  const raw = JSON.stringify({
    version: 1,
    owner,
    salt,
    iv: base64(iv),
    ciphertext: base64(new Uint8Array(encrypted)),
  });
  check(raw.length <= maxCopy, "LIMIT");
  return raw;
}

function validId(id) {
  return (
    typeof id === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
      id,
    )
  );
}

function validateText(text) {
  validateLength(text, 1, 6000);
  check(text === text.trim());
}

function readNotes(bytes) {
  let notes;
  try {
    notes = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new BrainError("INVALID");
  }
  check(Array.isArray(notes));
  check(notes.length <= maxNotes, "LIMIT");
  const ids = new Set();
  for (const note of notes) {
    check(note && Object.keys(note).length === 4);
    check(cases.has(note.caseId) && validId(note.id) && !ids.has(note.id));
    validateText(note.text);
    check(Number.isSafeInteger(note.updatedAt) && note.updatedAt >= 0);
    ids.add(note.id);
  }
  return notes;
}

async function decrypt(owner, password, raw) {
  check(typeof raw === "string");
  check(raw.length <= maxCopy, "LIMIT");
  const data = parse(raw);
  check(data?.version === 1 && data.owner === owner);
  const { salt, iv, ciphertext } = data;
  const saltBytes = decode(salt, 16);
  const params = algorithm(owner, salt, decode(iv, 12));
  const encrypted = decode(ciphertext);
  check(raw === JSON.stringify({ version: 1, owner, salt, iv, ciphertext }));
  const key = await derive(password, saltBytes);
  let plain;
  try {
    plain = await crypto.subtle.decrypt(params, key, encrypted);
  } catch {
    throw new BrainError("BAD_PASSWORD");
  }
  return { key, salt, notes: readNotes(plain) };
}

function normalize(text) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();
}

function publicNote({ id, text, updatedAt }) {
  return { id, text, updatedAt };
}

function search(notes, caseId, query) {
  const full = normalize(query);
  const terms = [...new Set(full.split(/\s+/))];
  const matches = [];
  for (const note of notes) {
    if (note.caseId !== caseId) continue;
    const text = normalize(note.text);
    const score = text.includes(full)
      ? terms.length + 1
      : terms.filter((term) => text.includes(term)).length;
    if (score) matches.push({ note, score });
  }
  return matches
    .sort((a, b) => b.score - a.score || b.note.updatedAt - a.note.updatedAt)
    .map(({ note }) => publicNote(note));
}

function openBook(store, owner, raw, { key, salt, notes }) {
  const controller = new AbortController();
  const { signal } = controller;
  const active = () => check(!signal.aborted, "LOCKED");

  function read(select) {
    return run(async () => {
      const expected = raw;
      const current = await store.read(owner, signal);
      active();
      check(expected === current && expected === raw, "CONFLICT");
      return select();
    }, signal);
  }

  function edit(caseId, apply) {
    return run(async () => {
      check(cases.has(caseId));
      const expected = raw;
      const { next, result } = apply();
      const sealed = await encrypt(owner, salt, key, next);
      active();
      const written = await store.write(owner, expected, sealed, signal);
      active();
      check(written, "CONFLICT");
      raw = sealed;
      notes = next;
      return result;
    }, signal);
  }

  function requireNote(caseId, id) {
    check(validId(id));
    check(
      notes.some((note) => note.id === id && note.caseId === caseId),
      "NOT_FOUND",
    );
  }

  return {
    list(caseId, query = "") {
      return read(() => {
        check(cases.has(caseId));
        validateLength(query, 0, 6000);
        return search(notes, caseId, query);
      });
    },
    save(caseId, text, id) {
      return edit(caseId, () => {
        check(typeof text === "string");
        text = text.trim();
        validateText(text);
        if (id === undefined) check(notes.length < maxNotes, "LIMIT");
        else requireNote(caseId, id);
        const note = {
          caseId,
          id: id ?? crypto.randomUUID(),
          text,
          updatedAt: Date.now(),
        };
        return {
          next: [note, ...notes.filter((item) => item.id !== id)],
          result: publicNote(note),
        };
      });
    },
    remove(caseId, id) {
      return edit(caseId, () => {
        requireNote(caseId, id);
        return { next: notes.filter((note) => note.id !== id) };
      });
    },
    clear(caseId) {
      return edit(caseId, () => ({
        next: notes.filter((note) => note.caseId !== caseId),
      }));
    },
    backup: () => read(() => raw),
    lock() {
      controller.abort();
      key = null;
      notes = [];
      raw = null;
    },
  };
}

// El adaptador solo recibe un identificador derivado y registros cifrados.
// write compara con el valor anterior (undefined al crear) y confirma de forma atómica.
export function createBrain(store = indexedBooks) {
  function create(name, password, restore, copy) {
    return run(async () => {
      validateLength(password, 12, 256);
      const owner = await identity(name);
      check((await store.read(owner)) === undefined, "EXISTS");
      const notes = restore ? (await decrypt(owner, password, copy)).notes : [];
      // Una restauración inicia una serie nueva, incluso con la misma frase.
      const random = crypto.getRandomValues(new Uint8Array(16));
      const salt = base64(random);
      const key = await derive(password, random);
      const raw = await encrypt(owner, salt, key, notes);
      check(await store.write(owner, undefined, raw), "EXISTS");
      return openBook(store, owner, raw, { key, salt, notes });
    });
  }
  return {
    exists: (name) =>
      run(async () => (await store.read(await identity(name))) !== undefined),
    create: (name, password) => create(name, password, false),
    restore: (name, password, copy) => create(name, password, true, copy),
    unlock(name, password) {
      return run(async () => {
        validateLength(password, 12, 256);
        const owner = await identity(name);
        const raw = await store.read(owner);
        check(raw !== undefined, "NOT_FOUND");
        const state = await decrypt(owner, password, raw);
        return openBook(store, owner, raw, state);
      });
    },
  };
}
