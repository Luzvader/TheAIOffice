import assert from "node:assert/strict";
import test from "node:test";

const web = ["Web", "Web", "QA", "Web"];
const settings = { agentLimit: 12, agentTeams: web };
const load = () => import("../src/capacity.ts");

test("el máximo de doce incluye la plantilla inicial y se elige por oficina", async () => {
  const { capacity, DEFAULT_AGENT_LIMIT, MAX_AGENT_LIMIT } = await load();
  assert.equal(DEFAULT_AGENT_LIMIT, 12);
  assert.equal(MAX_AGENT_LIMIT, 100);
  assert.deepEqual(capacity(5), { agentLimit: 12, agentTeams: [] });
  assert.deepEqual(capacity(8, { agentTeams: web }), settings);
  const five = capacity(5, { agentLimit: 5 });
  const elsewhere = capacity(8, {
    agentLimit: 100,
    agentTeams: Array(92).fill("Operaciones"),
  });
  assert.equal(elsewhere.agentTeams.length, 92);
  assert.deepEqual(five, { agentLimit: 5, agentTeams: [] });
  assert.deepEqual(capacity(1, { agentLimit: 1 }), {
    agentLimit: 1,
    agentTeams: [],
  });
  assert.throws(() => capacity(8, { agentTeams: [...web, "Web"] }), RangeError);
  assert.throws(() => capacity(8, { agentLimit: 7 }), RangeError);
  assert.throws(
    () => capacity(8, { agentLimit: 100, agentTeams: Array(93).fill("A") }),
    RangeError,
  );
});

test("los parches preservan los equipos y la identidad de cada plaza", async () => {
  const { capacity } = await load();
  const original = structuredClone(settings);
  const more = capacity(8, { agentLimit: 16 }, original);
  assert.deepEqual(more, { agentLimit: 16, agentTeams: web });
  const next = capacity(8, { agentTeams: [...web, "qa", "Sol"] }, more);
  assert.deepEqual(next, { agentLimit: 16, agentTeams: [...web, "QA", "Sol"] });
  assert.deepEqual(capacity(8, { theme: "sun" }, next), next);
  assert.deepEqual(
    capacity(8, { agentTeams: ["web", "web", "Qa", "web"] }, original),
    original,
  );
  assert.throws(
    () => capacity(8, { agentTeams: ["Web"] }, original),
    RangeError,
  );
  assert.throws(
    () => capacity(8, { agentTeams: web.toReversed() }, original),
    RangeError,
  );
  assert.throws(() => capacity(8, { agentLimit: 11 }, original), RangeError);
  assert.throws(
    () => capacity(8, { agentLimit: 14 }, { agentLimit: 6 }),
    RangeError,
  );
  more.agentTeams.splice(0, 1);
  assert.deepEqual(original, settings);
});

test("solo se admiten enteros y nombres válidos en las opciones de plantilla", async () => {
  const { capacity, agentLimit, agentTeams } = await load();
  assert.equal(agentLimit.parse(12), 12);
  assert.equal(agentTeams.safeParse(null).success, false);
  assert.equal(agentTeams.safeParse(Array(1000).fill("a")).success, false);
  assert.deepEqual(
    capacity(5, {
      agentTeams: [
        "  Ｓoporte ",
        "soporte",
        "  Soporte",
        "Café",
        "CAFE",
        "__proto__",
      ],
    }).agentTeams,
    ["Soporte", "Soporte", "Soporte", "Café", "CAFE", "__proto__"],
  );
  for (const val of [-1, 0, 101, 5.1, NaN, Infinity, "12", null, true]) {
    assert.equal(agentLimit.safeParse(val).success, false);
    assert.throws(() => capacity(5, { agentLimit: val }), RangeError);
    assert.throws(() => capacity(val), RangeError);
  }
  for (const name of [
    "",
    "  ",
    "x".repeat(19),
    "🌕".repeat(10),
    "\nQA",
    "A\tB",
    "x\u202e",
    "\ud800",
    "\ufffe",
    "\uffff",
    "\u2029X",
    "A\u2028B",
    null,
    {},
  ]) {
    assert.equal(agentTeams.safeParse([name]).success, false);
    assert.throws(() => capacity(5, { agentTeams: [name] }), RangeError);
  }
  for (const obj of [
    [],
    null,
    1,
    "",
    { agentTeams: null },
    { agentTeams: ["a", , "b"] },
  ])
    assert.throws(() => capacity(5, obj), RangeError);
});
