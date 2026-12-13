import { staff } from "./day.mjs";

const key = (name) => name.normalize("NFKC").toLocaleLowerCase("es");
function label(value, limit) {
  const clean = value.normalize("NFC").replace(/\s+/gu, " ").trim();
  if (
    !clean ||
    clean.length > limit ||
    /[\p{Cc}\p{Cf}\p{Cs}\ufffe\uffff]/u.test(clean)
  )
    throw new Error("Usa entre 1 y " + limit + " caracteres visibles.");
  return clean;
}

export async function readNames(file) {
  if (!/\.txt$/i.test(file.name) || file.size > 65536)
    throw new Error("Elige un archivo TXT de hasta 64 KiB.");
  const data = await file.arrayBuffer();
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new Error("Guarda el TXT en UTF-8 y vuelve a elegirlo.");
  }
  const names = new Map();
  for (const raw of text.split(/[\r\n\u2028\u2029]/u)) {
    const line = raw
      .replace(/\t/g, " ")
      .replace(/[\p{Cc}\p{Cf}]/gu, "")
      .trim();
    if (!line) continue;
    const name = label(line, 18);
    if (!names.has(key(name))) names.set(key(name), name);
    if (names.size > 500)
      throw new Error("Usa como máximo 500 nombres distintos.");
  }
  if (!names.size) throw new Error("Añade al menos un nombre al TXT.");
  return [...names.values()];
}

// El sorteo se completa en memoria antes de modificar ningún puesto.
export function drawNames(
  names,
  taken,
  count,
  exclusive,
  random = Math.random,
) {
  const seen = new Set(taken.map(key));
  const available = [];
  for (const name of exclusive
    ? names
    : [...names, ...staff.map((p) => p.name)]) {
    if (!seen.has(key(name))) available.push(name);
    seen.add(key(name));
  }
  if (available.length < count)
    throw new Error("Amplía la lista de nombres antes de continuar.");
  return Array.from(
    { length: count },
    () => available.splice(Math.floor(random() * available.length), 1)[0],
  );
}

// Solo se envían las preferencias modificadas. El TXT nunca forma parte del plano.
export function changeSet(base, draft) {
  const patch = {};
  if (draft.name !== base.name) patch.name = label(draft.name, 28);
  if (draft.theme !== base.theme) patch.theme = draft.theme;
  const seen = new Map();
  for (const before of base.agents) {
    const row = draft.agents.find((a) => a.desk === before.desk);
    const name = label(row.name, 18);
    // Un alta puede traer un nombre automático que ya tenía otro puesto.
    // Permitir conservarlo, pero nunca crear coincidencias al renombrar.
    const normalized = key(name);
    const unchanged = key(before.name) === normalized;
    if (seen.has(normalized) && (!unchanged || !seen.get(normalized)))
      throw new Error("Elige un nombre distinto para cada puesto.");
    seen.set(normalized, unchanged);
    const change = { desk: before.desk };
    if (before.name !== name) change.name = name;
    if (before.look !== row.look) change.look = row.look;
    if ((before.gender ?? null) !== (row.gender ?? null))
      change.gender = row.gender ?? null;
    if (Object.keys(change).length > 1) (patch.agents ??= []).push(change);
  }
  return patch;
}
