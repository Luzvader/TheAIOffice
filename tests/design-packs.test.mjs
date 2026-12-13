import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const source = readFileSync(
  new URL("../examples/design-pack.json", import.meta.url),
  "utf8",
);
const fixture = () => JSON.parse(source);
const patio = { pack: "mediterraneo", item: "patio" };
const linen = { pack: "mediterraneo", item: "lino", desk: 3 };
const base = { style: {}, people: [] };

test("importar, probar y aplicar una colección mantiene el puesto y solo proyecta aspecto", async () => {
  const { createFloorDesigns, parseDesignPack } = await import(
    "../src/design-packs.ts"
  );
  const floor = createFloorDesigns();
  assert.deepEqual(parseDesignPack(source), fixture());
  const pack = floor.install(source);
  assert.deepEqual(pack, fixture());
  pack.items[0].style.wall = "changed";
  const selection = [patio, { ...linen }];
  const expected = {
    style: {
      wall: "#c0dbdd",
      wood: "#c88f56",
      art: true,
      sun: "circle",
      sunChair: "#196568",
      sofa: "#dd6742",
      lamp: true,
    },
    people: [{ id: 3, look: 1, color: 0xfaf0db }],
  };
  assert.deepEqual(floor.preview(selection), expected);
  assert.deepEqual(floor.current(), base);
  const applied = floor.apply(selection);
  assert.deepEqual(applied, expected);
  selection[1].desk = 7;
  applied.style.sun = "square";
  applied.people[0].look = 8;
  assert.deepEqual(floor.current(), expected);
  assert.deepEqual(floor.apply([]), base);
  assert.deepEqual(floor.current(), base);
});

test("se pueden usar piezas sueltas de distintas colecciones y retirar una recupera la anterior", async () => {
  const { createFloorDesigns } = await import("../src/design-packs.ts");
  const floor = createFloorDesigns();
  floor.install(source);
  const other = fixture();
  other.id = "noche";
  other.items = [
    {
      kind: "furniture",
      id: "mesa",
      style: { sun: "square", moon: "rectangle", lamp: false },
    },
    { kind: "skin", id: "lino", look: 7, color: "#123abc" },
    { kind: "skin", id: "azul", color: "#0000ff" },
  ];
  floor.install(JSON.stringify(other));
  const table = { ...patio, item: "mesa" };
  const dusk = { pack: "noche", item: "mesa" };
  const result = floor.apply([
    table,
    linen,
    dusk,
    { ...linen, pack: "noche" },
    { pack: "noche", item: "azul", desk: 5 },
  ]);
  assert.deepEqual(result, {
    style: {
      sun: "square",
      moon: "rectangle",
      lamp: false,
      sunChair: "#196568",
    },
    people: [
      { id: 3, look: 8, color: 0x123abc },
      { id: 5, color: 255 },
    ],
  });
  assert.deepEqual(floor.remove("noche"), {
    style: { sun: "circle", sunChair: "#196568" },
    people: [{ id: 3, look: 1, color: 0xfaf0db }],
  });
  assert.deepEqual(floor.remove("mediterraneo"), base);
  assert.throws(() => floor.preview([table]), /INVALID_DESIGN_SELECTION/);
});

test("cada planta mantiene su propio catálogo y su selección incluso con los mismos identificadores", async () => {
  const { createFloorDesigns } = await import("../src/design-packs.ts");
  const first = createFloorDesigns(),
    second = createFloorDesigns();
  first.install(source);
  first.apply([patio]);
  assert.throws(() => second.apply([patio]), /INVALID_DESIGN_SELECTION/);
  const alternate = fixture();
  alternate.items = [
    { kind: "office", id: "patio", style: { wall: "#ffffff" } },
  ];
  second.install(JSON.stringify(alternate));
  assert.deepEqual(second.apply([patio]), {
    style: { wall: "#ffffff" },
    people: [],
  });
  second.remove("mediterraneo");
  assert.equal(first.current().style.wall, "#c0dbdd");
});

test("un fallo de instalación o selección conserva la versión y la composición activas", async () => {
  const { createFloorDesigns } = await import("../src/design-packs.ts");
  const floor = createFloorDesigns();
  floor.install(source);
  const original = floor.apply([linen]);
  const replacement = fixture();
  replacement.revision++;
  assert.throws(
    () => floor.install(JSON.stringify(replacement)),
    /DESIGN_PACK_CONFLICT/,
  );
  assert.throws(() => floor.install("{"), /INVALID_DESIGN_PACK/);
  for (const invalid of [
    { ...patio, item: "missing" },
    { ...patio, desk: 1 },
    { ...linen, desk: 0 },
    { ...linen, desk: 1.2 },
    { ...linen, desk: undefined },
    { ...linen, role: "ceo" },
    { ...patio, projectId: "outside" },
  ])
    assert.throws(
      () => floor.apply([patio, invalid]),
      /INVALID_DESIGN_SELECTION/,
    );
  assert.throws(
    () => floor.apply(Array(65).fill(patio)),
    /INVALID_DESIGN_SELECTION/,
  );
  assert.deepEqual(floor.current(), original);
  assert.deepEqual(floor.preview([linen]), original);
});

test("se rechazan paquetes ambiguos, referencias rotas y cambios de comportamiento", async () => {
  const { parseDesignPack } = await import("../src/design-packs.ts");
  for (const change of [
    (p) => (p.formatVersion = 2),
    (p) => (p.revision = 0),
    (p) => (p.id = "../outside"),
    (p) => (p.author = "<script>"),
    (p) => (p.license = ""),
    (p) => (p.title = "a\u202eb"),
    (p) => (p.items = []),
    (p) =>
      (p.items = Array.from({ length: 65 }, (_, i) => ({
        ...p.items[3],
        id: "skin-" + i,
      }))),
    (p) => (p.items[1].id = "lino"),
    (p) => (p.items[0].furniture = ["missing"]),
    (p) => (p.items[0].furniture = ["patio"]),
    (p) => (p.items[0].furniture = ["lino"]),
    (p) => (p.items[0].furniture = ["mesa", "mesa"]),
    (p) => (p.items[0].style.seed = "other"),
    (p) => (p.items[1].style.sun = "triangle"),
    (p) => (p.items[1].style = {}),
    (p) => (p.items[2].style.sofa = "url(https://example.invalid)"),
    (p) => (p.items[3].kind = "script"),
    (p) => (p.items[3].look = 8),
    (p) => (p.items[3].look = -1),
    (p) => (p.items[3].desk = 3),
    (p) => (p.items[3].permissions = ["write"]),
    (p) => (p.items[3].prompt = "private-marker"),
    (p) => (p.workspaceId = "outside"),
    (p) => (p.url = "https://example.invalid"),
    (p) => (p.items[2].style = JSON.parse('{"__proto__":{},"lamp":true}')),
  ]) {
    const pack = fixture();
    change(pack);
    assert.throws(
      () => parseDesignPack(JSON.stringify(pack)),
      { message: "INVALID_DESIGN_PACK" },
      String(change),
    );
  }
});

test("se mide el límite en bytes UTF-8 antes de interpretar el JSON", async () => {
  const { parseDesignPack } = await import("../src/design-packs.ts");
  const boundary = source + " ".repeat(65536 - Buffer.byteLength(source));
  assert.deepEqual(parseDesignPack(boundary), fixture());
  for (const invalid of [
    null,
    fixture(),
    "{private-marker",
    boundary + " ",
    " ".repeat(65537),
  ]) {
    assert.throws(() => parseDesignPack(invalid), {
      message: "INVALID_DESIGN_PACK",
    });
  }
});

test("el ejemplo local aplica y retira un diseño sin servicios externos", () => {
  const output = execFileSync(process.execPath, ["examples/design-packs.mjs"], {
    encoding: "utf8",
  });
  const demo = JSON.parse(output);
  assert.equal(demo.applied.style.sun, "circle");
  assert.deepEqual(demo.applied.people, [{ id: 3, look: 1, color: 0xfaf0db }]);
  assert.deepEqual(demo.restored, base);
});
