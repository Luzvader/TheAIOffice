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
export function day(style) {
  const { seats } = layout(style);
  const plans = new Map(
    staff.map((person) => [person.id, plan(person, seats)]),
  );
  return function sample(person, seconds) {
    const t = seconds % period;
    const segments = plans.get(person.id);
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
      sit: ["sip", "type", "talk"].includes(action)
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
