import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createOfficePlan, renderOfficePlan } from "../src/floor-plan.ts";
import { officeLayout } from "../src/view/site.mjs";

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

test("el SVG de un plano v1 reserva doce plazas, con vacantes accesibles y sin personas ficticias", () => {
  const plan = createOfficePlan("norte", "portal", randomUUID(), {
    name: "I+D & QA",
  });
  const original = structuredClone(plan);
  const svg = renderOfficePlan(plan);
  const legacy = structuredClone(plan);
  delete legacy.agentLimit;
  delete legacy.agentTeams;
  assert.equal(renderOfficePlan(legacy), svg);
  assert.deepEqual(plan, original);
  assert.equal(plan.agents.length, 5);
  assert.match(svg, /<title id="office">I\+D &amp; QA<\/title>/);
  assert.match(
    svg,
    /role="img" aria-labelledby="office" aria-describedby="summary"/,
  );
  assert.match(
    svg,
    /<desc id="summary">Aforo de 12 puestos\. 5 ocupados y 7 libres\. 2 salas de reuniones\./,
  );
  assert.match(svg, />7 estancias · 12 puestos</);
  assert.match(svg, /data-room="hr"/);
  assert.match(svg, /<title>Despacho de RRHH/);
  assert.match(svg, />RRHH<\/text>/);
  assert.match(svg, />5 ocupados · 7 libres</);
  assert.equal(svg.match(/>Libre<\/text>/g)?.length, 7);
  for (let desk = 6; desk <= 12; desk++) {
    assert.ok(svg.includes("<title>Puesto " + desk + " libre</title>"));
  }
  assert.doesNotMatch(svg, /Agente \d|<script|<foreignObject|href=|onload=/i);
  assert.throws(() => renderOfficePlan({ ...plan, agentLimit: 101 }));
});

function geometry(svg, kind) {
  const pattern = new RegExp(
    "<g data-" +
      kind +
      '="([^"]+)" transform="translate\\(([-.\\d]+) ([-.\\d]+)\\)"',
    "g",
  );
  return Array.from(svg.matchAll(pattern), ([, id, x, y]) => [
    id,
    Number(x),
    Number(y),
  ]);
}

test("el plano imprimible representa y cuenta sillas y asientos comunes aparte de los puestos", () => {
  const counts = [];
  for (const limit of [12, 25, 19]) {
    const plan = createOfficePlan(
      "norte",
      "portal",
      "f85302e7-662c-4c5a-8fd3-412fc8cd25b5",
      { agentLimit: limit },
    );
    const svg = renderOfficePlan(plan);
    const seats = Array.from(svg.matchAll(/data-chairs="(\d+)"/g), (found) =>
      Number(found[1]),
    );
    const rest = Array.from(svg.matchAll(/data-lounge="(\d+)"/g), (found) =>
      Number(found[1]),
    );
    assert.equal(seats.length, Math.ceil(limit / 6));
    assert.equal(rest.length, Math.ceil(limit / 12));
    assert.equal((svg.match(/data-desk=/g) ?? []).length, limit);
    assert.equal(
      (svg.match(/data-chair=/g) ?? []).length,
      seats.reduce((a, b) => a + b, 0),
    );
    counts.push([Math.max(...seats), Math.max(...rest)]);
  }
  assert.ok(counts[1][0] > counts[0][0]);
  assert.ok(counts[2][1] > counts[0][1]);
});

test("el SVG comparte todas las salas, pasillos y puestos de la planta 3D con cualquier aforo", () => {
  const seed = randomUUID();
  // Al escribir las coordenadas el SVG representa -0 y 0 de forma idéntica.
  const px = (value) => Number((64 * value).toFixed(3)) || 0;
  let lastWidth = 0,
    lastHeight = 0;
  for (let limit = 5; limit <= 100; limit++) {
    const plan = createOfficePlan("norte", "portal", seed, {
      agentLimit: limit,
    });
    const site = officeLayout(plan.id, limit);
    const svg = renderOfficePlan(plan);
    const bounds = svg.match(/viewBox="0 0 ([.\d]+) ([.\d]+)"/);
    const width = Number(bounds[1]),
      height = Number(bounds[2]);
    assert.ok(width > lastWidth && height > lastHeight);
    lastWidth = width;
    lastHeight = height;
    assert.deepEqual(
      geometry(svg, "room"),
      site.rooms.map((r) => [
        r.id,
        px(r.x - r.w / 2 - site.left),
        px(r.z - r.d / 2 - site.back),
      ]),
    );
    assert.deepEqual(
      geometry(svg, "desk"),
      site.seats.map((s) => [
        String(s.desk),
        px(s.x - site.left),
        px(s.z - site.back),
      ]),
    );
    const rest = Math.ceil(limit / 12);
    assert.equal((svg.match(/data-room="break(?:-\d+)?"/g) ?? []).length, rest);
    const label = rest + (rest === 1 ? " sala" : " salas") + " de descanso";
    assert.ok(svg.match(/<desc id="summary">(.+?)<\/desc>/)[1].includes(label));
    assert.ok(svg.slice(svg.indexOf("</desc>")).includes(label));
    assert.equal((svg.match(/data-aisle=/g) ?? []).length, site.aisles.length);
    assert.equal((svg.match(/>Libre<\/text>/g) ?? []).length, limit - 5);
    assert.ok(
      svg.includes(
        site.meetings === 1
          ? "1 sala de reuniones"
          : site.meetings + " salas de reuniones",
      ),
    );
    for (const room of site.rooms)
      assert.ok(svg.includes(">" + room.label + "</text>"));
    assert.doesNotMatch(
      svg,
      /Ampliación de equipos|annex|NaN|Infinity|undefined/,
    );
    assert.ok(!svg.includes(seed) && !svg.includes(plan.id));
    assert.ok(plan.agents.every((p) => !svg.includes(p.id)));
  }
});

test("ocupar, renombrar o recargar no cambia la superficie ni la posición de las plazas", () => {
  const seed = randomUUID();
  for (const limit of [5, 6, 12, 15, 19, 54, 55, 100]) {
    const plan = createOfficePlan("norte", "portal", seed, {
      agentLimit: limit,
    });
    const empty = renderOfficePlan(plan);
    const full = renderOfficePlan(
      createOfficePlan("norte", "portal", seed, {
        agentLimit: limit,
        agentTeams: Array(limit - 5).fill("<QA>&"),
        agents: [{ desk: limit, name: "A & B" }],
      }),
    );
    assert.equal(
      empty.match(/viewBox="[^"]+"/)[0],
      full.match(/viewBox="[^"]+"/)[0],
    );
    assert.deepEqual(geometry(full, "desk"), geometry(empty, "desk"));
    assert.deepEqual(geometry(full, "room"), geometry(empty, "room"));
    assert.ok(full.includes(limit + " ocupados · 0 libres"));
    assert.ok(full.includes("A &amp; B"));
    assert.doesNotMatch(full, /<QA>|>Libre</);
    assert.equal(full.split("&lt;QA&gt;&amp;").length - 1, (limit - 5) * 3);
    if (limit === 6) assert.match(empty, />5 ocupados · 1 libre</);
    // El API v1 conserva sus coordenadas históricas, que no gobiernan el SVG.
    const oldGeometry = {
      ...plan,
      rooms: [],
      width: 0,
      height: 0,
      entrance: { x: 1, y: 0 },
      agents: plan.agents.map((a) => ({ ...a, x: 0, y: 0, roomId: "otra" })),
    };
    assert.equal(renderOfficePlan(oldGeometry), empty);
  }
  const first = createOfficePlan("norte", "portal", seed);
  const other = createOfficePlan("norte", "web", seed);
  assert.notDeepEqual(
    geometry(renderOfficePlan(first), "room"),
    geometry(renderOfficePlan(other), "room"),
  );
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

test("el SVG rechaza números de puesto ambiguos, repetidos o fuera de aforo", () => {
  const plan = createOfficePlan("norte", "portal", randomUUID());
  for (const desk of ["1", 1.5, 2, 0, 13]) {
    const invalid = structuredClone(plan);
    invalid.agents[0].desk = desk;
    assert.throws(() => renderOfficePlan(invalid), /INVALID_DESK/);
  }
});
