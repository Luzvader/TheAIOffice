import { capacity, extraStaff } from "./staffing.mjs";
import { wingLayout, wingPose } from "./expansion.mjs";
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

// Una sola transformación del plano v1 para cámaras, mobiliario y agentes.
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
      // Las coordenadas del anexo pertenecen al plano 2D. La maqueta
      // comparte el cálculo de puestos con el resto de la oficina.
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

// Mantener el movimiento del motor original y calcular cada recorrido desde el pasillo real.
export function projectActivity(floor) {
  const actors = new Map();
  const extra = new Map();
  const meeting = floor.rooms.find((r) => r.id === "meet");
  const update = (staff, instant = false) => {
    const wing = wingLayout(staff);
    extra.clear();
    for (const p of staff) {
      if (p.id >= 10) {
        extra.set(p.id, wingPose(wing, p));
        continue;
      }
      const seat = floor.seats.find((s) => s.desk === p.desk);
      const room = floor.rooms.find((r) => r.id === seat.roomId);
      const meet = p.state === "planned";
      const target = meet ? meeting : room;
      const side = target.z > floor.aisle ? 1 : -1;
      const offset = meet
        ? [-1.8, -0.9, 0, 0.9, 1.8][p.desk - 1]
        : seat.x - room.x;
      const path = [
        [target.x, floor.aisle],
        [target.x, target.door + side * 0.56],
        [target.x + offset, target.door + side * 0.56],
        [
          meet ? target.x + offset : seat.x,
          meet ? target.z - side * 1.1 : seat.z,
        ],
      ];
      const action = meet
        ? "talk"
        : p.state === "running"
          ? "type"
          : p.state && p.state !== "accepted"
            ? "check"
            : "stand";
      const dest = {
        place: target.id,
        action,
        path,
        sit: meet ? 0 : 1,
        angle: meet && side < 0 ? Math.PI : 0,
      };
      if (!actors.has(p.id)) actors.set(p.id, actor(dest));
      actors.get(p.id).go(dest, 0, instant);
      if (instant) actors.get(p.id).step(1);
    }
  };
  return {
    update,
    step: (dt) => {
      for (const a of actors.values()) a.step(dt);
    },
    pose(id) {
      if (extra.has(id)) return extra.get(id);
      const pose = actors.get(id).pose();
      return {
        ...pose,
        emoji: { type: "💻", check: "🔎", talk: "📋" }[pose.action],
      };
    },
    cards: [],
  };
}
