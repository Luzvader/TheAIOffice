const defaults = {
  sun: "rectangle",
  moon: "circle",
  wood: "#e6a967",
  sunChair: "#47786c",
  moonChair: "#526886",
  sofa: "#d76648",
  wall: "#95bfb5",
  plant: true,
  art: true,
  lamp: true,
  rug: true,
  bookshelf: true,
  bouquet: false,
};

export function design(values) {
  const result = { ...defaults };
  for (const [key, fallback] of Object.entries(defaults)) {
    const value = values?.[key];
    if (typeof value !== typeof fallback) continue;
    if (
      typeof value === "boolean" ||
      (fallback.startsWith("#")
        ? /^#[0-9a-f]{6}$/i.test(value)
        : ["square", "rectangle", "circle"].includes(value))
    )
      result[key] = value;
  }
  return result;
}
export const layoutKey = (project, floor) =>
  "office.design.v1/" + project + "/" + floor;
export function loadLayout(storage, project, floor) {
  try {
    return design(JSON.parse(storage.getItem(layoutKey(project, floor))));
  } catch {
    return design();
  }
}
export function saveLayout(storage, project, floor, values) {
  try {
    storage.setItem(layoutKey(project, floor), JSON.stringify(design(values)));
    return true;
  } catch {
    return false;
  }
}
export function layout(style = design()) {
  const seats = new Map();
  const tables = ["sun", "moon"].map((team, i) => {
    const shape = style[team];
    const [w, d] =
      shape === "circle"
        ? [3.2, 3.2]
        : shape === "rectangle"
          ? [3.7, 2.8]
          : [3.1, 3.1];
    const x = i ? -1 : -7.25,
      z = 3.65,
      leader = i ? 6 : 2;
    seats.set(leader, [x, z - d / 2 - 0.47, 0]);
    seats.set(leader + 1, [x - w / 2 - 0.47, z, Math.PI / 2]);
    seats.set(leader + 2, [x + w / 2 + 0.47, z, -Math.PI / 2]);
    return { x, z, w, d, team, shape, leader };
  });
  return { seats, tables };
}
