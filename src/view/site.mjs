// Un único plano en coordenadas del mundo. Solo dependen del edificio,
// su planta y su capacidad. Las altas no consumen números aleatorios.
function mix(seed) {
  let n = 2166136261;
  for (let i = 0; i < seed.length; i++)
    n = Math.imul(n ^ seed.charCodeAt(i), 16777619);
  return n >>> 0;
}
function sequence(seed) {
  let state = mix(seed);
  return () => {
    state = (state + 0x9e3779b9) >>> 0;
    let x = Math.imul(state ^ (state >>> 16), 0x21f0aaad);
    x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
    return ((x ^ (x >>> 15)) >>> 0) / 4294967296;
  };
}
function identity(kind, n) {
  if (kind === "ceo") return { id: "ceo", label: "Dirección", icon: "ceo" };
  if (kind === "hr") return { id: "hr", label: "RRHH", icon: "team" };
  if (kind === "break")
    return {
      id: n === 1 ? "break" : "break-" + n,
      label: n === 1 ? "Descanso" : "Descanso " + n,
      icon: "break",
    };
  if (kind === "desks")
    return {
      id: n === 1 ? "desks" : "desks-" + n,
      label: n === 1 ? "Puestos" : "Puestos " + n,
      icon: "desks",
    };
  if (n === 1) return { id: "sun", label: "Sala Sol", icon: "sun" };
  if (n === 2) return { id: "moon", label: "Sala Luna", icon: "moon" };
  return {
    id: "meeting-" + n,
    label: "Sala " + n,
    icon: n % 2 ? "sun" : "moon",
  };
}
function workplace(rooms, limit) {
  const boss = rooms.find((r) => r.kind === "ceo");
  const seats = [{ desk: 1, roomId: boss.id, x: boss.x, z: -4.95, angle: 0 }];
  const areas = rooms
    .filter((r) => r.kind === "desks")
    .sort((a, b) => a.number - b.number);
  const groups = areas.map(() => []);
  // Los dos equipos del recorrido diario necesitan acceso al primer pasillo.
  for (let desk = 2; desk <= Math.min(8, limit); desk++) {
    groups[desk <= 5 || areas.length === 1 ? 0 : 1].push(desk);
  }
  for (let desk = 9; desk <= limit; desk++) {
    const shortest = groups.reduce((a, b) => (a.length <= b.length ? a : b));
    shortest.push(desk);
  }
  for (const [i, r] of areas.entries()) {
    const desks = groups[i];
    const half = Math.ceil(desks.length / 2);
    for (const [side, row] of [
      desks.slice(0, half),
      desks.slice(half),
    ].entries()) {
      row.forEach((desk, j) => {
        seats.push({
          desk,
          roomId: r.id,
          x: r.x + 2.12 * (j - (row.length - 1) / 2),
          z: r.z + (side ? 1.69 : -1.69),
          angle: side ? Math.PI : 0,
        });
      });
    }
  }
  return seats.sort((a, b) => a.desk - b.desk);
}
export function meetingCount(limit) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new RangeError("INVALID_LAYOUT");
  return Math.ceil(limit / 6);
}
export function roomCounts(limit) {
  return { meetings: meetingCount(limit), breaks: Math.ceil(limit / 12) };
}
export function roomSummary({ meetings, breaks }, separator = " · ") {
  const count = (n) => n + (n === 1 ? " sala" : " salas");
  return (
    count(meetings) +
    " de reuniones" +
    separator +
    count(breaks) +
    " de descanso"
  );
}

// Coordenadas locales con respecto al centro de la sala. El mobiliario
// compartido no reserva puestos ni altera la numeración de la plantilla.
export function meetingFurniture({ w }) {
  const chair = (x, z, angle) => ({ x, z, angle });
  if (w < 9.2)
    return {
      length: 3.414,
      chairs: [
        chair(0, -1.1, 0),
        chair(-2.03, 0.15, 1.32),
        chair(2.03, 0.15, -1.32),
      ],
    };
  const length = w - 4.4;
  const front = w >= 12.9 ? 5 : 3,
    rear = w >= 11 ? 5 : 3;
  const spacing = (count) => Math.min(1.95, (length - 1.2) / (count - 1));
  const chairs = [chair(0, -1.1, 0)];
  // Mantener a los tres participantes de la guía frente a frente.
  for (const sign of [-1, 1])
    chairs.push(chair(sign * spacing(front), 1.42, Math.PI));
  chairs.push(chair(0, 1.42, Math.PI));
  for (const sign of [-1, 1]) {
    for (let i = 1; i <= Math.floor(rear / 2); i++)
      chairs.push(chair(sign * i * spacing(rear), -1.1, 0));
    if (front === 5)
      chairs.push(chair(sign * 2 * spacing(front), 1.42, Math.PI));
  }
  return { length, chairs };
}

export function loungeFurniture({ w }) {
  const extra = [];
  if (w >= 9.5)
    for (const side of [-1, 1]) {
      if (w < 12.5)
        extra.push({
          x: side * (w / 2 - 0.9),
          z: -side * 0.43,
          angle: -side * 1.35,
        });
      else
        for (const end of [-1, 1])
          extra.push({
            x: side * (w / 2 - 1.48),
            z: end * 1.38,
            angle: -side * (end < 0 ? 0.31 : Math.PI - 0.31),
          });
    }
  return { extra, seats: 5 + extra.length };
}

// Una planta puede completar solo el lado abierto del último pasillo.
// Así el siguiente grupo de mesas no obliga a estirar dos despachos.
function floorSize(meetings, breaks, limit) {
  const rows = meetings <= 3 ? 2 : meetings <= 9 ? 4 : meetings <= 11 ? 5 : 6;
  const closed = Math.floor(rows / 2);
  const open = rows - closed;
  const columns = Math.max(
    Math.ceil((meetings + 2) / closed),
    Math.ceil((meetings + breaks) / open),
    // Conservar el ancho ya ganado cuando se abre un pasillo.
    open === 1 ? 2 : open === 2 ? 5 : 7,
  );
  const span =
    7.9 * columns +
    Math.min(limit, 18) * 0.08 +
    Math.max(0, limit - 18) * 0.028;
  const aisles = Array.from(
    { length: open },
    (_, i) => i * (14.2 + limit * 0.008) - (i >= closed ? 6.35 : 0),
  );
  return { span, aisles, closed };
}

function rowWidths(indexes, span, upper, random) {
  // Reservar el espacio sobrante para una sala útil en filas muy llenas.
  const n = indexes.length;
  const compact = 7.61;
  const feature = upper ? Math.max(...indexes) : 0;
  const bonus =
    n >= 4 && span / n < 9.3 ? Math.min(2.45, span - compact * n) : 0;
  const typical = (span - bonus) / n;
  // Solo varían las medianeras, acotadas por las dos salas contiguas.
  const margin = 0.48 * Math.min(1.7, typical - compact, 14.95 - typical);
  let start = 0;
  const target = indexes.indexOf(feature);
  return indexes.map((_, i) => {
    const end =
      i === n - 1
        ? span
        : (i + 1) * typical +
          (i >= target ? bonus : 0) +
          (2 * random() - 1) * margin;
    const width = end - start;
    start = end;
    return width;
  });
}
export function officeLayout(seed, limit = 12, floor = 0) {
  if (
    typeof seed !== "string" ||
    !seed ||
    !Number.isSafeInteger(floor) ||
    floor < 0
  )
    throw new RangeError("INVALID_LAYOUT");
  const { meetings, breaks } = roomCounts(limit);
  const { span, aisles, closed } = floorSize(meetings, breaks, limit);
  const width = span + 1.76;
  const left = -width / 2,
    right = width / 2,
    lane = right - 0.88;
  const back = -6.88;
  const front = aisles.at(-1) + 6.85 + limit * 0.008;
  const rooms = [];
  const random = sequence(JSON.stringify([seed, floor]));
  const orientation = mix(seed);
  // Los dos equipos de la jornada se reúnen junto a Dirección en el primer
  // pasillo. El despacho de RRHH tiene entrada propia y no resta una sala.
  const offices = Array.from({ length: meetings + 1 }, (_, i) => i);
  // Mantener ambos despachos juntos si caben junto a Sol y Luna.
  const firstRow = Math.ceil((meetings + 2) / closed);
  offices.splice(firstRow >= 2 + Math.min(2, meetings) ? 0 : 3, 0, -1);
  let desk = 1,
    lounge = 0;
  for (const [band, aisle] of aisles.entries()) {
    const share = (total, rows = aisles.length) =>
      Math.ceil((total - band) / rows);
    // El cero representa Dirección arriba y un descanso abajo. Alternar
    // descansos y mesas deja al menos un café accesible en cada pasillo.
    const top =
      band < closed ? offices.splice(0, share(meetings + 2, closed)) : [];
    const cafes = share(breaks);
    const slots = share(meetings + breaks);
    const bottom = Array.from({ length: slots - cafes }, () => desk++);
    for (let i = 0; i < cafes; i++)
      bottom.splice(Math.floor((i * slots) / cafes), 0, 0);
    for (const upper of [true, false]) {
      const special = upper ? "ceo" : "break";
      const ordinary = upper ? "meeting" : "desks";
      const indexes = upper ? top : bottom;
      const count = indexes.length;
      if (!count) continue;
      // Variar la puerta de dirección y el café aun con aforos idénticos.
      const offset = upper
        ? (orientation + (floor % count)) % count
        : ((orientation >>> 12) + band + (Math.floor(floor / count) % count)) %
          count;
      if ((orientation >>> (upper ? 6 : 18)) & 1) indexes.reverse();
      indexes.push(...indexes.splice(0, offset));
      const widths = rowWidths(indexes, span, upper, random);
      let edge = left;
      for (const [j, n] of indexes.entries()) {
        const w = widths[j];
        const kind = n === -1 ? "hr" : n === 0 ? special : ordinary;
        // Numerar después de distribuir conserva el café de la jornada en el primer pasillo.
        const number = kind === "break" ? ++lounge : Math.abs(n);
        const z = aisle + (upper ? -4 : 3.65);
        const d = upper ? 5.36 : 5.6;
        rooms.push({
          ...identity(kind, number),
          kind,
          number,
          x: edge + w / 2,
          z,
          w,
          d,
          width: w + 1.35,
          aisle,
          door: z + ((upper ? 1 : -1) * d) / 2,
        });
        edge += w;
      }
    }
  }
  const hr = rooms.find((r) => r.kind === "hr");
  return {
    limit,
    hrSeat: { desk: 0, roomId: hr.id, x: hr.x, z: hr.z - 0.95, angle: 0 },
    meetings,
    breaks,
    width,
    depth: front - back,
    left,
    right,
    back,
    front,
    lane,
    aisles,
    rooms,
    seats: workplace(rooms, limit),
  };
}
export function roomViews(site) {
  return [
    {
      id: "all",
      icon: "all",
      label: "General",
      x: 0,
      z: (site.front + site.back) / 2,
      width: site.width,
    },
    ...site.rooms,
  ];
}
// El cero se reserva solo para la representación del residente, fuera de
// los puestos del equipo y de los números originales de los eventos.
export const hrAppearance = Object.freeze({
  id: 0,
  role: "hr",
  look: 5,
  color: 0x69508c,
});
export function seatFor(site, person, upper = false) {
  const desk = person.desk ?? (person.id === 9 ? (upper ? 1 : 0) : person.id);
  if (person.role === "hr" && person.id === 0 && desk === 0) return site.hrSeat;
  const seat = site.seats[desk - 1];
  return seat && person.role === "hr" ? { ...site.hrSeat, desk } : seat;
}
