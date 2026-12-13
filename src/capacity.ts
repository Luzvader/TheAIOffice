import { z } from "zod";

export const DEFAULT_AGENT_LIMIT = 12;
// El motor de planificación admite hasta cien puestos por oficina.
export const MAX_AGENT_LIMIT = 100;
export const agentLimit = z.int().min(1).max(MAX_AGENT_LIMIT);
const teamName = z
  .string()
  .regex(/^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\ufffe\uffff]+$/u)
  .normalize("NFKC")
  .trim()
  .min(1)
  // Contar unidades UTF-16 como el campo del editor y la vista de plantas.
  .refine((name) => name.length <= 18);
export const agentTeams = z.array(teamName).max(MAX_AGENT_LIMIT);
const options = z.object({
  agentLimit: agentLimit.optional(),
  agentTeams: agentTeams.optional(),
});
type Staffing = {
  agentLimit: number;
  agentTeams: string[];
};

// Las plazas adicionales mantienen su orden e identidad entre dos ediciones.
// Se conserva la primera grafía del nombre al añadir personas al mismo equipo.
export function capacity(
  base: number,
  settings: unknown = {},
  previous?: unknown,
): Staffing {
  const prior = previous === undefined ? undefined : capacity(base, previous);
  const parsed = options.safeParse(settings);
  if (!agentLimit.safeParse(base).success || !parsed.success)
    throw new RangeError("INVALID_STAFFING");
  const limit =
    parsed.data.agentLimit ?? prior?.agentLimit ?? DEFAULT_AGENT_LIMIT;
  const teams = parsed.data.agentTeams ?? prior?.agentTeams ?? [];
  if (base + teams.length > limit) throw new RangeError("AGENT_LIMIT");
  const names = new Map(
    prior?.agentTeams.map((name) => [name.toLocaleLowerCase("es"), name]),
  );
  const normalized = teams.map((name) => {
    const key = name.toLocaleLowerCase("es");
    if (!names.has(key)) names.set(key, name);
    return names.get(key)!;
  });
  if (prior?.agentTeams.some((name, i) => name !== normalized[i]))
    throw new RangeError("INVALID_STAFFING");
  return { agentLimit: limit, agentTeams: normalized };
}
