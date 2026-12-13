import {
  staff,
  dispenserX,
  cafeSeat,
  siteRoutes,
  seated,
  between,
  reserve,
} from "./day.mjs";
import { wingLayout, wingPose } from "./expansion.mjs";
import { layout } from "./layout.mjs";
import { seatFor } from "./site.mjs";
import { bossRoute } from "./visit.mjs";

const titles = {
  ceo: "CEO",
  hr: "RRHH",
  leader: "Team Leader",
  specialist: "Especialista",
  auditor: "Auditoría",
  infrastructure: "Infraestructura",
  ciso: "Seguridad",
};
// Slots are places in the room. A desk is an opaque key of the current run.
// Keep the overflow identity tied to the desk, independent of delivery order.
export function cast(snapshot) {
  const used = new Set();
  let lead = 2,
    group = 0;
  return [...snapshot]
    .sort((a, b) => a.desk - b.desk)
    .map((entry) => {
      const { role, desk } = entry;
      const slots =
        role === "ceo"
          ? [1]
          : role === "leader"
            ? [2, 6]
            : role === "auditor"
              ? [5]
              : lead === 2
                ? [3, 4, 7, 8]
                : [7, 8, 3, 4];
      const id =
        role === "specialist" && !lead
          ? undefined
          : slots.find((n) => !used.has(n));
      // Task projections omit team names. Only specialists follow the
      // most recent leader; office-wide roles share a separate group.
      if (role === "leader") {
        group = desk;
        lead = id;
      }
      if (!id) {
        const look = ((desk - 1) % staff.length) + 1;
        return {
          ...entry,
          id: 9 + desk,
          group: role === "leader" || role === "specialist" ? group : 0,
          look,
          color: staff[look - 1].color,
          name: "Puesto " + desk,
          title: titles[role],
        };
      }
      used.add(id);
      return {
        ...staff[id - 1],
        ...entry,
        id,
        room: ["specialist", "leader"].includes(role)
          ? staff[id - 1].room
          : undefined,
        name: "Puesto " + desk,
        title: titles[role],
      };
    });
}
const planned = (state) => ["planned", "queued"].includes(state);
const working = (state) =>
  ["running", "review", "cancelling", "blocked", "uncertain"].includes(state);
const hall = -0.42;
function stop(place, action, angle, path, sit = 1, from) {
  return { place, action, angle, path, sit, from };
}
function lounge(id) {
  const [x, z, angle] = id === 7 ? [5.01, 5.36, 2.26] : cafeSeat(id);
  const through = [
    [7.94, hall],
    [7.94, 3.4],
  ];
  if (id <= 3) through.push([x, 3.4]);
  if (id === 7) through.push([8, 4.64], [7.23, 5.92], [5.01, 5.92]);
  if (id === 8) through.push([9.16, 4.56]);
  return stop("break", "sip", angle, [...through, [x, z]], id <= 5 ? 1 : 0);
}
function destinations(people, seats, visiting, directors, routes) {
  const places = new Map();
  function desk(person) {
    const { id, state } = person;
    if (!working(state) && !planned(state))
      return routes ? routes.lounge(id) : lounge(id);
    const action =
      state === "running" || state === "planned" ? "type" : "check";
    if (routes) return routes.desk(person, id === 5 ? "check" : action);
    if (id === 1) return stop("ceo", action, 0, bossRoute);
    if (id === 5)
      return stop(
        "desks",
        "check",
        -Math.PI / 2,
        [
          [2.6, hall],
          [2.6, 3.5],
        ],
        0,
      );
    const [x, z, angle] = seats.get(id);
    const dx = angle ? x : x + 1;
    return stop("desks", action, angle, [
      [dx, hall],
      [dx, z],
      [x, z],
    ]);
  }
  for (const p of people) places.set(p.id, desk(p));
  for (const leader of [2, 6]) {
    const team = people.filter(
      (p) => p.room === (leader === 2 ? "sun" : "moon"),
    );
    const head = team.find((p) => p.id === leader);
    const attendees = team.filter((p) => p.id !== leader && planned(p.state));
    const x = leader === 2 ? 0 : 7.6;
    if (attendees.length && !directors.has(leader)) {
      if (head)
        places.set(
          leader,
          routes
            ? routes.meet(head.room, 0)
            : stop(head.room, "talk", 0, [
                [x, hall],
                [x, -2.15],
                [x - 2.85, -2.32],
                [x - 2.85, -5.1],
                [x, -5.1],
              ]),
        );
      for (const { id, room } of attendees) {
        const s = id === leader + 1 ? -1 : 1;
        places.set(
          id,
          routes
            ? routes.meet(room, s, head?.id)
            : stop(
                room,
                "talk",
                -s * 1.32,
                [
                  [x + s * 0.65, hall],
                  [x + s * 0.65, -2.1],
                  [x + s * 2.03, -2.37],
                  [x + s * 2.03, -3.85],
                ],
                1,
                head?.id,
              ),
        );
      }
    } else if (head && planned(head.state) && places.has(1) && !visiting) {
      const side = leader === 2 ? -1 : 1;
      const lane = -7.6 + side * 0.62;
      places.set(
        1,
        routes
          ? routes.desk({ id: 1 }, "talk")
          : stop("ceo", "talk", 0, bossRoute),
      );
      places.set(
        leader,
        routes
          ? routes.guest(side)
          : stop(
              "ceo",
              "talk",
              Math.PI + side * 0.42,
              [
                [lane, hall],
                [lane, -1.92],
                [-7.6 + side * 1.25, -2.62],
              ],
              1,
              1,
            ),
      );
    }
  }
  if (visiting && places.has(1))
    places.set(
      1,
      routes
        ? routes.desk({ id: 1 }, "talk")
        : stop("ceo", "talk", 0, bossRoute),
    );
  return places;
}

// Each route starts on the shared aisle. Retrace the points already walked
// before taking another door, even if an event arrives midway through a leg.
export function actor(destination) {
  let target = destination;
  let route = [],
    trail = [...target.path];
  let [x, z] = trail.at(-1),
    angle = target.angle,
    elapsed = 0,
    delay = 0;
  function go(next, wait = 0, instant = false) {
    const samePath = JSON.stringify(next.path) === JSON.stringify(target.path);
    target = next;
    if (instant) {
      route = [];
      trail = [...next.path];
      [x, z] = trail.at(-1);
      angle = next.angle;
    } else if (samePath) return;
    else {
      let common = 0;
      while (
        common < trail.length &&
        common < next.path.length &&
        trail[common][0] === next.path[common][0] &&
        trail[common][1] === next.path[common][1]
      )
        common++;
      const pivot = Math.max(0, common - 1);
      route = trail
        .slice(pivot)
        .reverse()
        .map((point) => ({ point, back: true }));
      route.push(...next.path.slice(pivot).map((point) => ({ point })));
    }
    elapsed = 0;
    delay = wait;
  }
  function step(dt) {
    elapsed += dt;
    if (delay > 0) {
      delay -= dt;
      return;
    }
    let distance = dt * 2.62;
    while (route.length && distance > 0) {
      const { point, back } = route[0];
      const dx = point[0] - x,
        dz = point[1] - z;
      const length = Math.hypot(dx, dz);
      if (length > 0.001) angle = Math.atan2(dx, dz);
      if (length > distance) {
        x += (distance * dx) / length;
        z += (distance * dz) / length;
        return;
      }
      distance -= length;
      [x, z] = point;
      if (back) trail.pop();
      else trail.push(point);
      route.shift();
      elapsed = 0;
    }
    if (!route.length) angle = target.angle;
  }
  function pose() {
    if (route.length)
      return {
        x,
        z,
        angle,
        action: delay > 0 ? "stand" : "walk",
        place: "walk",
        sit: 0,
        carry: target.action === "sip",
      };
    const { action, place, sit } = target;
    return {
      x,
      z,
      angle,
      action,
      place,
      sit: sit * Math.min(1, elapsed * 6),
      carry: action === "sip",
    };
  }
  return { go, step, pose };
}

// In a shared corridor, finish the reserved walk before following a
// replacement event. A later update supersedes any queued destination.
function siteActor(initial, calendar, now) {
  let target = initial,
    pending,
    legs = [],
    arrived = now();
  function go(next, delay = 0, instant = false) {
    if (instant) {
      legs = [];
      pending = undefined;
      target = next;
      arrived = now() - 1;
      return;
    }
    if (legs.length) {
      pending = next;
      return;
    }
    const points = between(target.path, next.path);
    target = next;
    if (points.length > 1) legs = reserve(calendar, points, now() + delay);
  }
  function step() {
    if (!legs.length || now() < legs.at(-1).end) return;
    arrived = legs.at(-1).end;
    legs = [];
    if (pending) {
      const next = pending;
      pending = undefined;
      go(next);
    }
  }
  function pose() {
    const leg = legs.find((s) => s.end > now());
    if (leg) {
      const dt = Math.max(0, now() - leg.start);
      return {
        x: leg.point[0] + leg.vx * dt,
        z: leg.point[1] + leg.vz * dt,
        angle: leg.angle,
        place: "walk",
        action: now() < leg.start ? "stand" : "walk",
        sit: 0,
        carry: target.action === "sip",
      };
    }
    const [x, z] = target.path.at(-1);
    const { place, angle, action, sit } = target;
    return {
      x,
      z,
      angle,
      place,
      action,
      sit: sit * Math.min(1, (now() - arrived) * 6),
      carry: action === "sip",
    };
  }
  return { go, step, pose };
}

export function activity(style, site) {
  const seats = site ? null : layout(style).seats;
  const routes = site && siteRoutes(site);
  const calendar = [];
  const actors = new Map();
  const extraPoses = new Map();
  const transfers = new Map();
  const directors = new Set();
  let meeting = false;
  const cards = [];
  let people = [],
    clock = 0,
    coffee = 0,
    served = 0,
    turn = 0,
    nextCoffee = 9;
  function update(roster, instant = false, visiting = false) {
    const wing = site ? null : wingLayout(roster);
    extraPoses.clear();
    const leaders = new Map();
    for (const p of roster) {
      if (p.id < 10 && !(site && p.role === "hr")) continue;
      const pose = site ? seated(site, p) : wingPose(wing, p);
      if (!pose) continue;
      extraPoses.set(p.id, pose);
      if (p.role === "leader") leaders.set(p.group, pose);
    }
    // Collect the whole team before looking up its leader, regardless of order.
    for (const p of roster) {
      if (p.role !== "specialist" || !planned(p.state)) continue;
      const member = extraPoses.get(p.id);
      const leader = leaders.get(p.group);
      if (!member || !leader) continue;
      Object.assign(leader, { action: "talk", carry: false, emoji: "📋" });
      Object.assign(member, { action: "talk", emoji: "👍" });
    }
    updateBase(
      roster.filter(
        (p) =>
          p.id >= 1 &&
          p.id <= 8 &&
          (!site || (p.role !== "hr" && seatFor(site, p))),
      ),
      instant,
      visiting,
    );
  }
  function updateBase(roster, instant, visiting) {
    const previous = people;
    people = roster;
    meeting = visiting;
    for (const id of [2, 6]) {
      const lead = people.find((p) => p.id === id);
      if (
        !lead ||
        !planned(lead.state) ||
        instant ||
        visiting ||
        !people.some((p) => p.id === 1)
      )
        directors.delete(id);
      else if (!planned(previous.find((p) => p.id === id)?.state))
        directors.add(id);
    }
    if (instant) calendar.length = 0;
    const next = destinations(people, seats, visiting, directors, routes);
    for (const id of actors.keys()) if (!next.has(id)) actors.delete(id);
    if (!next.has(coffee) || next.get(coffee).place !== "break") coffee = 0;
    for (const [id, dest] of next) {
      if (!actors.has(id))
        actors.set(
          id,
          site ? siteActor(dest, calendar, () => clock) : actor(dest),
        );
      const delay =
        (dest.place === "break"
          ? [0, 0.5, 0.4, 0, 0]
          : [0, 1.17, 2.2, 0, 2.64])[id - 1] ?? (id % 4) * 0.42;
      if (id !== coffee || instant) actors.get(id).go(dest, delay, instant);
      if (dest.from && !instant) {
        if (transfers.get(id)?.from !== dest.from)
          transfers.set(id, { from: dest.from, elapsed: 0 });
      } else transfers.delete(id);
    }
    for (const id of transfers.keys()) if (!next.has(id)) transfers.delete(id);
    if (instant) {
      coffee = 0;
      cards.length = 0;
      for (const a of actors.values()) a.step(1);
    }
  }
  function step(dt) {
    clock += dt;
    for (let i = calendar.length - 1; i >= 0; i--)
      if (calendar[i].end <= clock) calendar.splice(i, 1);
    for (const a of actors.values()) a.step(dt);
    cards.length = 0;
    const busy = new Set();
    for (const [to, job] of transfers) {
      const sender = actors.get(job.from)?.pose(),
        recipient = actors.get(to).pose();
      if (
        job.elapsed > 2.65 ||
        busy.has(job.from) ||
        sender?.action !== "talk" ||
        recipient.action !== "talk" ||
        sender.place !== recipient.place
      )
        continue;
      busy.add(job.from);
      job.elapsed += dt;
      const progress = (job.elapsed - 0.68) / 1.4;
      if (progress > 0 && progress < 1)
        cards.push({ sender, recipient, to, progress });
    }
    if (
      directors.size &&
      [...directors].every((id) => transfers.get(id)?.elapsed > 2.65)
    ) {
      directors.clear();
      updateBase(people, false, meeting);
    }
    if (
      !coffee &&
      clock >= nextCoffee &&
      [...actors.values()].every((a) => a.pose().place !== "walk")
    ) {
      const idle = people.filter(
        (p) => actors.get(p.id).pose().action === "sip",
      );
      if (!idle.length) return;
      coffee = idle[turn++ % idle.length].id;
      actors.get(coffee).go(
        routes
          ? routes.coffee
          : stop(
              "break",
              "coffee",
              Math.PI - 0.687,
              [
                [7.94, hall],
                [7.94, 3.4],
                [7.94, 1.94],
                [dispenserX - 0.485, 1.82],
              ],
              0,
            ),
      );
      served = 0;
    } else if (coffee && actors.get(coffee).pose().action === "coffee") {
      served += dt;
      if (served > 2.4) {
        actors.get(coffee).go(routes ? routes.lounge(coffee) : lounge(coffee));
        coffee = 0;
        nextCoffee = clock + 12;
      }
    }
  }
  function pose(id) {
    if (extraPoses.has(id)) return extraPoses.get(id);
    const pos = actors.get(id)?.pose();
    if (!pos) return;
    const state = people.find((p) => p.id === id).state;
    const icon = {
      sip: id % 2 ? "😊" : "☕",
      coffee: "☕",
      talk: [1, 2, 6].includes(id) ? "📋" : "👍",
      check: state === "review" ? "🔎" : "⏳",
      type: "💻",
    };
    if (pos.action === "coffee" || (clock + id * 2.4) % 8 < 2.1)
      pos.emoji = icon[pos.action];
    return pos;
  }
  return { update, step, pose, cards };
}
