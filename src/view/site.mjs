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
export function officeLayout(seed, limit = 12, floor = 0) {
  if (
    typeof seed !== "string" ||
    !seed ||
    !Number.isSafeInteger(floor) ||
    floor < 0
  )
    throw new RangeError("INVALID_LAYOUT");
  const { meetings, breaks } = roomCounts(limit);
  // Repartir los despachos y las mesas a ambos lados de pasillos continuos.
  // El ancho nunca disminuye al abrir un segundo o tercer pasillo.
  const bands = meetings <= 3 ? 1 : meetings <= 9 ? 2 : 3;
  const columns = Math.max(
    bands === 1 ? 2 : bands === 2 ? 5 : 7,
    Math.ceil((meetings + breaks) / bands),
  );
  const span = 7.9 * columns + limit * 0.08;
  const width = span + 1.76;
  const left = -width / 2,
    right = width / 2,
    lane = right - 0.88;
  const back = -6.88;
  const aisles = Array.from(
    { length: bands },
    (_, i) => i * (14.2 + limit * 0.008),
  );
  const front = aisles.at(-1) + 6.85 + limit * 0.008;
  const rooms = [];
  const random = sequence(JSON.stringify([seed, floor]));
  const orientation = mix(seed);
  let conference = 0,
    desk = 1,
    lounge = 0;
  for (const [band, aisle] of aisles.entries()) {
    const share = (total) => Math.ceil((total - band) / bands);
    // El cero representa Dirección arriba y un descanso abajo. Alternar
    // descansos y mesas deja al menos un café accesible en cada pasillo.
    const top = Array.from({ length: share(meetings + 1) }, () => conference++);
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
      // Variar la puerta de dirección y el café aun con aforos idénticos.
      const offset = upper
        ? (orientation + (floor % count)) % count
        : ((orientation >>> 12) + (Math.floor(floor / count) % count)) % count;
      if ((orientation >>> (upper ? 6 : 18)) & 1) indexes.reverse();
      indexes.push(...indexes.splice(0, offset));
      const weights = indexes.map(() => 0.15 + random());
      const sum = weights.reduce((a, b) => a + b);
      let edge = left;
      for (const [j, n] of indexes.entries()) {
        const w = 7.6 + ((span - 7.6 * count) * weights[j]) / sum;
        const kind = n === 0 ? special : ordinary;
        // Numerar después de distribuir conserva el café de la jornada en el primer pasillo.
        const number = kind === "break" ? ++lounge : n;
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
  return {
    limit,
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
export function seatFor(site, person, upper = false) {
  const desk = person.desk ?? (person.id === 9 ? (upper ? 1 : 0) : person.id);
  return site.seats[desk - 1];
}
