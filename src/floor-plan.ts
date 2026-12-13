import { createHash } from "node:crypto";
import { z } from "zod";
import { accessId } from "./access.ts";
import {
  officeLayout,
  meetingFurniture,
  loungeFurniture,
  roomSummary,
  type Room as SiteRoom,
  type Seat,
  type Site,
} from "./view/site.mjs";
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
  agentTeams: agentTeams.optional(),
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
type PrintablePlan = Omit<Plan, "agentTeams" | "agentLimit"> &
  Partial<Pick<Plan, "agentTeams" | "agentLimit">>;
type Person = Plan["agents"][number];
function escapeText(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

// Misma escala en los dos ejes. Redondear solo al escribir las coordenadas del SVG.
function px(units: number) {
  return Number((units * 64).toFixed(3));
}

function avatar(person: Person, ink: string, accent: string) {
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
  // En una fila hay 2,12 unidades (135,68 px) entre centros de puesto.
  const fitTitle =
    person.title.length > 7
      ? ` textLength="${Math.min(126, person.title.length * 9.5)}" lengthAdjust="spacingAndGlyphs"`
      : "";
  const fit =
    person.name.length > 5
      ? ` textLength="${Math.min(113, person.name.length * 11)}" lengthAdjust="spacingAndGlyphs"`
      : "";
  return `<title>Puesto ${person.desk} · ${title} · ${name}</title>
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
  <rect x="-61" y="15" width="122" height="28" rx="13" fill="${ink}"/>
  <text y="35" fill="white" font-size="18" font-weight="700" text-anchor="middle"${fit}>${name}</text>
  <text y="60" font-size="17" font-weight="600" text-anchor="middle"${fitTitle}>${title}</text>`;
}

function renderSeat(
  site: Site,
  seat: Seat,
  person: Person | undefined,
  ink: string,
  accent: string,
) {
  const x = px(seat.x - site.left),
    y = px(seat.z - site.back);
  const empty = `<title>Puesto ${seat.desk} libre</title>
    <rect x="-46" y="-30" width="92" height="48" rx="7" stroke="${ink}" stroke-width="2.5" stroke-dasharray="6 4" fill="#fffdf5"/>
    <rect x="-18" y="-21" width="36" height="14" rx="3" fill="#dadfd6"/>
    <rect x="-16" y="5" width="32" height="20" rx="8" fill="#fffdf5" stroke="${ink}" stroke-width="2"/>
    <text y="51" font-size="20" font-weight="700" text-anchor="middle" fill="${ink}">Libre</text>`;
  return `<g data-desk="${seat.desk}" transform="translate(${x} ${y})">
    ${person ? avatar(person, ink, accent) : empty}
    <circle cx="-44" cy="-27" r="17" fill="${person ? ink : "#fffdf5"}" stroke="${ink}" stroke-width="2"/>
    <text x="-44" y="-21" text-anchor="middle" fill="${person ? "white" : ink}" font-size="${seat.desk === 100 ? 15 : 18}" font-weight="700">${seat.desk}</text>
  </g>`;
}

function furniture(room: SiteRoom, color: string) {
  if (room.kind === "hr") {
    return `<g><title>Despacho de RRHH · Residente en espera, sin ocupar plaza</title>
      <rect x="-148" y="-98" width="296" height="196" rx="22" fill="#e1d5e8"/>
      <circle cy="-60" r="31" fill="#664482"/>
      <circle cy="-54" r="20" fill="#f3bd8b"/>
      <path d="M-21 -56a21 21 0 0 1 42 0l-19 -9z" fill="#673d38"/>
      <rect x="-118" y="-23" width="236" height="64" rx="9" fill="#c2875b"/>
      <rect x="-118" y="-29" width="236" height="62" rx="9" fill="#f1bf82"/>
      <rect x="-51" y="-16" width="58" height="32" rx="3" fill="#405855"/>
      <path d="M26 -16h25v32H26z" fill="white"/>
      <path d="M30 -8h17m-17 8h13m-13 8h15" stroke="${color}" stroke-width="3"/>
      <rect x="-89" y="46" width="50" height="37" rx="10" fill="${color}"/>
      <rect x="39" y="46" width="50" height="37" rx="10" fill="${color}"/>
    </g>`;
  }
  if (room.kind === "break") {
    const { seats, extra } = loungeFurniture(room);
    const seatsSVG = extra
      .map(
        ({ x, z }) =>
          `<rect x="${px(x) - 32}" y="${px(z) - 32}" width="64" height="64" rx="18" fill="${color}"/>`,
      )
      .join("");
    const sideTables =
      extra.length === 4
        ? extra
            .filter((p) => p.z < 0)
            .map((p) => `<circle cx="${px(p.x)}" r="32" fill="#edb979"/>`)
            .join("")
        : "";
    return `<g data-lounge="${seats}"><title>${seats} asientos de descanso</title>${seatsSVG}${sideTables}
    <g transform="scale(1.45)"><rect x="-81" y="-28" width="162" height="65" rx="12" fill="${color}" opacity=".24"/>
 <path d="M-69 4v33h138V4" stroke="${color}" stroke-width="22" stroke-linejoin="round" fill="none"/>
 <circle cy="-24" r="32" fill="#ba8353"/><circle cy="-28" r="32" fill="#edb979"/>
 <circle cx="10" cy="-32" r="8" fill="#fff"/><circle cx="10" cy="-32" r="5" fill="#754939"/>
 <path d="M-20 -32h15v18h-15z" fill="#fff"/></g></g>`;
  }
  const { length, chairs } = meetingFurniture(room);
  const seats = chairs
    .map(
      (
        { x, z, angle },
        i,
      ) => `<g data-chair="${i + 1}" transform="translate(${px(x)} ${px(z)}) rotate(${Math.round((-angle * 180) / Math.PI)})">
    <rect x="-25" y="-22" width="50" height="44" rx="10" fill="${color}"/>
    <rect x="-25" y="-22" width="50" height="8" rx="4" fill="white" opacity=".38"/></g>`,
    )
    .join("");
  const corner = chairs.length === 3 ? 54 : 14;
  return `<g data-chairs="${chairs.length}"><title>${chairs.length} sillas de reunión</title>${seats}
 <rect x="${-px(length / 2)}" y="-38" width="${px(length)}" height="108" rx="${corner}" fill="#b8794e"/>
 <rect x="${-px(length / 2)}" y="-44" width="${px(length)}" height="108" rx="${corner}" fill="#f3bf83"/>
 <path d="M-48-18h25v32h-25zm71 2h30v20H23z" fill="#fffcf4"/>
 <path d="M-43-10h16m-16 6h10m54 2h14" stroke="${color}" stroke-width="3"/></g>`;
}

const plant =
  '<circle r="15" fill="#be7850"/><ellipse rx="23" ry="9" transform="rotate(35)" fill="#508457"/><ellipse rx="9" ry="22" transform="rotate(35)" fill="#75a45b"/><circle r="7" fill="#abd078"/>';

function renderRoom(
  site: Site,
  r: SiteRoom,
  i: number,
  ink: string,
  tint: string,
) {
  const x = px(r.x - r.w / 2 - site.left),
    y = px(r.z - r.d / 2 - site.back);
  const w = px(r.w),
    h = px(r.d);
  const doorY = px(r.door - r.z + r.d / 2);
  const desks = r.kind === "desks";
  const furnished =
    r.kind === "meeting" || r.kind === "break" || r.kind === "hr";
  // El espacio central entre ambas filas de puestos queda libre para el rótulo.
  const labelX = desks ? w / 2 - 100 : 22,
    labelY = desks ? h / 2 : 37;
  return `<g data-room="${r.id}" transform="translate(${x} ${y})">
    <rect width="${w}" height="${h}" fill="${i % 2 ? "#fff9e9" : "#f5efdd"}" stroke="#293435" stroke-width="6"/>
    <rect width="${w}" height="${h}" fill="url(#boards)"/>
    <g transform="translate(${w / 2} ${doorY})">
      <path d="M-39 0h78" stroke="${tint}" stroke-width="8"/>
      <path d="M-39 0v-32" stroke="${ink}" stroke-width="5"/>
      <path d="M-39 -32q39 0 39 32" stroke="${ink}" stroke-dasharray="4 4" stroke-width="2" fill="none"/>
    </g>
    <path d="M${w / 2 - 64} ${doorY ? 0 : h}h128" stroke="#67a6bc" stroke-width="7"/>
    <g transform="translate(${labelX} ${labelY})">
      <circle cx="18" r="18" fill="${ink}"/>
      <text x="18" y="6" text-anchor="middle" fill="white" font-size="18" font-weight="700">${i + 1}</text>
      <text x="48" y="9" font-size="27" font-weight="700">${r.label}</text>
    </g>
    ${desks ? "" : `<g transform="translate(${w - 40} 40)">${plant}</g>`}
    ${furnished ? `<g transform="translate(${w / 2} ${h / 2 + 6})">${furniture(r, ink)}</g>` : ""}
  </g>`;
}

function renderAisles(site: Site, ink: string, tint: string) {
  const lane = px(site.lane - site.left);
  const start = px(site.aisles[0]! - site.back),
    end = px(site.aisles.at(-1)! - site.back);
  return `<path d="M${lane} ${start}V${end}" stroke="${ink}" stroke-width="3" stroke-dasharray="8 10" opacity=".42"/>
    ${site.aisles
      .map(
        (
          z,
          i,
        ) => `<g data-aisle="${i + 1}" transform="translate(0 ${px(z - site.back)})">
      <path d="M175 0H${lane}" stroke="${ink}" stroke-width="3" stroke-dasharray="8 10" opacity=".42"/>
      <circle cx="${lane}" r="7" fill="${ink}"/>
      ${
        i === 0
          ? `<path d="M0 -34v68" stroke="${tint}" stroke-width="8"/>
      <path d="M-28 0H22M8-14L23 0 8 14" stroke="${ink}" stroke-width="6" fill="none"/>`
          : ""
      }
      <text x="42" y="7" font-size="22" font-weight="700" fill="${ink}">${i === 0 ? "Entrada" : "Pasillo " + (i + 1)}</text>
    </g>`,
      )
      .join("")}`;
}

// Los datos históricos del plano v1 se conservan en la API. Para dibujar,
// tanto la planta como los puestos proceden de la misma geometría que en 3D.
export function renderOfficePlan(plan: PrintablePlan) {
  const site = officeLayout(plan.id, plan.agentLimit);
  const staff = new Map(plan.agents.map((person) => [person.desk, person]));
  if (
    staff.size !== plan.agents.length ||
    plan.agents.some(
      (a) => !Number.isInteger(a.desk) || !site.seats[a.desk - 1],
    )
  )
    throw new RangeError("INVALID_DESK");
  const [ink, tint, accent] = palettes[plan.theme];
  const width = px(site.width),
    height = px(site.depth);
  const scale = width / 1152;
  const outerWidth = width + 88 * scale,
    outerHeight = height + 180 * scale;
  const free = site.limit - staff.size;
  const available = free === 1 ? "1 libre" : free + " libres";
  const rooms = new Map(site.rooms.map((r) => [r.id, r.label]));
  const summary = site.seats
    .map(({ desk, roomId }) => {
      const person = staff.get(desk);
      const occupant = person
        ? escapeText(person.name + " · " + person.title)
        : "libre";
      return desk + " · " + rooms.get(roomId) + " · " + occupant;
    })
    .join(", ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${outerWidth} ${outerHeight}" role="img" aria-labelledby="office" aria-describedby="summary" preserveAspectRatio="xMidYMin meet" font-family="system-ui,sans-serif" fill="#213334">
   <title id="office">${escapeText(plan.name)}</title>
   <desc id="summary">Aforo de ${site.limit} puestos. ${staff.size} ocupados y ${available}. ${roomSummary(site, ". ")}. Entrada a la izquierda. Puestos del plano por número. ${summary}.</desc>
   <defs>
     <pattern id="boards" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M0 0H20" opacity=".08" stroke="#8a6135" stroke-width="2"/></pattern>
   </defs>
   <rect width="${outerWidth}" height="${outerHeight}" fill="#f6f3eb"/>
   <g transform="scale(${scale})">
     <text x="44" y="39" font-weight="700" font-size="15" letter-spacing="3" fill="${ink}">THE AI OFFICE</text>
     <text x="42" y="84" font-weight="800" font-size="35" ${plan.name.length > 20 ? 'textLength="745" lengthAdjust="spacingAndGlyphs"' : ""}>${escapeText(plan.name)}</text>
     <text x="1196" y="39" text-anchor="end" font-size="18" font-weight="600">${site.rooms.length} estancias · ${site.limit} puestos</text>
     <text x="1196" y="83" text-anchor="end" font-size="24" font-weight="700" fill="${ink}">${staff.size} ocupados · ${available}</text>
   </g>
   <g transform="translate(${44 * scale} ${114 * scale})">
    <rect x="4" y="9" width="${width}" height="${height}" fill="#9e998c" opacity=".45"/>
    <rect width="${width}" height="${height}" fill="${tint}" stroke="#293435" stroke-width="7"/>
    ${renderAisles(site, ink, tint)}
    ${site.rooms.map((r, i) => renderRoom(site, r, i, ink, tint)).join("")}
    ${site.seats.map((seat) => renderSeat(site, seat, staff.get(seat.desk), ink, accent)).join("")}
    <g transform="translate(0 ${height}) scale(${scale})">
      <text y="45" font-size="16" letter-spacing="1.6" font-weight="600" fill="${ink}">PLANO DE DISTRIBUCIÓN</text>
      <text x="1152" y="45" font-size="17" font-weight="600" text-anchor="end">${roomSummary(site)}</text>
    </g>
   </g>
 </svg>`;
}
