import { createHash } from "node:crypto";
import { z } from "zod";
import { accessId } from "./access.ts";
import {
  agentLimit,
  agentTeams,
  capacity,
  MAX_AGENT_LIMIT,
} from "./capacity.ts";

const label = z
  .string()
  .trim()
  .min(1)
  .max(28)
  .regex(/^[^\p{Cc}\p{Cf}\p{Cs}\ufffe\uffff]+$/u);
// El editor limita las etiquetas normalizadas por unidades UTF-16.
const fitsLabel = (name: string) => name.length <= 18;

const storedOptions = z.strictObject({
  name: label.optional(),
  agentLimit: agentLimit.optional(),
  agentTeams: agentTeams.refine((teams) => teams.every(fitsLabel)).optional(),
  theme: z.enum(["sea", "sun", "grove", "iris"]).optional(),
  agents: z
    .array(
      z.strictObject({
        desk: z.int().min(1).max(MAX_AGENT_LIMIT),
        name: label.max(18).optional(),
        look: z.int().min(0).max(7).optional(),
        gender: z.enum(["woman", "man", "nonbinary"]).nullish(),
      }),
    )
    .max(MAX_AGENT_LIMIT)
    .refine((rows) => new Set(rows.map((a) => a.desk)).size === rows.length)
    .optional(),
});

export const officeOptions = storedOptions.refine(
  ({ agents }) => !agents?.some(({ name }) => name && !fitsLabel(name)),
);

const titles = {
  director: "Dirección",
  team: "Coordinación",
  studio: "Estudio",
  audit: "Auditoría",
  meet: "Reuniones",
  cafe: "Cafetería",
};
type Room = keyof typeof titles;
const positions = [
  ["director", "ceo", "CEO"],
  ["team", "leader", "Líder UX"],
  ["studio", "specialist", "Diseño"],
  ["studio", "specialist", "QA"],
  ["audit", "auditor", "Auditoría"],
] as const;

type OfficeOptions = z.infer<typeof officeOptions>;

// La primera API admitía 18 puntos de código para los cinco puestos base.
// Abreviar solo la copia de lectura sin partir pares UTF-16. Las ediciones
// parciales conservan el nombre guardado hasta que se modifica ese campo.
export function displayOfficeOptions(current: unknown) {
  const view = storedOptions.parse(current);
  for (const agent of view.agents ?? []) {
    if (
      agent.desk <= positions.length &&
      agent.name &&
      !fitsLabel(agent.name)
    ) {
      agent.name = agent.name.slice(0, 18).replace(/[\ud800-\udbff]$/, "");
    }
  }
  return view;
}

// La comparación con la plantilla vigente se hace antes de fusionar los
// cambios visuales. Restablecer el aspecto no da de baja a ningún agente.
export function mergeOfficeOptions(
  current: unknown,
  change: OfficeOptions | { reset: true },
) {
  const initial = storedOptions.parse(current);
  if ("reset" in change) return capacity(positions.length, initial);
  const staffing = capacity(positions.length, change, initial);
  const agents = new Map(initial.agents?.map((agent) => [agent.desk, agent]));
  for (const patch of change.agents ?? []) {
    agents.set(patch.desk, { ...agents.get(patch.desk), ...patch });
  }
  return { ...initial, ...change, ...staffing, agents: [...agents.values()] };
}

const palettes = {
  sea: ["#136569", "#bde9de", "#f6ba65"],
  sun: ["#963e2b", "#f9d1ad", "#ffbb43"],
  grove: ["#385943", "#d8e6ab", "#ffac72"],
  iris: ["#5a477d", "#dfd3f0", "#ffae75"],
} as const;

// Geometría versionada. Solo cambia si cambia la semilla persistente.
// Repartir habitaciones en dos bandas deja un pasillo continuo y una puerta por sala.
export function createOfficePlan(
  workspaceId: string,
  projectId: string,
  seed: string,
  options: unknown = {},
) {
  const settings = officeOptions.parse(options);
  const staffing = capacity(positions.length, settings);
  const occupied = positions.length + staffing.agentTeams.length;
  if (settings.agents?.some((agent) => agent.desk > occupied))
    throw new RangeError("INVALID_DESK");
  const namespace = JSON.stringify([
    "office-v1",
    accessId.parse(workspaceId),
    accessId.parse(projectId),
    z.uuidv4().parse(seed),
  ]);
  const hash = (key: string) =>
    createHash("sha256").update(namespace).update(key).digest();
  // La secuencia de geometría no depende de la personalización.
  let index = 0;
  const choose = (count: number) =>
    hash("layout-" + index++).readUInt32BE(0) % count;
  const pair = (a: Room, b: Room) => (choose(2) ? [a, b] : [b, a]);
  const width = 32 + choose(6);
  const top = 8 + choose(3),
    bottom = 8 + choose(3);
  const corridor = { y: top, height: 3 };
  const height = top + bottom + corridor.height;
  const entrance = { x: choose(2) ? width : 0, y: top + 1.5 };
  const rows: Room[][] = [
    ["meet", ...pair("director", "audit")],
    ["cafe", ...pair("team", "studio")],
  ];
  if (choose(2)) rows.reverse();
  const rooms = rows.flatMap((row, i) => {
    if (entrance.x) row.reverse();
    const sizes = [9, 9, 9];
    for (let j = 27; j < width; j++) {
      const k = choose(3);
      sizes[k] = sizes[k]! + 1;
    }
    let edge = 0;
    return row.map((id, j) => {
      const x = edge,
        y = i === 0 ? 0 : top + 3;
      const w = sizes[j]!;
      edge += w;
      return {
        id,
        label: titles[id],
        x,
        y,
        width: w,
        height: i === 0 ? top : bottom,
        door: { x: x + w / 2, y: i === 0 ? top : y },
      };
    });
  });
  const names = [
    "Alba",
    "Elisa",
    "Joan",
    "Luna",
    "Mara",
    "Rita",
    "Bruno",
    "Hugo",
    "Clara",
    "Iria",
    "Rui",
    "Ciro",
    "Ana",
    "Dani",
    "Nico",
    "Júlia",
    "Luis",
    "Noa",
    "Iker",
    "Olga",
    "Lara",
    "Marc",
    "Elena",
    "Álex",
  ];
  const looks = [0, 1, 2, 3, 4, 5, 6, 7];
  const custom = new Map(settings.agents?.map((item) => [item.desk, item]));
  function profile(desk: number, fallback: string, defaultLook: number) {
    const item = custom.get(desk);
    return {
      id:
        "agent-" +
        hash("desk-" + desk)
          .toString("hex")
          .slice(0, 24),
      name: item?.name ?? fallback,
      look: item?.look ?? defaultLook,
      ...(item?.gender && { gender: item.gender }),
    };
  }
  const base = positions.map(([roomId, role, title], i) => {
    const desk = i + 1;
    const r = rooms.find((room) => room.id === roomId)!;
    const x = r.door.x + (i === 2 ? -2.2 : i === 3 ? 2.2 : 0);
    const y = r.y + r.height / 2;
    const fallback = names.splice(choose(names.length), 1)[0]!;
    const defaultLook = looks.splice(
      hash("look-" + desk)[0]! % looks.length,
      1,
    )[0]!;
    return {
      desk,
      role,
      title,
      roomId,
      x,
      y,
      ...profile(desk, fallback, defaultLook),
    };
  });
  // Las ampliaciones no consumen la secuencia de la semilla del plano base.
  // Reservar los nombres personalizados de toda la ampliación con la misma
  // comparación que el editor. El sufijo no ocupa el nombre de otro puesto.
  const nameKey = (name: string) =>
    name
      .normalize("NFC")
      .replace(/\s+/gu, " ")
      .trim()
      .normalize("NFKC")
      .toLocaleLowerCase("es");
  const reserved = new Set(base.map((agent) => nameKey(agent.name)));
  for (const { name } of custom.values()) if (name) reserved.add(nameKey(name));

  const seen = new Set<string>();
  const annex = staffing.agentTeams.map((team, i) => {
    const desk = positions.length + 1 + i;
    const leader = !seen.has(team);
    seen.add(team);
    const preferred = "Agente " + desk;
    let fallback = preferred;
    for (let n = 2; reserved.has(nameKey(fallback)); n++) {
      fallback = preferred + " (" + n + ")";
    }
    return {
      desk,
      role: leader ? ("leader" as const) : ("specialist" as const),
      title: (leader ? "Líder · " : "Equipo · ") + team,
      roomId: "annex" as const,
      x: 4 + 8 * (i % 4),
      y: height + 4 + 8 * Math.floor(i / 4),
      ...profile(desk, fallback, hash("look-" + desk)[0]! % 8),
    };
  });
  const theme =
    settings.theme ?? (["sea", "sun", "grove", "iris"] as const)[choose(4)]!;
  return {
    id: "office-" + hash("id").toString("hex").slice(0, 24),
    name: settings.name ?? "Oficina " + projectId,
    theme,
    version: 1,
    width,
    height,
    entrance,
    corridor,
    rooms,
    agents: [...base, ...annex],
    ...staffing,
  };
}

type Plan = ReturnType<typeof createOfficePlan>;
function escapeText(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function avatar(person: Plan["agents"][number], ink: string, accent: string) {
  const hair = ["#302836", "#774831", "#301f22", "#d17d38"][person.look % 4];
  const complexion = [
    "#ffcb9c",
    "#a46344",
    "#efaa79",
    "#c58154",
    "#b56d50",
    "#ffd3ac",
    "#894f39",
    "#e5a078",
  ][person.look];
  const name = escapeText(person.name);
  const title = escapeText(person.title);
  const fitTitle =
    person.title.length > 15
      ? ` textLength="${Math.min(212, person.title.length * 8)}" lengthAdjust="spacingAndGlyphs"`
      : "";
  const fit =
    person.name.length > 7
      ? ` textLength="${Math.min(103, person.name.length * 10)}" lengthAdjust="spacingAndGlyphs"`
      : "";
  return `<g transform="translate(${person.x * 32} ${person.y * 32})">
  <title>${title} · ${name}</title>
  <rect x="-46" y="-25" width="92" height="48" rx="8" fill="#302d2b" opacity=".16"/>
  <rect x="-46" y="-30" width="92" height="48" rx="7" fill="#efb875" stroke="#996234" stroke-width="2"/>
  <path d="M-23 -22h46v16h-46z" fill="#344255"/><path d="M-19 -19h30m-30 6h16" stroke="#bce2cc" stroke-width="2"/>
  <circle cx="34" cy="-14" r="6" fill="white"/><circle cx="34" cy="-14" r="4" fill="#8f4e3a"/>
  <path d="M-35-20h8v13h-8z" fill="white"/>
  <rect x="-26" y="12" width="52" height="33" rx="14" fill="${ink}"/>
  <path d="M-23 27q1-18 23-18t23 18" fill="${accent}"/>
  <circle r="19" fill="${hair}"/><circle cy="3" r="15" fill="${complexion}"/>
  <path d="${person.look < 4 ? "M-16 0q1-24 24-14L17 0Q7 0 2-8Q-4 0-16 0" : "M-16 -1Q-20-19-4-18Q16-22 16 0Q2-9-16-1"}" fill="${hair}"/>
  <path d="M-6 2v2m12-2v2M-4 10q4 3 8 0" fill="none" stroke="#382832" stroke-width="2.5" stroke-linecap="round"/>
  <rect x="-57" y="36" width="114" height="29" rx="14" fill="${ink}"/>
  <text y="56" fill="white" font-size="16" font-weight="700" text-anchor="middle"${fit}>${name}</text>
  <text y="83" font-size="15" text-anchor="middle"${fitTitle}>${title}</text>
 </g>`;
}

function furniture(meeting: boolean, color: string) {
  if (!meeting)
    return `<rect x="-81" y="-28" width="162" height="65" rx="12" fill="${color}" opacity=".24"/>
 <path d="M-69 4v33h138V4" stroke="${color}" stroke-width="22" stroke-linejoin="round" fill="none"/>
 <circle cy="-24" r="32" fill="#ba8353"/><circle cy="-28" r="32" fill="#edb979"/>
 <circle cx="10" cy="-32" r="8" fill="#fff"/><circle cx="10" cy="-32" r="5" fill="#754939"/>
 <path d="M-20 -32h15v18h-15z" fill="#fff"/>`;
  return `<path d="M-45 0v48m45 0V0m45 0v48M-45 0v-48m45 0V0m45 0v-48" stroke="${color}" stroke-width="30" stroke-linecap="round"/>
 <rect x="-86" y="-34" width="172" height="76" rx="33" fill="#b8794e"/>
 <rect x="-86" y="-40" width="172" height="76" rx="33" fill="#f3bf83"/>
 <path d="M-48-18h25v32h-25zm71 2h30v20H23z" fill="#fffcf4"/>
 <path d="M-43-10h16m-16 6h10m54 2h14" stroke="${color}" stroke-width="3"/>`;
}

// SVG autónomo. Los nombres solo se insertan como texto escapado.
export function renderOfficePlan(plan: Plan) {
  const [ink, tint, accent] = palettes[plan.theme];
  const width = plan.width * 32,
    baseHeight = plan.height * 32;
  const additional = plan.agents.length - positions.length;
  const annexHeight = Math.ceil(additional / 4) * 8 * 32;
  const height = baseHeight + annexHeight;
  const entryLeft = plan.entrance.x === 0;
  const plant =
    '<circle r="15" fill="#be7850"/><ellipse rx="23" ry="9" transform="rotate(35)" fill="#508457"/><ellipse rx="9" ry="22" transform="rotate(35)" fill="#75a45b"/><circle r="7" fill="#abd078"/>';
  const rooms = plan.rooms
    .map((r, i) => {
      const w = r.width * 32,
        h = r.height * 32;
      const doorY = r.y === 0 ? h : 0;
      const staff = plan.agents.filter((a) => a.roomId === r.id);
      return `<g transform="translate(${r.x * 32} ${r.y * 32})">
     <rect width="${w}" height="${h}" fill="${i % 2 ? "#fff9e9" : "#f5efdd"}" stroke="#293435" stroke-width="6"/>
     <rect width="${w}" height="${h}" fill="url(#boards)"/>
     <path d="M${w / 2 - 36} ${doorY}h72" stroke="${tint}" stroke-width="8"/>
     <path d="M${w / 2 - 36} ${doorY}v${doorY ? -36 : 36}" stroke="${ink}" stroke-width="5"/>
     <path d="M${w / 2 - 36} ${doorY + (doorY ? -36 : 36)}q36 0 36 ${doorY ? 36 : -36}" stroke="${ink}" stroke-dasharray="3 4" fill="none"/>
     <path d="M${w / 2 - 57} ${doorY ? 0 : h}h114" stroke="#67a6bc" stroke-width="7"/>
     <g transform="translate(0 ${doorY ? 0 : 26})"><circle cx="28" cy="30" r="14" fill="${ink}"/><text x="28" y="35" text-anchor="middle" fill="#fff" font-size="14">${i + 1}</text>
     <text x="50" y="36" font-size="19" font-weight="700">${r.label}</text></g>
     <g transform="translate(${w - 35} 38)">${plant}</g>
     ${!staff.length ? `<g transform="translate(${w / 2} ${h / 2 + 12})">${furniture(r.id === "meet", ink)}</g>` : ""}
    </g>`;
    })
    .join("");
  const annex = additional
    ? `<g transform="translate(0 ${baseHeight})">
      <rect width="${width}" height="${annexHeight}" fill="#f5efdd" stroke="#293435" stroke-width="6"/>
      <rect width="${width}" height="${annexHeight}" fill="url(#boards)"/>
      <text x="26" y="41" font-size="19" font-weight="700" fill="${ink}">Ampliación de equipos</text>
      <path d="M${width / 2 - 36} 0h72" stroke="${tint}" stroke-width="8"/>
      <path d="M${width / 2 - 36} 0v36" stroke="${ink}" stroke-width="5"/>
      <g transform="translate(${width - 35} 38)">${plant}</g>
    </g>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width + 104} ${height + 196}" role="img" aria-labelledby="office summary" preserveAspectRatio="xMidYMin meet" font-family="system-ui,sans-serif" fill="#213334">
   <title id="office">${escapeText(plan.name)}</title>
   <desc id="summary">Entrada a la ${entryLeft ? "izquierda" : "derecha"}. El pasillo une las seis salas. ${plan.agents.map((a) => escapeText(a.name + " · " + a.title)).join(", ")}.</desc>
   <defs>
     <pattern id="boards" width="16" height="16" patternUnits="userSpaceOnUse"><path d="M0 0H16" opacity=".08" stroke="#8a6135" stroke-width="2"/></pattern>
   </defs>
   <rect width="${width + 104}" height="${height + 196}" fill="#f6f3eb"/>
   <text x="52" y="40" font-weight="700" font-size="15" letter-spacing="3" fill="${ink}">THE AI OFFICE</text>
   <text x="50" y="87" font-weight="800" font-size="35" ${plan.name.length > 22 ? 'textLength="710" lengthAdjust="spacingAndGlyphs"' : ""}>${escapeText(plan.name)}</text>
   <text x="${width + 52}" y="82" text-anchor="end" font-size="18" font-weight="600">6 salas · ${plan.agents.length} puestos</text>
   <g transform="translate(52 120)">
    <rect x="4" y="9" width="${width}" height="${height}" fill="#9e998c" opacity=".45"/>
    <rect width="${width}" height="${height}" fill="${tint}" stroke="#293435" stroke-width="7"/>
    ${rooms}${annex}
    <g transform="translate(${plan.entrance.x * 32} ${plan.entrance.y * 32})">
      <path d="M0 -34v68" stroke="${tint}" stroke-width="8"/>
      <path d="M-30 0H22M8-14L23 0 8 14" stroke="${ink}" stroke-width="6" fill="none" transform="scale(${entryLeft ? 1 : -1} 1)"/>
      <text x="${entryLeft ? 42 : -42}" y="6" font-size="17" font-weight="800" text-anchor="${entryLeft ? "start" : "end"}">Entrada</text>
    </g>
    ${plan.agents.map((a) => avatar(a, ink, accent)).join("")}
    <text x="0" y="${height + 51}" font-size="16" letter-spacing="1.6" font-weight="600" fill="${ink}">PLANO DE DISTRIBUCIÓN</text>
   </g>
 </svg>`;
}
