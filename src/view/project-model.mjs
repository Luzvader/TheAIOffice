import { group, box, cylinder, mug, shadow } from "./shapes.mjs";

const themes = {
  sea: [0x44877e, 0x9ecfc4, 0xe29d49],
  grove: [0x4f744c, 0xb7d393, 0xd78e55],
  sun: [0xb45131, 0xecac7a, 0xe1b440],
  iris: [0x715391, 0xc0afdc, 0xc97b6c],
};

// El mismo juego de muebles de la maqueta, colocado en las seis salas del proyecto.
export function furnish(world, style, kit) {
  const { project } = style;
  const [ink, tint, accent] = themes[project.theme];
  const {
    chair,
    rug,
    screen,
    plant,
    windowBay,
    artwork,
    cabinet,
    lamp,
    shelf,
    notes,
    cafe,
  } = kit;
  box(world, ink, 0, -0.38, 0, 23.36, 0.62, 14, 3);
  box(world, 0xf5c583, 0, -0.12, 0, 23, 0.22, 13.65, 3);
  box(world, tint, 0, 0.004, project.aisle, 22.94, 0.04, 1.48, 1);
  for (const side of [-1, 1])
    box(world, ink, 0, 0.025, project.aisle + side * 0.63, 22.94, 0.012, 0.044);
  box(world, ink, project.entry, 0.026, project.aisle, 1.44, 0.08, 1.45, 1);
  for (const side of [-1, 1])
    box(
      world,
      0xffebb5,
      project.entry,
      0.07,
      project.aisle + side * 0.14,
      0.12,
      0.02,
      0.47,
    ).rotation.y = side * Math.sign(project.entry) * 0.88;
  for (const room of project.rooms.slice(1)) {
    const { x, z, w, d, id } = room;
    const rear = room.door > z;
    const g = group(world, x, 0, z, 0, "room-" + id);
    for (let i = 0; i < 10; i++)
      box(
        g,
        [0xf1c38c, 0xeabd85, 0xf7cb97][i % 3],
        0,
        -0.045,
        ((i + 0.5) / 10 - 0.5) * d,
        w,
        0.09,
        d / 10 - 0.014,
      );
    for (const side of [-1, 1]) {
      const tall = side === -1 && x - w / 2 < -11;
      const h = tall ? 3.1 : 0.59;
      box(g, tall ? tint : 0xffe6be, (side * w) / 2, h / 2, 0, 0.16, h, d);
      box(g, ink, (side * w) / 2, h + 0.03, 0, 0.19, 0.09, d);
      const length = (w - 1.6) / 2;
      box(
        g,
        ink,
        (side * (w + 1.6)) / 4,
        0.24,
        room.door - z,
        length,
        0.48,
        0.14,
      );
      box(
        g,
        0xffdfae,
        (side * (w + 1.6)) / 4,
        0.51,
        room.door - z,
        length,
        0.09,
        0.19,
      );
    }
    if (rear) {
      box(g, style.wall, 0, 1.62, -d / 2, w, 3.24, 0.19);
      box(g, ink, 0, 3.27, -d / 2, w, 0.11, 0.21);
      windowBay(g, -w * 0.16, -d / 2 + 0.11, w * 0.5);
      artwork(g, w * 0.31, 2.1, -d / 2 + 0.12, 1.38);
    } else box(g, ink, 0, 0.11, d / 2, w, 0.22, 0.16);
    if (id === "cafe") {
      const lounge = group(g);
      lounge.scale.set((w - 0.42) / 7.6, 1, (d - 0.36) / 6.7);
      const furniture = group(lounge, -7.55, 0, -3.35);
      cafe(furniture, style);
      continue;
    }
    rug(g, 0, 0.21, w - 0.72, d - 1, id === "meet" ? accent : tint, 0xffedc4);
    const edge = w / 2 - 0.65;
    plant(g, -edge, 0, d / 2 - 0.66, 0.84);
    lamp(g, edge, 0, d / 2 - 0.65, 0.71);
    if (rear || id === "studio") {
      cabinet(g, -w * 0.25, -d / 2 + 0.5, w * 0.34);
      plant(g, -w * 0.29, 1.034, -d / 2 + 0.48, 0.53);
      if (rear) shelf(g, w * 0.27, -d / 2 + 0.51, w * 0.29);
    } else {
      cabinet(g, -w * 0.33, -d / 2 + 0.5, 1.55);
      plant(g, -w * 0.33, 1.034, -d / 2 + 0.48, 0.56);
      plant(g, edge, 0, -d / 2 + 0.62, 0.9);
    }
    if (id === "meet") {
      const top = style.moon === "circle" ? cylinder : box;
      const w = style.moon === "rectangle" ? 3.44 : 2.33;
      shadow(g, 0, 0, w + 1, 2.95);
      cylinder(g, ink, 0, 0.45, 0, 0.68, 0.85);
      top(g, style.wood, 0, 0.88, 0, w, 0.14, 1.85);
      for (const s of [-1, 1])
        chair(g, s * (w / 2 + 0.45), 0, (-s * Math.PI) / 2, style.moonChair);
      notes(g, -0.47, 0.96, 0, ink);
      mug(g, 0.67, 0.96, 0.08, accent);
      plant(g, 0.21, 0.96, -0.24, 0.47);
    }
  }
  for (const { desk, x, z } of project.seats) {
    const g = group(world, x, 0, z, 0, "desk-" + desk);
    chair(g, 0, 0, 0, style.sunChair);
    shadow(g, 0, 1, 2.8, 1.58, 0.067);
    const width = desk === 1 ? 3 : 2.08;
    for (const s of [-1, 1])
      box(g, ink, s * (width / 2 - 0.2), 0.44, 1, 0.14, 0.81, 0.82, 1);
    const top = style.sun === "circle" ? cylinder : box;
    top(
      g,
      style.wood,
      0,
      0.83,
      1,
      width,
      0.14,
      style.sun === "rectangle" ? 1.09 : 1.32,
    );
    box(g, ink, -0.13, 0.91, 0.94, 1.38, 0.018, 0.8, 1);
    screen(g, -0.24, 0.93, 1.25, Math.PI - 0.3, desk);
    mug(g, 0.71, 0.918, 0.94, accent);
    if (desk === 1) lamp(g, -1.16, 0.94, 1, 0.54);
    if (style.bouquet) plant(g, -0.82, 0.94, 0.79, 0.27);
  }
}
