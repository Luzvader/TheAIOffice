import { capacity, extraStaff } from "./staffing.mjs";
import { seatFor } from "./site.mjs";
import { actor, cast } from "./activity.mjs";
import { mergeScene } from "./office.mjs";
import { rooms, staff } from "./day.mjs";

const roomsByDesk = ["director", "team", "studio", "studio", "audit"];
const icons = {
  director: "ceo",
  team: "team",
  studio: "desks",
  audit: "project",
  meet: "sun",
  cafe: "break",
};
const bad = () => {
  throw new Error("INVALID_PLAN");
};
const text = (name, size) =>
  typeof name === "string" &&
  name.trim() &&
  name.length <= size &&
  !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(name);

// Conserva el contrato y las comprobaciones del plano v1 almacenado.
export function projectLayout(plan, previous) {
  const limits = capacity(5, plan);
  if (previous) capacity(5, limits, previous);
  const extra = extraStaff(5, limits);
  const total = 5 + extra.length;
  const { width, height, corridor, entrance } = plan;
  if (
    plan.version !== 1 ||
    !/^office-[a-f0-9]{24}$/.test(plan.id) ||
    !text(plan.name, 56) ||
    !["sea", "grove", "sun", "iris"].includes(plan.theme) ||
    !Number.isInteger(width) ||
    width < 32 ||
    width > 37 ||
    !Number.isInteger(height) ||
    height < 19 ||
    height > 23 ||
    corridor.height !== 3 ||
    !Number.isInteger(corridor.y) ||
    corridor.y < 8 ||
    corridor.y > 10 ||
    ![0, width].includes(entrance.x) ||
    entrance.y !== corridor.y + 1.5 ||
    plan.rooms.length !== 6 ||
    new Set(plan.rooms.map((r) => r.id)).size !== 6 ||
    plan.agents.length !== total ||
    new Set(plan.agents.map((a) => a.id)).size !== total ||
    new Set(plan.agents.map((a) => a.desk)).size !== total
  )
    bad();
  const sx = 22.8 / width,
    sz = 13.4 / height;
  const x = (value) => (value - width / 2) * sx,
    z = (value) => (value - height / 2) * sz;
  const layout = plan.rooms.map((r) => {
    if (
      !Object.hasOwn(icons, r.id) ||
      !text(r.label, 20) ||
      ![r.x, r.y, r.width, r.height].every(Number.isInteger) ||
      r.x < 0 ||
      r.width < 9 ||
      r.x + r.width > width ||
      r.height < 8 ||
      r.height > 10 ||
      !(r.y === 0
        ? r.height === corridor.y
        : r.y === corridor.y + 3 && r.y + r.height === height) ||
      r.door.x !== r.x + r.width / 2 ||
      r.door.y !== (r.y || r.height)
    )
      bad();
    const w = r.width * sx;
    return {
      id: r.id,
      label: r.label,
      icon: icons[r.id],
      x: x(r.door.x),
      z: z(r.y + r.height / 2),
      w,
      d: r.height * sz,
      width: w + 1.8,
      door: z(r.door.y),
    };
  });
  for (const row of [0, corridor.y + 3]) {
    let edge = 0;
    for (const r of plan.rooms
      .filter((r) => r.y === row)
      .sort((a, b) => a.x - b.x)) {
      if (r.x !== edge) bad();
      edge += r.width;
    }
    if (edge !== width) bad();
  }
  const seats = [];
  const prior = new Map(previous?.agents.map((a) => [a.desk, a.id]));
  for (const a of plan.agents) {
    if (
      !Number.isInteger(a.desk) ||
      a.desk < 1 ||
      a.desk > total ||
      !/^agent-[a-f0-9]{24}$/.test(a.id) ||
      (prior.has(a.desk) && prior.get(a.desk) !== a.id) ||
      !text(a.name, 18) ||
      !Number.isInteger(a.look) ||
      a.look < 0 ||
      a.look > 7 ||
      ![null, undefined, "man", "woman", "nonbinary"].includes(a.gender)
    )
      bad();
    if (a.desk > 5) {
      // El formato v1 conserva estas coordenadas, independientes de la vista actual.
      const i = a.desk - 6;
      if (
        a.roomId !== "annex" ||
        a.role !== extra[i].role ||
        a.title !== extra[i].title ||
        a.x !== 4 + 8 * (i % 4) ||
        a.y !== height + 4 + 8 * Math.floor(i / 4)
      )
        bad();
      continue;
    }
    const r = plan.rooms.find((r) => r.id === a.roomId);
    if (
      !r ||
      a.roomId !== roomsByDesk[a.desk - 1] ||
      a.role !== staff[a.desk - 1].role ||
      !text(a.title, 25) ||
      a.x !== r.door.x + (a.desk === 3 ? -2.2 : a.desk === 4 ? 2.2 : 0) ||
      a.y !== r.y + r.height / 2
    )
      bad();
    seats.push({ desk: a.desk, x: x(a.x), z: z(a.y), roomId: a.roomId });
  }
  return {
    rooms: [rooms[0], ...layout],
    seats,
    theme: plan.theme,
    aisle: z(entrance.y),
    entry: x(entrance.x),
  };
}

export function projectStaff(plan, snapshot) {
  const byDesk = new Map(plan.agents.map((a) => [a.desk, a]));
  const states = new Map();
  for (const row of mergeScene(snapshot)) {
    if (byDesk.get(row.desk)?.role !== row.role) bad();
    states.set(row.desk, row);
  }
  const base = cast(
    plan.agents
      .filter((a) => a.desk <= 5)
      .map(({ desk, role }) => ({ desk, role })),
  );
  return [...base, ...extraStaff(5, plan)].map((p) => {
    const a = byDesk.get(p.desk);
    const published = states.get(p.desk);
    return {
      ...p,
      state: published?.state,
      version: published?.version,
      name: a.name,
      title: a.title,
      look: a.look + 1,
      color: staff[a.look].color,
      gender: a.gender,
      agentId: a.id,
    };
  });
}

// Al cambiar de destino, actor() desanda la ruta hasta el tramo compartido.
// Solo hay que llegar al pasillo lateral si se cambia de banda.
function approach(lane, room) {
  const path = [
    [room.x, room.aisle],
    [room.x, room.door],
  ];
  if (lane !== undefined) path.unshift([lane, room.aisle]);
  return path;
}

function workplace(lane, room, seat) {
  const path = approach(lane, room);
  const { x, z, angle } = seat;
  if (room.kind === "ceo") {
    const side = x - 2.35;
    path.push([x, room.door - 0.8], [side, room.door - 0.8], [side, z]);
  } else {
    const near = room.z - 2.3;
    path.push([room.x, near]);
    if (angle) {
      const side = room.x + (x < room.x ? -3.2 : 3.2);
      path.push([side, near], [side, room.z + 2.3], [x, room.z + 2.3]);
    } else path.push([x, near]);
  }
  path.push([x, z]);
  return { place: room.id, path, angle, sit: 1 };
}

function meeting(lane, room, index) {
  const path = approach(lane, room);
  const { x, z } = room;
  const side = index % 2 ? -1 : 1;
  path.push([x, z + 1.88]);
  if (index === 0) {
    path.push([x - 2.85, z + 1.88], [x - 2.85, z - 1.1], [x, z - 1.1]);
  } else if (index < 3) {
    path.push([x + side * 2.03, z + 1.88], [x + side * 2.03, z + 0.15]);
  } else {
    path.push([x + (index - 4) * 1.2, z + 1.6]);
  }
  return {
    place: room.id,
    path,
    action: "talk",
    sit: index < 3 ? 1 : 0,
    angle: index === 0 ? 0 : index < 3 ? -side * 1.32 : Math.PI,
  };
}

export function projectActivity(site) {
  const actors = new Map();
  const rooms = new Map(site.rooms.map((r) => [r.id, r]));
  const meetings = new Map(
    site.rooms.filter((r) => r.kind === "meeting").map((r) => [r.number, r]),
  );
  function update(staff, instant = false) {
    for (const p of staff) {
      const seat = seatFor(site, p);
      const office = rooms.get(seat.roomId);
      const conference = meetings.get(Math.ceil(p.desk / 6));
      const lane = office.aisle === conference.aisle ? undefined : site.lane;
      const dest =
        p.state === "planned"
          ? meeting(lane, conference, (p.desk - 1) % 6)
          : {
              ...workplace(lane, office, seat),
              action:
                p.state === "running"
                  ? "type"
                  : p.state && p.state !== "accepted"
                    ? "check"
                    : "stand",
            };
      if (!actors.has(p.id)) actors.set(p.id, actor(dest));
      const person = actors.get(p.id);
      person.go(dest, 0, instant);
      if (instant) person.step(1);
    }
  }
  return {
    update,
    step: (dt) => {
      for (const a of actors.values()) a.step(dt);
    },
    pose(id) {
      const pose = actors.get(id).pose();
      return {
        ...pose,
        emoji: { type: "💻", check: "🔎", talk: "📋" }[pose.action],
      };
    },
    cards: [],
  };
}
