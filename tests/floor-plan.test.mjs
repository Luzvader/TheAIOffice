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

test("la ampliación conserva el plano v1 y asigna puestos estables por equipo", () => {
  const seed = randomUUID();
  const plan = (options = {}) =>
    createOfficePlan("norte", "portal", seed, options);
  const base = plan();
  assert.equal(base.agentLimit, 12);
  assert.deepEqual(base.agentTeams, []);
  assert.deepEqual(plan({ agentLimit: 100 }), { ...base, agentLimit: 100 });
  const teams = [" Ｗeb ", "Web", "Café", "weB", "Cafe", "CAFÉ", "QA"];
  const expanded = plan({ agentTeams: teams });
  assert.deepEqual(expanded.agentTeams, [
    "Web",
    "Web",
    "Café",
    "Web",
    "Cafe",
    "Café",
    "QA",
  ]);
  const extras = expanded.agents.slice(5);
  assert.deepEqual(
    extras.map(({ role, title }) => [role, title]),
    [
      ["leader", "Líder · Web"],
      ["specialist", "Equipo · Web"],
      ["leader", "Líder · Café"],
      ["specialist", "Equipo · Web"],
      ["leader", "Líder · Cafe"],
      ["specialist", "Equipo · Café"],
      ["leader", "Líder · QA"],
    ],
  );
  assert.deepEqual(
    { ...expanded, agentTeams: [], agents: expanded.agents.slice(0, 5) },
    base,
  );
  const full = plan({
    agentLimit: 100,
    agentTeams: [...teams, ...Array(88).fill("QA")],
    agents: [{ desk: 100, name: "Mar", look: 0, gender: "woman" }],
  });
  assert.equal(full.agents.length, 100);
  assert.deepEqual(full.agents.slice(0, 12), expanded.agents);
  assert.equal(new Set(full.agents.map((a) => a.id)).size, 100);
  for (const [i, agent] of full.agents.slice(5).entries()) {
    assert.match(agent.id, /^agent-[0-9a-f]{24}$/);
    assert.equal(agent.desk, 6 + i);
    assert.equal(agent.roomId, "annex");
    assert.equal(agent.x, 4 + 8 * (i % 4));
    assert.equal(agent.y, base.height + 4 + 8 * Math.floor(i / 4));
    assert.ok(
      agent.look >= 0 && agent.look <= 7 && Number.isInteger(agent.look),
    );
    assert.equal(
      agent.name,
      agent.desk === 100 ? "Mar" : "Agente " + agent.desk,
    );
  }
  assert.equal(full.agents.at(-1).look, 0);
  assert.equal(full.agents.at(-1).gender, "woman");
  const other = createOfficePlan("sur", "portal", seed, { agentTeams: teams });
  assert.notEqual(other.agents[5].id, expanded.agents[5].id);
});

test("el plano rechaza aforos y personalizaciones incompatibles con la ocupación", () => {
  const seed = randomUUID();
  for (const options of [
    { agentLimit: 4 },
    { agentLimit: 5, agentTeams: ["A"] },
    { agentLimit: 101 },
    { agentTeams: Array(8).fill("A") },
    { agentTeams: ["x\n"] },
    { agentLimit: 100, agents: [{ desk: 6, name: "Mar" }] },
    { agentTeams: ["A"], agents: [{ desk: 7 }] },
    ...[
      { desk: 6, look: 8 },
      { desk: 6, name: "a".repeat(19) },
      { desk: 6, role: "ceo" },
      { desk: 6, gender: "other" },
    ].map((agent) => ({ agentTeams: ["A"], agents: [agent] })),
  ])
    assert.throws(() => createOfficePlan("norte", "portal", seed, options));
});

test("el SVG crece por filas, muestra el último puesto y escapa los equipos también en el texto accesible", () => {
  const seed = randomUUID();
  for (const n of [0, 1, 4, 5, 7, 95]) {
    const team = "<QA>&";
    const p = createOfficePlan("norte", "portal", seed, {
      agentLimit: 100,
      agentTeams: Array(n).fill(team),
      agents: n ? [{ desk: 5 + n, name: "A & B" }] : [],
    });
    const svg = renderOfficePlan(p);
    assert.ok(
      svg.includes(
        'viewBox="0 0 ' +
          (p.width * 32 + 104) +
          " " +
          ((p.height + Math.ceil(n / 4) * 8) * 32 + 196) +
          '"',
      ),
    );
    assert.ok(svg.includes("6 salas · " + (5 + n) + " puestos"));
    if (n) {
      const last = p.agents.at(-1);
      assert.ok(
        svg.includes("translate(" + last.x * 32 + " " + last.y * 32 + ")"),
      );
      assert.ok(svg.includes("A &amp; B"));
      assert.doesNotMatch(svg, /<QA>/);
      assert.equal(svg.split("&lt;QA&gt;&amp;").length - 1, n * 3);
    }
  }
});

test("el simulador admite equipos grandes, aplica parches atómicos y aísla los proyectos", async (t) => {
  const { createServer } = await import("node:http");
  const { once } = await import("node:events");
  const { localStudio, withOffice } = await import("../examples/office.mjs");
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  server.on("request", withOffice(localStudio(origin)));
  async function send(data, status = 200, project = "portal", source = origin) {
    const res = await fetch(origin + "/local/studio/" + project, {
      method: data ? "POST" : "GET",
      headers: { origin: source, "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    assert.equal(res.status, status);
    if (status === 200) return res.json();
    assert.equal(await res.text(), "");
  }
  const base = await send();
  const web = await send(undefined, 200, "web");
  await send({ agentLimit: 100 }, 403, "portal", "https://otro.invalid");
  await send({ agentTeams: Array(8).fill("QA") }, 400);
  assert.deepEqual(await send(), base);
  const teams = Array(95).fill("界".repeat(18));
  const large = await send({
    agentLimit: 100,
    agentTeams: teams,
    agents: [{ desk: 100, name: "Luz" }],
  });
  assert.equal(large.agents[99].name, "Luz");
  const changed = await send({
    theme: "sun",
    agents: [{ desk: 100, look: 4 }],
  });
  assert.equal(changed.agentLimit, 100);
  assert.deepEqual(changed.agentTeams, teams);
  assert.deepEqual(changed.agents[99], { ...large.agents[99], look: 4 });
  for (const patch of [
    { agentLimit: 99 },
    { agentTeams: teams.slice(1) },
    { agentTeams: ["Cambio", ...teams.slice(1)] },
    { agentTeams: ["QA".repeat(9000)] },
    { agents: [{ desk: 101, name: "Mar" }] },
  ])
    await send({ name: "Descartar", ...patch }, 400);
  assert.deepEqual(await send(), changed);
  assert.deepEqual(await send(undefined, 200, "web"), web);
  await send(
    { agentLimit: 12, agents: [{ desk: 6, name: "Mar" }] },
    400,
    "web",
  );
  assert.deepEqual(await send(undefined, 200, "web"), web);
});

test("la etiqueta de equipo normalizada respeta las 18 unidades UTF-16 del plano", () => {
  const seed = randomUUID();
  const team = "🌙".repeat(9);
  const plan = createOfficePlan("norte", "portal", seed, {
    agentTeams: [" " + team + " "],
  });
  assert.equal(plan.agentTeams[0], team);
  assert.throws(() =>
    createOfficePlan("norte", "portal", seed, { agentTeams: [team + "a"] }),
  );
});

test("el nombre de un puesto no supera las 18 unidades UTF-16 que admite el editor", () => {
  const seed = randomUUID();
  const make = (name) =>
    createOfficePlan("norte", "portal", seed, {
      agentTeams: ["QA"],
      agents: [{ desk: 6, name }],
    });
  const label = "🌙".repeat(9);
  assert.equal(make(" " + label + " ").agents[5].name, label);
  assert.throws(() => make(label + "a"));
});

test("una ampliación con «Agente 6» ya asignado permite seguir guardando desde el editor", async () => {
  const { changeSet } = await import("../src/view/editor.mjs");
  const seed = randomUUID();
  const agents = [
    { desk: 1, name: "Agente 6" },
    { desk: 3, name: "AGENTE 6 (2)" },
  ];
  const plan = (agentTeams) =>
    createOfficePlan("norte", "portal", seed, {
      theme: "sea",
      agentLimit: 100,
      agents,
      agentTeams,
    });
  const base = plan([]);
  const first = plan(["Web"]);
  assert.deepEqual(first.agents.slice(0, 5), base.agents);
  assert.deepEqual(changeSet(first, { ...first, theme: "sun" }), {
    theme: "sun",
  });
  const full = plan(Array(95).fill("Web"));
  assert.deepEqual(full.agents.slice(0, 6), first.agents);
  assert.equal(full.agents[6].name, "Agente 7");
  assert.deepEqual(changeSet(full, { ...full, theme: "iris" }), {
    theme: "iris",
  });
  assert.deepEqual(plan(full.agentTeams), full);
});

test("los nombres de reserva respetan las equivalencias del editor y las personalizaciones del anexo", async () => {
  const { changeSet } = await import("../src/view/editor.mjs");
  const seed = randomUUID();
  const agents = [
    { desk: 2, name: "ＡgEnTe  ７" },
    { desk: 6, name: "Agente 8" },
    { desk: 10, name: "Agente 9" },
  ];
  const plan = createOfficePlan("norte", "portal", seed, {
    agentTeams: Array(5).fill("QA"),
    agents,
  });
  for (const { desk, name } of agents)
    assert.equal(plan.agents[desk - 1].name, name);
  const draft = { ...plan, theme: plan.theme === "sea" ? "iris" : "sea" };
  assert.equal(changeSet(plan, draft).theme, draft.theme);
});
