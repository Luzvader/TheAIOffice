// Validación local para la vista sin conexión. El servidor aplica su propia
// validación y la prueba de paridad compara ambas con los mismos datos.
export const DEFAULT_AGENT_LIMIT = 12;
export const MAX_AGENT_LIMIT = 100;
const valid = (n) => Number.isInteger(n) && n >= 1 && n <= MAX_AGENT_LIMIT;
const keyOf = (name) => name.toLocaleLowerCase("es");
function invalid() {
  throw new RangeError("INVALID_STAFFING");
}

export function capacity(base, settings = {}, previous) {
  const prior = previous === undefined ? undefined : capacity(base, previous);
  if (
    !valid(base) ||
    !settings ||
    typeof settings !== "object" ||
    Array.isArray(settings)
  )
    invalid();
  const limit =
    settings.agentLimit === undefined
      ? (prior?.agentLimit ?? DEFAULT_AGENT_LIMIT)
      : settings.agentLimit;
  const teams =
    settings.agentTeams === undefined
      ? (prior?.agentTeams ?? [])
      : settings.agentTeams;
  if (!valid(limit) || !Array.isArray(teams) || teams.length > MAX_AGENT_LIMIT)
    invalid();
  const names = new Map(prior?.agentTeams.map((name) => [keyOf(name), name]));
  const normalized = Array.from(teams, (raw) => {
    if (
      typeof raw !== "string" ||
      /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\ufffe\uffff]/u.test(raw)
    )
      invalid();
    const name = raw.normalize("NFKC").trim();
    if (!name || name.length > 18) invalid();
    const key = keyOf(name);
    if (!names.has(key)) names.set(key, name);
    return names.get(key);
  });
  if (base + teams.length > limit) throw new RangeError("AGENT_LIMIT");
  if (prior?.agentTeams.some((name, i) => name !== normalized[i])) invalid();
  return { agentLimit: limit, agentTeams: normalized };
}

// El personaje 9 identifica al visitante, también cuando el escritorio 9
// está ocupado en la planta. Las incorporaciones nunca cambian de identidad.
const colors = [
  0x287f78, 0xad5a3f, 0x6763ad, 0x2373a6, 0xc17e16, 0x9b4978, 0x407143,
  0x417588,
];
export function extraStaff(base, settings) {
  const { agentTeams } = capacity(base, settings);
  const groups = new Map();
  return agentTeams.map((team, i) => {
    const desk = base + i + 1;
    const leader = !groups.has(team);
    if (leader)
      groups.set(team, {
        group: i,
        color: colors[groups.size % colors.length],
      });
    return {
      ...groups.get(team),
      team,
      id: 10 + i,
      desk,
      role: leader ? "leader" : "specialist",
      title: (leader ? "Líder · " : "Equipo · ") + team,
      name: "Agente " + desk,
      look: 1 + ((desk - 1) % 8),
      state: "draft",
      version: 1,
    };
  });
}
