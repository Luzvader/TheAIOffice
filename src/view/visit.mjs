// Floor-local coordinates. Change the camera's level at the upper landing,
// or behind closed lift doors. Both routes meet at the central aisle.
export const rise = 2.76;
export const liftX = (mode) => (mode === "both" ? 15.98 : 13.6);
export const stairX = 13.72;
export const subCEO = {
  id: 9,
  look: 6,
  role: "ceo",
  name: "SubCEO",
  title: "Dirección de planta",
  color: 0x247367,
};
export const boss = [-7.6, -4.95];
export const bossRoute = [
  [-7.6, -0.42],
  [-7.6, -2.14],
  [-9.95, -2.14],
  [-9.95, -4.95],
  boss,
];

// The return corridor stays in front of both guest chairs.
export function officeRoute(site) {
  if (!site) return bossRoute;
  const { x, z } = site.seats[0];
  return [
    [x, -0.42],
    [x, -1.8],
    [x - 2.45, -1.8],
    [x - 2.45, z],
    [x, z],
  ];
}

export function visit(level, mode, { main, upper } = {}) {
  const office = officeRoute(upper);
  const offset = (site) => (site ? site.right - 11.5 : 0);
  const top = offset(upper),
    bottom = offset(main);
  const guest = main?.seats[0].x ?? boss[0];
  const path = [];
  let floor = level,
    via = "",
    time = 0,
    point = [...office.at(-1), 0];
  function move(to, options = {}) {
    const [x, z, y = 0] = point;
    const [tx, tz, ty = 0] = to;
    const duration =
      options.duration ?? Math.hypot(tx - x, tz - z, ty - y) / 3.08;
    const angle = options.angle ?? Math.atan2(tx - x, tz - z);
    const start = time;
    time += duration;
    path.push({
      x,
      z,
      y,
      tx,
      tz,
      ty,
      angle,
      start,
      end: time,
      floor,
      via,
      ...options,
    });
    point = to;
  }
  function walk(points) {
    for (const p of points) move(p);
  }
  function stairs(up) {
    via = "stairs";
    const approach = [
      [12.12 + top, -0.42],
      [12.12 + top, -4.72],
      [stairX + top, -4.72],
    ];
    const steps = [
      [stairX + bottom, -0.42, 0],
      [stairX + bottom, -4.1, rise],
      [stairX + bottom, -4.72, rise],
    ];
    if (up) {
      walk(steps);
      floor = level;
      point = approach.at(-1);
      walk(approach.slice(0, 2).reverse());
    } else {
      walk(approach);
      floor = 0;
      point = steps.at(-1);
      walk(steps.slice(0, 2).reverse());
    }
    via = "";
  }
  function lift(up) {
    via = "lift";
    let x = liftX(mode) + (up ? bottom : top);
    move([x, -0.42]);
    move(point, { duration: 0.56, doors: [0, 1], angle: Math.PI });
    move([x, -2.61], { doors: [1, 1] });
    move(point, { duration: 0.58, doors: [1, 0] });
    if (!up) {
      floor = 0;
      x = liftX(mode) + bottom;
      point = [x, -2.61, rise];
    }
    move([x, -2.61, up ? rise : 0], { duration: 1.55, inside: true });
    floor = up ? level : 0;
    x = liftX(mode) + (up ? top : bottom);
    point = [x, -2.61];
    move(point, { duration: 0.58, doors: [0, 1] });
    move([x, -0.42], { doors: [1, 1] });
    move(point, { duration: 0.45, doors: [1, 0], angle: -Math.PI / 2 });
    via = "";
  }
  move(point, { duration: 1, emoji: "📞", sit: 1 });
  walk(office.slice(0, -1).reverse());
  move([11.55 + top, -0.42]);
  if (mode === "stairs") stairs(false);
  else lift(false);
  if (mode === "both")
    walk([
      [liftX(mode) + bottom, 0.12],
      [11.55 + bottom, 0.12],
      [11.55 + bottom, -0.42],
    ]);
  move([guest + 0.62, -0.42]);
  move([guest + 0.62, -1.92]);
  move([guest + 1.25, -2.62]);
  const meeting = time;
  move(point, { duration: 5.6, sit: 1, angle: -Math.PI + 0.43 });
  move([guest + 0.62, -1.92]);
  move([guest + 0.62, -0.42]);
  move([11.55 + bottom, -0.42]);
  if (mode === "lift") lift(true);
  else stairs(true);
  walk(office);
  move(point, { duration: 1, sit: 1, emoji: "✅" });
  return {
    duration: time,
    meeting,
    enterMain: path.find((leg) => leg.floor === 0).start,
    enterUpper: path.find((leg) => leg.floor === level && leg.start > meeting)
      .start,
    at(seconds) {
      const t = Math.max(0, Math.min(time, seconds));
      const p = path.find((s) => t < s.end) ?? path.at(-1);
      const k = (t - p.start) / (p.end - p.start);
      const mix = (a, b) => a + (b - a) * k;
      const talk = t >= meeting && t < meeting + 5.6;
      return {
        x: mix(p.x, p.tx),
        z: mix(p.z, p.tz),
        y: mix(p.y, p.ty),
        angle: p.angle,
        floor: p.floor,
        via: p.via,
        doors: p.doors ? mix(...p.doors) : 0,
        inside: p.inside,
        sit: p.sit ?? 0,
        action: talk ? "talk" : p.duration ? "stand" : "walk",
        place: p.sit ? "ceo" : p.via || "walk",
        emoji: talk ? (k > 0.58 ? "👍" : "💬") : p.emoji,
        card: talk && k > 0.28 && k < 0.53 ? (k - 0.28) * 4 : 0,
      };
    },
  };
}
