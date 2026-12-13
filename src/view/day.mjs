import { seatFor, meetingFurniture } from "./site.mjs";
import { officeRoute } from "./visit.mjs";
import { layout } from "./layout.mjs";
// A repeating, synthetic workday. Times are seconds, positions are floor coordinates.
// This clock never dispatches work or advances a project snapshot.
export const period = 118;
export const rooms = [
  { id: "all", label: "General", x: 0, z: 0, width: 24 },
  { id: "ceo", label: "Dirección", x: -7.6, z: -4, width: 8.6 },
  { id: "sun", label: "Sala Sol", x: 0, z: -4, width: 8.6 },
  { id: "moon", label: "Sala Luna", x: 7.6, z: -4, width: 8.6 },
  { id: "desks", label: "Puestos", x: -4.3, z: 3.3, width: 15.6 },
  { id: "break", label: "Descanso", x: 7.4, z: 3.35, width: 9.6 },
];

export const staff = [
  { id: 1, name: "Vera", title: "CEO", role: "ceo", color: 0xc9513b },
  {
    id: 2,
    name: "Nico",
    title: "Líder de UX",
    role: "leader",
    room: "sun",
    color: 0x32877b,
  },
  {
    id: 3,
    name: "Lía",
    title: "Diseño",
    role: "specialist",
    room: "sun",
    color: 0xffae32,
  },
  {
    id: 4,
    name: "Omar",
    title: "QA",
    role: "specialist",
    room: "sun",
    color: 0x518ccd,
  },
  { id: 5, name: "Ada", title: "Auditoría", role: "auditor", color: 0xa27bba },
  {
    id: 6,
    name: "Hugo",
    title: "Líder de desarrollo",
    role: "leader",
    room: "moon",
    color: 0x40668b,
  },
  {
    id: 7,
    name: "Mara",
    title: "Desarrollo",
    role: "specialist",
    room: "moon",
    color: 0xe98e80,
  },
  {
    id: 8,
    name: "Teo",
    title: "Infraestructura",
    role: "specialist",
    room: "moon",
    color: 0x829e44,
  },
];

export const dispenserX = 9.65;
// En el plano por aforo la encimera completa queda al otro lado del umbral.
export const counterInset = 0.46;
const machine = [dispenserX - 0.485, 1.82];
const sofa = [6.25, 2.6];
const foot = [6.25, 3.28];
const south = [8.1, 5.48];
const hall = [7.94, 0];
const lounge = [7.94, 3.28];
const door = [7.97, 1.94];
const boss = [-7.6, -4.95];
const guest = (side) => [-7.6 + side * 1.25, -2.62];
const meeting = (x, side) => (side ? [x + side * 2.03, -3.85] : [x, -5.1]);

function travelTime([x, z], [nextX, nextZ]) {
  return Math.hypot(nextX - x, nextZ - z) / 2.35;
}
function plan(person, seats) {
  const { id, role, room } = person;
  const segments = [];
  let time = 0;
  let point = seats.get(id) ?? (id === 1 ? boss : sofa);
  function wait(until, place, angle, action, icons = []) {
    if (until < time)
      throw new RangeError("Overlapping visits: " + person.name + " " + until);
    segments.push({
      start: time,
      end: until,
      point,
      angle,
      action,
      place,
      icons,
    });
    time = until;
  }
  function walk(...through) {
    const carry = segments.at(-1)?.action === "coffee";
    for (const to of through) {
      const dx = to[0] - point[0],
        dz = to[1] - point[1];
      const end = time + travelTime(point, to);
      if (end > time)
        segments.push({
          start: time,
          end,
          point,
          to,
          angle: Math.atan2(dx, dz),
          place: "walk",
          action: "walk",
          carry,
        });
      point = to;
      time = end;
    }
  }
  if (role === "ceo") {
    wait(12, "ceo", -0.31, "type", [[4, "💡"]]);
    wait(23, "ceo", 0, "talk", [
      [13, "🎯"],
      [18, "📋"],
    ]);
    wait(80, "ceo", -0.31, "type", [
      [38, "✍️"],
      [61, "💻"],
    ]);
    wait(period, "ceo", -0.31, "type", [[85, "📈"]]);
  } else if (role === "auditor") {
    wait(6, "break", 0.76, "sip", [[1, "☕"]]);
    walk(foot, lounge, machine);
    wait(11, "break", Math.PI - 0.687, "coffee", [[8, "☕"]]);
    walk(lounge, foot, sofa);
    wait(27.5, "break", 0.7, "sip", [
      [13.8, "☕"],
      [23, "☕"],
    ]);
    walk(foot, lounge, hall, [2.8, 0], [2.8, 3.5]);
    wait(36.75, "desks", -Math.PI / 2, "check", [
      [34, "🔎"],
      [36, "✅"],
    ]);
    walk([2.8, 0], hall, lounge, foot, sofa);
    wait(period, "break", 0.66, "sip", [
      [60, "👋"],
      [67, "😄"],
      [78, "☕"],
      [86, "🤭"],
      [95, "💬"],
      [104, "😊"],
    ]);
  } else {
    const [x, z, angle] = point;
    const second = room === "moon";
    const side = role === "leader" ? 0 : id === 3 || id === 7 ? -1 : 1;
    const entry = second ? 7.6 : 0;
    const lane = second ? 0.08 : -0.78;
    const dx = side ? x : x + 1;
    const aisle = [
      [dx, z],
      [dx, lane],
    ];
    const work = (until, icons) => wait(until, "desks", angle, "type", icons);
    if (!side) {
      const chair = second ? 1 : -1;
      work(second ? 4 : 2);
      walk(
        ...aisle,
        [-7.6 + chair * 0.62, lane],
        [-7.6 + chair * 0.62, -1.85],
        guest(chair),
      );
      wait(second ? 21 : 22.3, "ceo", Math.PI + chair * 0.42, "talk", [
        [second ? 17 : 15, "👍"],
      ]);
      walk([-7.6 + chair * 0.62, -1.85], [-7.6 + chair * 0.62, lane]);
    } else {
      work({ 3: 17, 4: 20, 7: 15, 8: 18 }[id], [
        [{ 3: 1, 4: 10, 7: 6, 8: 3 }[id], "💻"],
      ]);
      walk(...aisle);
    }
    const turn = side ? [entry + side * 2.03, -2.37] : [entry - 2.85, -2.3];
    const path = [
      [entry + side * 0.65, lane],
      [entry + side * 0.65, -2.04],
      turn,
    ];
    if (!side) path.push([entry - 2.85, -5.14]);
    walk(...path, meeting(entry, side));
    const leave = 38 + (second ? 3 : 0) + side * 1.45;
    wait(
      leave,
      room,
      -side * 1.32,
      "talk",
      side
        ? [[(second ? 36 : 33) + side * 1.65, side === 1 ? "👍" : "💡"]]
        : [
            [second ? 34 : 31, "📋"],
            [second ? 37 : 35, "🎯"],
          ],
    );
    walk(...path.reverse(), ...aisle.slice().reverse(), [x, z]);
    // Approach the counter through the gap by the sofa. Reserve fixed
    // service slots so even the longest walk leaves time to make a drink.
    const slot = 61 + [8, 7, 3, 4, 2, 6].indexOf(id) * 6.8;

    const route = [[dx, z], [dx, -0.58], [7.94, -0.58], door, machine];
    const depart =
      slot -
      route.reduce(
        (duration, to, index) =>
          duration + travelTime(route[index - 1] ?? point, to),
        0,
      );
    work(depart, [[depart - 4.1, "💻"]]);
    walk(...route);
    wait(slot + 2.86, "break", Math.PI - 0.687, "coffee", [[slot + 0.2, "☕"]]);
    walk([8.63, 2.73], south);
    wait(slot + 7.86, "break", -2.64, "sip", [
      [slot + 5, second ? "😂" : "😊"],
    ]);
    walk([7.76, 4.32], [7.94, 3.2], [7.94, 0.28], [dx, 0.28], [dx, z], [x, z]);
    work(period, [[slot + 17, "✅"]]);
  }
  return segments;
}
const seatsInCafe = [
  [5.1, 2.54, 0.56],
  [6.17, 2.56, 0.15],
  [7.1, 2.55, -0.56],
  [8.1, 5.48, -2.61],
  [10.18, 4.55, -1.92],
  [9.24, 2.7, -0.63],
  [4.8, 4.65, 1.75],
  [9.35, 5.88, -2.75],
];

export function cafeSeat(id) {
  return seatsInCafe[id - 1];
}

// Desde la entrada, bordear la mesa y pasar por detrás de la fila de sillas.
// La jornada y el editor comparten posiciones y orientación con la escena.
export function meetingRoute(room, index) {
  const { length, chairs } = meetingFurniture(room);
  const { x, z } = room;
  const seat = chairs[index];
  if (!seat)
    return { path: [[x + (index - 4) * 1.2, z + 1.6]], angle: Math.PI, sit: 0 };
  const path = [];
  if (chairs.length === 3) {
    if (index) path.push([x + seat.x, z + 1.63]);
    else path.push([x - 2.94, z + 1.68], [x - 2.94, z - 1.1]);
  } else {
    const near = room.door - 0.39;
    if (seat.z > 0) path.push([x + seat.x, near]);
    else {
      const side = x + (seat.x > 0 ? 1 : -1) * (length / 2 + 0.62);
      path.push([side, near], [side, z - 1.88], [x + seat.x, z - 1.88]);
    }
  }
  path.push([x + seat.x, z + seat.z]);
  return { path, angle: seat.angle, sit: 1 };
}

// Paths start at the shared aisle. Approaches to the back row go around
// the end of the bench and behind the chairs, not between seated people.
export function siteRoutes(site) {
  const rooms = new Map(site.rooms.map((room) => [room.id, room]));
  const ceo = rooms.get("ceo");
  const cafe = rooms.get("break");
  const edges = new Map();
  for (const seat of site.seats) {
    const room = rooms.get(seat.roomId);
    // The top extends 1.085 units past the outermost seat on either side.
    edges.set(
      room.id,
      Math.max(edges.get(room.id) ?? 0, Math.abs(seat.x - room.x) + 1.085),
    );
  }
  function desk(person, action = "type") {
    const seat = seatFor(site, person);
    if (!seat) return;
    const { x, z, angle, roomId } = seat;
    if (roomId === "ceo")
      return { place: roomId, action, angle, path: officeRoute(site), sit: 1 };
    const room = rooms.get(roomId);
    const near = room.door + 0.22;
    const path = room.aisle
      ? [
          [site.lane, 0],
          [site.lane, room.aisle],
        ]
      : [];
    path.push([room.x, room.aisle], [room.x, near]);
    if (angle) {
      const edge = edges.get(roomId);
      const far = room.z + 2.55;
      if (room.w - edge * 2 > 2.65) {
        // A cabinet occupies the left side in wider rooms. Round the
        // right end inside the lamp and plant, clear of the last chair.
        const corner = room.x + edge;
        const side = corner + 0.38;
        path.push(
          [corner, near],
          [corner, room.z - 1.85],
          [side, room.z - 1.45],
          [side, room.z + 1.45],
          [corner, room.z + 1.85],
          [corner, far],
        );
      } else {
        const side = room.x - edge - 0.32;
        path.push([side, near], [side, far]);
      }
      path.push([x, far]);
    } else path.push([x, near]);
    path.push([x, z]);
    return { place: roomId, action, angle, path, sit: 1 };
  }
  function guest(side) {
    const x = ceo.x + side * 0.62;
    return {
      place: ceo.id,
      action: "talk",
      angle: Math.PI + side * 0.42,
      sit: 1,
      from: 1,
      path: [
        [x, 0],
        [x, ceo.door - 0.6],
        [ceo.x + side * 1.25, -2.62],
      ],
    };
  }
  function meet(name, side, from) {
    const room = rooms.get(name) ?? rooms.get("sun");
    const entry = room.x + side * 0.65;
    const { path, angle, sit } = meetingRoute(
      room,
      side < 0 ? 1 : side > 0 ? 2 : 0,
    );
    return {
      place: room.id,
      action: "talk",
      angle,
      sit,
      path: [
        [entry, room.aisle],
        [entry, Math.max(room.door - 0.78, path[0][1])],
        ...path,
      ],
      from,
    };
  }
  const cafePath = (points) => points.map(([x, z]) => [cafe.x + x - 7.6, z]);
  const entrance = [door[0], door[1] + counterInset];
  const coffee = {
    place: "break",
    action: "coffee",
    angle: Math.PI - 0.687,
    sit: 0,
    path: cafePath([
      [7.97, 0],
      entrance,
      [machine[0], machine[1] + counterInset],
    ]),
  };
  function lounge(id) {
    // Dejar libre la zona donde se recoge la taza en la encimera retranqueada.
    const [x, z, angle] = id === 6 ? [10.22, 2.71, -0.93] : cafeSeat(id);
    const path = [[7.97, 0], entrance, [7.97, 3.43]];
    if (id <= 3 || id === 7) path.push([x, 3.43]);
    if (id === 5 || id === 6) path.push([9.16, 3.57]);
    if (id === 8) path.push([9.16, 4.56]);
    path.push([x, z]);
    return {
      place: cafe.id,
      action: "sip",
      angle,
      sit: id <= 5 ? 1 : 0,
      path: cafePath(path),
    };
  }
  return { desk, guest, meet, coffee, lounge };
}

export function seated(site, person) {
  const seat = seatFor(site, person, person.id === 9);
  if (!seat) return;
  const { x, z, angle, roomId: place } = seat;
  const action =
    !person.state || ["running", "planned"].includes(person.state)
      ? "type"
      : ["review", "queued", "blocked", "cancelling", "uncertain"].includes(
            person.state,
          )
        ? "check"
        : "sip";
  return { x, z, angle, place, action, y: 0, sit: 1, carry: action === "sip" };
}

export function between(a, b) {
  let i = 0;
  while (
    i < a.length &&
    i < b.length &&
    a[i][0] === b[i][0] &&
    a[i][1] === b[i][1]
  )
    i++;
  if (i) return [...a.slice(i - 1).reverse(), ...b.slice(i)];
  const lane = a[0][0] < b[0][0] ? 0.24 : -0.7;
  return [
    ...a.slice(1).reverse(),
    [a[0][0], lane],
    [b[0][0], lane],
    ...b.slice(1),
  ];
}

// Minimum separation during the time two straight legs overlap. Project
// relative motion onto the interval, including both ends and every crossing.
function crossing(a, b) {
  const start = Math.max(a.start, b.start),
    end = Math.min(a.end, b.end);
  if (start >= end) return false;
  const dx =
    a.point[0] +
    a.vx * (start - a.start) -
    b.point[0] -
    b.vx * (start - b.start);
  const dz =
    a.point[1] +
    a.vz * (start - a.start) -
    b.point[1] -
    b.vz * (start - b.start);
  const vx = a.vx - b.vx,
    vz = a.vz - b.vz;
  const t = Math.max(
    0,
    Math.min(end - start, -(dx * vx + dz * vz) / (vx * vx + vz * vz || 1)),
  );
  return (dx + vx * t) ** 2 + (dz + vz * t) ** 2 < 0.81 ** 2;
}

export function reserve(
  calendar,
  points,
  start,
  end = Infinity,
  arrive = false,
) {
  const legs = [];
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const point = points[i - 1],
      to = points[i];
    const dx = to[0] - point[0],
      dz = to[1] - point[1];
    const d = Math.hypot(dx, dz);
    if (!d) continue;
    legs.push({
      point,
      to,
      angle: Math.atan2(dx, dz),
      offset: length,
      d,
      place: "walk",
      action: "walk",
    });
    length += d;
  }
  // Live events can start several bands away. Allow more than nine
  // seconds on long routes instead of accelerating across the floor.
  const duration = Math.min(length / 3.2, Math.max(9, length / 6), end - start);
  function available(depart, span) {
    const rate = length / span;
    for (const leg of legs) {
      leg.start = depart + leg.offset / rate;
      leg.end = leg.start + leg.d / rate;
      leg.vx = ((leg.to[0] - leg.point[0]) * rate) / leg.d;
      leg.vz = ((leg.to[1] - leg.point[1]) * rate) / leg.d;
    }
    return !legs.some((a) => calendar.some((b) => crossing(a, b)));
  }
  // En una vuelta con hora de cierre, buscar también huecos entre dos
  // compañeros. Esperar siempre al último dejaba viajes de un solo fotograma.
  const scheduled = Number.isFinite(end);
  const minimum = length / 12;
  for (let wait = 0; ; wait += 0.18) {
    const span = arrive
      ? duration - wait
      : Math.min(duration, end - start - wait);
    if (span <= 0 || span < minimum) throw new RangeError("No free route");
    const depart = arrive ? end - span : start + wait;
    // Probar un paso hasta un 50 % más rápido ya desde la primera salida.
    const shortest =
      scheduled && !arrive ? Math.max(minimum, span / 1.5) : span;
    for (let travel = span; travel >= shortest; travel -= 0.36)
      if (available(depart, travel)) {
        calendar.push(...legs);
        return legs;
      }
  }
}
function officeDay(site) {
  const routes = siteRoutes(site);
  const calendar = [];
  const plans = new Map();
  // Only the first team participates in the small project office.
  const team = staff.slice(0, site.limit < 8 ? Math.min(site.limit, 5) : 8);
  const desk = new Map(
    team.map((p) => [p.id, routes.desk(p, p.id === 5 ? "check" : "type")]),
  );
  const breaks = team
    .slice(1)
    .sort(
      (a, b) =>
        Math.abs(desk.get(a.id).path[0][0] - routes.coffee.path[0][0]) -
        Math.abs(desk.get(b.id).path[0][0] - routes.coffee.path[0][0]),
    );
  // Give the longest trips the middle slots, away from the two fixed
  // work scenes. The machine and the stool are both shared.
  const order = [0, 2, 4, 6, 5, 3, 1]
    .filter((i) => i < breaks.length)
    .map((i) => breaks[i].id);
  for (const person of team) {
    const { id, room, role } = person;
    const timeline = [];
    plans.set(id, timeline);
    let at = desk.get(id),
      time = 0;
    function wait(end, icons = []) {
      if (end > time)
        timeline.push({
          ...at,
          point: at.path.at(-1),
          start: time,
          end,
          icons,
        });
      time = end;
    }
    function go(next, start, end, icons = [], arrive = false) {
      const legs = reserve(
        calendar,
        between(at.path, next.path),
        Math.max(time, start),
        end,
        arrive,
      );
      wait(legs[0].start, icons);
      if (at.action === "coffee") for (const leg of legs) leg.carry = true;
      timeline.push(...legs);
      time = legs.at(-1).end;
      at = next;
    }
    if (id === 1) {
      wait(12, [[4, "💡"]]);
      at = { ...at, action: "talk" };
      wait(19, [
        [13, "🎯"],
        [16, "📋"],
      ]);
      at = desk.get(id);
      wait(period, [
        [38, "✍️"],
        [61, "💻"],
        [85, "📈"],
      ]);
      continue;
    }
    if (room) {
      const second = room === "moon";
      const side = role === "leader" ? 0 : id === 3 || id === 7 ? -1 : 1;
      if (!side)
        go(
          routes.guest(second ? 1 : -1),
          second ? 2.8 : 0.6,
          second ? 15.7 : 13.3,
        );
      go(
        routes.meet(room, side),
        side ? 8 + id * 1.1 : second ? 20 : 18,
        second ? 34 : 31,
        [[side ? 4 : second ? 16 : 14, side ? "💻" : "👍"]],
      );
      go(desk.get(id), 38.4 + (second ? 1.4 : 0) + side * 0.52, 53, [
        [second ? 34.4 : 31.3, side ? "💡" : "📋"],
      ]);
    }
    const slot = 61 + order.indexOf(id) * 7.1;
    go(
      routes.coffee,
      53.5,
      slot,
      [[54, role === "auditor" ? "🔎" : "💻"]],
      true,
    );
    go(routes.lounge(4), slot + 1.25, slot + 2.69, [[slot, "☕"]]);
    go(desk.get(id), slot + 3.42, period - 0.1, [
      [slot + 2.69, id % 2 ? "😊" : "😂"],
    ]);
    wait(period, [[time + 0.1, "✅"]]);
  }
  return plans;
}
export function day(style, site) {
  const seats = site ? null : layout(style).seats;
  const plans = site
    ? officeDay(site)
    : new Map(staff.map((person) => [person.id, plan(person, seats)]));
  return function sample(person, seconds) {
    const t = seconds % period;
    const segments = plans.get(person.id);
    if (site && (!segments || (person.desk ?? person.id) !== person.id))
      return seated(site, person);
    const i = segments.findIndex((s) => t < s.end);
    const {
      point: [x, z],
      to,
      start,
      end,
      place,
      action,
      icons,
      angle,
    } = segments[i];
    const k = (t - start) / (end - start);
    const prev = segments.at(i - 1);
    const turn = prev.angle - angle;
    return {
      x: to ? x + (to[0] - x) * k : x,
      z: to ? z + (to[1] - z) * k : z,
      angle:
        angle +
        Math.atan2(Math.sin(turn), Math.cos(turn)) *
          Math.max(0, 1 - (t - start) * 5),
      place,
      action,
      carry: segments[i].carry || action === "sip",
      emoji: icons?.find(([at]) => at <= t && t < at + 2.35)?.[1],
      sit:
        ["sip", "type", "talk"].includes(action) || (site && action === "check")
          ? Math.min(
              1,
              prev.to ? (t - start) * 5 : 1,
              segments[(i + 1) % segments.length].to ? (end - t) * 5 : 1,
            )
          : 0,
    };
  };
}
export const sample = day();
// Chapters also provide still frames for visitors who prefer reduced motion.
export const chapters = [
  { room: "ceo", time: 14.25, title: "Reunión de dirección" },
  { room: "sun", time: 32.05, title: "Reparto de UX" },
  { room: "moon", time: 35.1, title: "Reparto de desarrollo" },
  { room: "desks", time: 53.4, title: "Trabajo en equipo" },
  { room: "break", time: 68.1, title: "Pausa para el café" },
];
export const handoffs = [
  { from: 1, to: 2, at: 13.6 },
  { from: 1, to: 6, at: 16.05 },
  { from: 2, to: 3, at: 31.4 },
  { from: 2, to: 4, at: 34.1 },
  { from: 6, to: 7, at: 34.45 },
  { from: 6, to: 8, at: 36.85 },
];
