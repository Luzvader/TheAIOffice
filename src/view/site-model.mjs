import { group, box } from "./shapes.mjs";
import { seatFor } from "./site.mjs";

const wood = 0xb36a40,
  oak = 0xe6a967;
const sides = [-1, 1];
const themes = {
  sea: [0x44877e, 0x9ecfc4],
  grove: [0x4f744c, 0xb7d393],
  sun: [0xb45131, 0xecac7a],
  iris: [0x715391, 0xc0afdc],
};

// One continuous parquet floor. The inlays stop at the edge of the
// longitudinal aisle, so every junction stays level and unobstructed.
function floor(world, site, ink, kit, mode) {
  const { width, depth, left, lane, front, back, aisles } = site;
  const g = group(world, 0, 0, (front + back) / 2, 0, "floor");
  box(g, 0x79402c, 0, -0.43, 0, width - 0.18, 0.6, depth - 0.18, 3);
  box(g, wood, 0, -0.245, 0, width - 0.06, 0.42, depth - 0.06, 3);
  box(g, oak, 0, -0.083, 0, width, 0.141, depth, 3).name = "foundation";
  const rows = Math.ceil((depth - 0.24) / 0.466);
  kit.parquet(g, width / 2 - 0.12, rows, (depth - 0.24) / rows);
  for (const s of sides) {
    box(g, oak, 0, 0.044, s * (depth / 2 - 0.08), width, 0.12, 0.16, 1);
    // Leave the threshold to the stairs and lift flush with the aisle.
    const edge = s * (width / 2 - 0.08);
    const spans =
      mode && s > 0
        ? [
            [back, -1.3],
            [0.84, front],
          ]
        : [[back, front]];
    for (const [a, b] of spans)
      box(
        g,
        oak,
        edge,
        0.044,
        (a + b) / 2 - g.position.z,
        0.16,
        0.12,
        b - a,
        1,
      );
  }
  for (const z of aisles) {
    for (const side of sides) {
      const start = left + 0.38,
        end = lane - 0.61;
      box(
        world,
        ink,
        (start + end) / 2,
        0.004,
        z + side * 0.61,
        end - start,
        0.006,
        0.042,
      );
      box(
        world,
        0xffe6b6,
        (start + end) / 2,
        0.004,
        z + side * 0.55,
        end - start,
        0.006,
        0.043,
      );
    }
    const inset = group(world, lane, 0, z, Math.PI / 4);
    box(inset, ink, 0, 0.005, 0, 0.56, 0.008, 0.56);
    box(inset, 0xffdc97, 0, 0.012, 0, 0.39, 0.008, 0.39);
    box(inset, wood, 0, 0.019, 0, 0.18, 0.008, 0.18);
  }
  for (const side of sides)
    box(
      world,
      ink,
      lane + side * 0.61,
      0.004,
      (front + back) / 2,
      0.042,
      0.006,
      depth - 0.32,
    );
}

function facade(world, site, kit, wallColor) {
  const { left, depth, front, back } = site;
  const wall = group(world, left + 0.1, 0, (front + back) / 2);
  box(wall, wallColor, 0, 1.77, 0, 0.18, 3.54, depth - 0.26);
  box(wall, wood, 0, 3.55, 0, 0.28, 0.17, depth - 0.18, 1);
  box(wall, wood, 0, 0.15, 0, 0.26, 0.3, depth - 0.18);
  for (const aisle of site.aisles) {
    const x = left + 0.2;
    if (site.rooms.some((r) => r.aisle === aisle && r.z < aisle))
      kit.windowBay(world, x, aisle - 3.98, 3.95, Math.PI / 2);
    kit.windowBay(world, x, aisle + 1.67, 4.52, Math.PI / 2);
    kit.artwork(world, x, 2.1, aisle + 5.25, 1.84, Math.PI / 2);
  }
}

// The low front rails leave a wide doorway centred on the route used by
// visitors. Internal walls are lower to keep the preceding row in view.
function partitions(room, r, tint, kit) {
  const director = r.kind === "ceo";
  const hr = r.kind === "hr";
  const index = hr ? 3 : director ? 0 : r.icon === "sun" ? 1 : 2;
  const color = [0xe49d73, 0xffdfaa, tint, 0xd4bdda][index];
  const rear = -6.43,
    door = r.door - r.aisle;
  const h = r.aisle === 0 ? 3.56 : 1.48;
  box(room, color, 0, h / 2, rear, r.w, h, 0.21);
  box(room, wood, 0, 0.38, rear + 0.16, r.w, 0.76, 0.14);
  box(room, oak, 0, 0.75, rear + 0.24, r.w, 0.11, 0.21);
  box(room, wood, 0, h, rear, r.w, 0.17, 0.35, 1);
  if (r.aisle === 0)
    kit.windowBay(
      room,
      director || hr ? 0 : -1.425,
      -6.31,
      director || hr ? 3.53 : 3.98,
    );
  else kit.artwork(room, -1.45, 1.04, -6.19, 1.06);
  if (director && r.w > 10.9) {
    const edge = r.w / 2 - 0.95;
    kit.shelf(room, -edge, -5.95, 1.18);
    kit.plant(room, edge, 0, -5.43, 1.22);
    if (r.w > 14) {
      kit.cabinet(room, edge, -3.4, 1.85, -Math.PI / 2);
      kit.plant(room, edge, 1.03, -3.07, 0.57);
      kit.lamp(room, -edge, 0, -2.61, 0.93);
    }
  }
  const width = r.w / 2 - 1.43;
  for (const side of sides) {
    const x = (side * r.w) / 2;
    // Shared separators belong to the room on their left.
    if (side > 0) {
      const tall = Math.min(h, 3.16);
      box(room, 0xffe1b5, x, tall / 2, -5.24, 0.17, tall, 2.45);
      box(room, wood, x, tall, -5.24, 0.26, 0.14, 2.46, 1);
      box(room, 0xffd6a4, x, 0.58, (-4 + door) / 2, 0.17, 1.16, door + 4);
      box(room, wood, x, 1.16, (-4 + door) / 2, 0.25, 0.12, door + 4, 1);
    }
    const rail = group(room, side * (1.43 + width / 2), 0, door - 0.09);
    box(rail, color, 0, 0.47, 0, width, 0.94, 0.17);
    box(rail, wood, 0, 0.97, 0, width + 0.02, 0.14, 0.24, 1);
    const slats = Math.floor(width / 0.22);
    for (let i = 0; i < slats; i++)
      box(
        rail,
        oak,
        ((i + 0.5) / slats - 0.5) * width,
        0.44,
        0.112,
        0.082,
        0.86,
        0.06,
      );
    for (const end of sides)
      box(rail, wood, end * (width / 2 - 0.053), 0.51, 0, 0.111, 1.08, 0.26, 1);
  }
  kit.emblem(group(room, 0, 0, door + 1.51), index, 1.43 + width / 2);
}

function desks(room, r, style, site, occupants, kit) {
  const seats = site.seats.filter((s) => s.roomId === r.id);
  if (!seats.length) return;
  const width = 2 * Math.max(...seats.map((s) => Math.abs(s.x - r.x))) + 2.17;
  const team = r.number % 2 ? "sun" : "moon";
  const base = style[team + "Chair"];
  const table = kit.bench(
    room,
    style,
    0,
    0,
    width,
    base,
    team,
    seats.filter((s) => s.angle === 0).map((s) => s.x - r.x),
  );
  if (style.bouquet) kit.bouquet(table, -width / 2 + 0.29, 0.16);
  for (const seat of seats) {
    const person = occupants.get(seat.desk);
    const color =
      person?.room === "sun"
        ? style.sunChair
        : person?.room === "moon"
          ? style.moonChair
          : person?.color;
    const g = group(
      room,
      seat.x - r.x,
      0,
      seat.z - r.z,
      seat.angle,
      "desk-" + seat.desk,
    );
    kit.station(
      g,
      { x: 0, z: 0, angle: 0 },
      person ? seat.desk : null,
      person ? (color ?? base) : undefined,
      site.limit > 36,
      style[team] !== "rectangle",
    );
  }
  if (r.w - width > 2.65) {
    const edge = r.w / 2 - 0.64;
    kit.cabinet(room, -edge, 0, 2.1, Math.PI / 2);
    kit.plant(room, -edge, 1.03, 0.5, 0.65);
    kit.lamp(room, edge, 0, -1.95, 0.87);
  }
  kit.plant(room, r.w / 2 - 0.62, 0, 2.02, 0.81, 0xd76743);
}

export function furnishSite(world, style, site, people, upper, kit, mode) {
  const occupants = new Map();
  for (const person of people) {
    if (person.role === "hr") continue;
    const seat = seatFor(site, person, upper);
    if (seat) occupants.set(seat.desk, person);
  }
  const [ink, tint] = themes[style.project?.theme] ?? [0xa8593a, style.wall];
  floor(world, site, ink, kit, mode);
  facade(world, site, kit, style.wall);
  for (const r of site.rooms) {
    const room = group(world, r.x, 0, r.z, 0, "room-" + r.id);
    if (r.kind === "desks") desks(room, r, style, site, occupants, kit);
    else if (r.kind === "break")
      kit.cafe(group(room, -7.6, 0, r.aisle - r.z), style, r);
    else {
      const row = group(room, 0, 0, r.aisle - r.z);
      partitions(row, r, tint, kit);
      if (r.kind === "meeting") kit.meeting(row, 0, r.icon === "moon", r);
      else if (r.kind === "hr")
        kit.hrOffice(
          row,
          r,
          people.some((p) => p.role === "hr"),
        );
      else {
        const desk = group(row, 0, 0, site.seats[0].z, 0, "desk-1");
        kit.director(group(desk, 7.6, 0, -site.seats[0].z), occupants.has(1));
      }
    }
  }
}
