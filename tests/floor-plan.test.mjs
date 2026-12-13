import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createOfficePlan, renderOfficePlan } from "../src/floor-plan.ts";

test("cada oficina conserva la identidad de su equipo al personalizarla", () => {
  const seed = randomUUID();
  const home = () => createOfficePlan("norte", "portal", seed);
  const first = home();
  const edited = createOfficePlan("norte", "portal", seed, {
    name: "Taller",
    theme: "sea",
    agents: [{ desk: 3, name: "Mar", look: 2 }],
  });
  assert.deepEqual(first, home());
  assert.deepEqual(edited.rooms, first.rooms);
  assert.equal(edited.agents[2].name, "Mar");
  assert.equal(edited.agents[2].look, 2);
  assert.equal(edited.name, "Taller");
  assert.equal(edited.theme, "sea");
  assert.deepEqual(
    edited.agents.map((a) => a.id),
    first.agents.map((a) => a.id),
  );
  for (const other of [
    createOfficePlan("sur", "portal", seed),
    createOfficePlan("norte", "web", seed),
  ]) {
    assert.notEqual(other.id, first.id);
    assert.ok(
      other.agents.every((a) => !first.agents.some((b) => a.id === b.id)),
    );
  }
  for (const bad of [
    { agents: [{ desk: 6, name: "Ana" }] },
    { agents: [{ desk: 1 }, { desk: 1 }] },
    { agents: [{ desk: 1, role: "ceo" }] },
    { name: "   " },
    { name: "inválido\ufffe" },
    { name: "\uffff" },
    { agents: [{ desk: 1, name: "\ud800" }] },
    { theme: "none" },
  ])
    assert.throws(() => createOfficePlan("norte", "portal", seed, bad));
});

test("los planos varían y todas las salas y puestos tienen acceso al pasillo", () => {
  const geometries = new Set();
  for (let i = 0; i < 256; i++) {
    const { rooms, width, height, corridor, agents, entrance } =
      createOfficePlan("norte", "portal", randomUUID());
    geometries.add(JSON.stringify(rooms));
    assert.equal(new Set(rooms.map((r) => r.id)).size, 6);
    assert.ok([0, width].includes(entrance.x));
    assert.equal(entrance.y, corridor.y + corridor.height / 2);
    const area = new Set();
    for (const room of rooms) {
      assert.ok(room.width >= 9 && room.height >= 8);
      for (let x = room.x; x < room.x + room.width; x++)
        for (let y = room.y; y < room.y + room.height; y++) {
          assert.ok(x >= 0 && x < width && y >= 0 && y < height);
          assert.ok(y < corridor.y || y >= corridor.y + corridor.height);
          const key = x * height + y;
          assert.ok(!area.has(key));
          area.add(key);
        }
      assert.ok(
        room.door.x > room.x + 1 && room.door.x < room.x + room.width - 1,
      );
      assert.equal(
        room.door.y,
        room.y === 0 ? corridor.y : corridor.y + corridor.height,
      );
      assert.ok(room.door.y === room.y || room.door.y === room.y + room.height);
    }
    assert.equal(area.size, width * (height - corridor.height));
    assert.deepEqual(
      agents.map((a) => a.role),
      ["ceo", "leader", "specialist", "specialist", "auditor"],
    );
    assert.equal(new Set(agents.map((a) => a.name)).size, 5);
    assert.equal(new Set(agents.map((a) => a.look)).size, 5);
    for (const a of agents) {
      const r = rooms.find((r) => r.id === a.roomId);
      assert.ok(a.x >= r.x + 2 && a.x <= r.x + r.width - 2);
      assert.ok(a.y >= r.y + 2 && a.y <= r.y + r.height - 2);
      for (const b of agents)
        if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= 4);
    }
  }
  assert.ok(geometries.size > 200);
});

test("el plano solo presenta nombres escapados y datos visuales", () => {
  const seed = randomUUID();
  const svg = renderOfficePlan(
    createOfficePlan("norte", "portal", seed, {
      name: "A & B",
      agents: [{ desk: 1, name: "<script>" }],
    }),
  );
  assert.ok(svg.includes("A &amp; B"));
  assert.ok(svg.includes("&lt;script&gt;"));
  assert.doesNotMatch(svg, /<script|<foreignObject|href=|onload=/i);
  assert.ok(!svg.includes(seed));
});
