import assert from "node:assert/strict";
import test from "node:test";
import * as backend from "../src/capacity.ts";

const client = () => import("../src/view/staffing.mjs");
const ui = () => import("../src/view/staffing-ui.mjs");

test("la interfaz y la persistencia aceptan exactamente las mismas ampliaciones", async () => {
  const { capacity, DEFAULT_AGENT_LIMIT, MAX_AGENT_LIMIT } = await client();
  assert.equal(DEFAULT_AGENT_LIMIT, backend.DEFAULT_AGENT_LIMIT);
  assert.equal(MAX_AGENT_LIMIT, backend.MAX_AGENT_LIMIT);
  const check = (...args) => {
    const run = (fn) => {
      try {
        return fn(...args);
      } catch (e) {
        assert.ok(e instanceof RangeError);
        return e.message;
      }
    };
    assert.deepEqual(run(capacity), run(backend.capacity));
  };
  check(5);
  for (const base of [1, 5, 8, 12, 100]) {
    for (const agentLimit of [
      1,
      5,
      8,
      10,
      12,
      13,
      16,
      24,
      100,
      101,
      -1,
      0,
      6.7,
      true,
      null,
      "12",
      NaN,
      Infinity,
    ]) {
      check(base, { agentLimit });
      check(base, { agentLimit, agentTeams: ["QA", "qa", "Datos"] });
      check(base, { agentLimit }, { agentTeams: ["Web"] });
    }
  }
  for (const setting of [
    null,
    [],
    1,
    { agentTeams: 123 },
    { agentTeams: ["QA", , "Web"] },
    { agentTeams: Array(1000).fill("a") },
  ]) {
    check(5, setting);
    check(5, {}, setting);
  }
  for (const name of [
    "\nQA",
    "a\tb",
    "E\u200d",
    "\ufffe",
    "X\u2028",
    "a\u2029b",
    "\ud800",
    " ",
    "Á".repeat(18),
    "Á".repeat(19),
    "🌕".repeat(9),
    "🌕".repeat(10),
    "Ｗｅｂ",
    "web",
    "qa",
    "QA",
    "__proto__",
    null,
    2,
    {},
  ]) {
    check(5, { agentTeams: [name] });
    check(5, { agentTeams: [name, "QA"] }, { agentTeams: ["Web"] });
    check(
      5,
      { agentTeams: ["web", name, "qa", "ＱＡ"] },
      { agentTeams: ["Web"] },
    );
  }
  check(5, { agentTeams: [] }, { agentTeams: ["Web"] });
  check(5, { theme: "sun" }, { agentTeams: ["Web"], agentLimit: 15 });
  check(
    5,
    { agentTeams: ["web", "QA", "Datos"] },
    { agentTeams: ["Web", "Datos", "QA"] },
  );
});

test("cada alta agrupa su equipo y recibe puesto y aspecto estables sin ocupar el 9 del visitante", async () => {
  const { extraStaff } = await client();
  assert.deepEqual(extraStaff(5), []);
  const teams = ["Web", "Web", "QA", "web"];
  const people = extraStaff(8, { agentTeams: teams });
  assert.deepEqual(
    people.map(({ id, desk, group, role, title }) => [
      id,
      desk,
      group,
      role,
      title,
    ]),
    [
      [10, 9, 0, "leader", "Líder · Web"],
      [11, 10, 0, "specialist", "Equipo · Web"],
      [12, 11, 2, "leader", "Líder · QA"],
      [13, 12, 0, "specialist", "Equipo · Web"],
    ],
  );
  const full = extraStaff(8, {
    agentLimit: 100,
    agentTeams: [...teams, ...Array(88).fill("QA")],
  });
  assert.deepEqual(full.slice(0, 4), people);
  assert.equal(new Set(full.map((p) => p.id)).size, 92);
  for (const p of full) {
    assert.ok(p.look >= 1 && p.look <= 8 && Number.isInteger(p.color));
    assert.equal(p.name, "Agente " + p.desk);
    assert.equal(p.version, 1);
    assert.equal(p.state, "draft");
    assert.equal(p.team, teams[p.group]);
  }
  assert.throws(
    () => extraStaff(8, { agentTeams: [...teams, "Web"] }),
    RangeError,
  );
});

async function panel(options = {}) {
  const { mountStaffing } = await ui();
  const fields = {};
  const doc = {
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        ownerDocument: doc,
        children: [],
        dataset: {},
        append(...nodes) {
          this.children.push(...nodes);
        },
        replaceChildren(...nodes) {
          this.children = nodes;
        },
        setAttribute(name, val) {
          this[name] = val;
        },
        focus() {
          doc.activeElement = this;
        },
      };
    },
  };
  const host = doc.createElement("div");
  const calls = [];
  const unmount = mountStaffing(host, {
    base: 5,
    onChange: (next) => {
      calls.push(next);
    },
    ...options,
  });
  const track = (node) => {
    if (node.dataset?.staffing) fields[node.dataset.staffing] = node;
    node.children?.forEach(track);
  };
  track(host);
  return { host, fields, calls, unmount };
}

test("el panel hace altas sin reservas ficticias y conserva el límite al ampliar un equipo", async () => {
  const { fields: f, calls, unmount, host } = await panel();
  assert.match(f.count.textContent, /5.*12/);
  assert.ok(f.team.value);
  f.team.value = "Web";
  f.size.value = "3";
  await f.add.onclick();
  assert.deepEqual(calls[0], {
    agentLimit: 12,
    agentTeams: Array(3).fill("Web"),
  });
  assert.match(f.count.textContent, /8.*12/);
  f.team.value = "web";
  f.size.value = "5";
  await f.add.onclick();
  assert.match(f.status.textContent, /4/);
  assert.equal(calls.length, 1);
  f.size.value = "4";
  await f.add.onclick();
  assert.equal(calls.at(-1).agentTeams.length, 7);
  assert.equal(f.add.disabled, true);
  f.limit.value = "11";
  await f.save.onclick();
  assert.match(f.status.textContent, /12/);
  assert.equal(calls.length, 2);
  f.limit.value = "15";
  await f.save.onclick();
  assert.equal(f.add.disabled, false);
  assert.equal(calls[2].agentLimit, 15);
  assert.equal(calls[2].agentTeams.length, 7);
  f.team.value = "Sistemas";
  f.size.value = "1";
  await f.add.onclick();
  assert.match(f.count.textContent, /13.*15/);
  assert.equal(calls.at(-1).agentTeams.at(-1), "Sistemas");
  unmount();
  assert.equal(host.children.length, 0);
});

test("el panel rechaza datos inválidos y no presenta como válidas las operaciones denegadas", async () => {
  let count = 0;
  const { fields: f } = await panel({
    base: 8,
    settings: { agentLimit: 10, agentTeams: ["QA"] },
    onChange() {
      if (++count === 1) return false;
      throw Error("interno");
    },
  });
  for (const v of ["", "8", "101", "9.5", "x"]) {
    f.limit.value = v;
    await f.save.onclick();
  }
  f.limit.value = "10";
  for (const v of ["0", "-1", "1.1", "2", "x"]) {
    f.size.value = v;
    await f.add.onclick();
  }
  f.size.value = "1";
  f.team.value = " \u202e";
  await f.add.onclick();
  assert.equal(count, 0);
  f.team.value = "QA";
  await f.add.onclick();
  await f.add.onclick();
  assert.equal(count, 2);
  assert.match(f.count.textContent, /9.*10/);
  assert.doesNotMatch(f.status.textContent, /interno/);
  assert.match(f.status.textContent, /pudo|reintenta/i);
  assert.equal(f.add.disabled, false);
});

test("una ampliación en curso es única y el desmontaje no altera otra planta", async () => {
  const pending = Promise.withResolvers();
  let called = 0;
  const {
    fields: f,
    unmount,
    host,
  } = await panel({
    onChange() {
      called++;
      return pending.promise;
    },
  });
  const action = f.add.onclick();
  assert.equal(f.save.disabled, true);
  await f.add.onclick();
  await f.save.onclick();
  assert.equal(called, 1);
  unmount();
  host.replaceChildren("otra planta");
  pending.resolve();
  await action;
  unmount();
  assert.deepEqual(host.children, ["otra planta"]);
});

test("subir la capacidad conserva el equipo y las plazas que se están preparando", async () => {
  const { fields: f, calls } = await panel();
  f.team.value = "Calidad";
  f.size.value = "8";
  f.limit.value = "14";
  await f.add.onclick();
  assert.match(f.status.textContent, /Guarda/);
  assert.equal(calls.length, 0);
  await f.save.onclick();
  assert.equal(f.team.value, "Calidad");
  assert.equal(f.size.value, "8");
  await f.add.onclick();
  assert.equal(calls.at(-1).agentTeams.length, 8);
  assert.ok(calls.at(-1).agentTeams.every((t) => t === "Calidad"));
  assert.notEqual(f.team.value, "Calidad");
  const chip = f.groups.children[0];
  chip.onclick();
  assert.equal(f.team.value, "Calidad");
  assert.equal(f.size.value, "1");
});
test("un nombre más largo no se recorta al de otro equipo", async () => {
  const name = "A".repeat(18);
  const { fields: f, calls } = await panel({
    settings: { agentTeams: [name] },
  });
  assert.ok(!f.team.maxLength || f.team.maxLength < 0);
  f.team.value = name + "B";
  await f.add.onclick();
  assert.equal(calls.length, 0);
  assert.match(f.status.textContent, /18/);
  f.team.value = " " + name + " ";
  await f.add.onclick();
  assert.deepEqual(calls[0].agentTeams, Array(4).fill(name));
});

test("reintentar el máximo en una planta que se acaba de llenar conserva el borrador restaurado", async () => {
  const { fields: f, calls } = await panel({
    base: 8,
    settings: { agentLimit: 12, agentTeams: Array(4).fill("Web") },
  });
  assert.equal(f.add.disabled, true);
  f.team.value = "Soporte";
  f.size.value = "2";
  f.limit.value = "14";
  await f.save.onclick();
  assert.equal(f.team.value, "Soporte");
  assert.equal(f.size.value, "2");
  await f.add.onclick();
  assert.deepEqual(calls.at(-1).agentTeams.slice(-2), ["Soporte", "Soporte"]);
  assert.equal(f.add.disabled, true);
  f.limit.value = "16";
  await f.save.onclick();
  assert.equal(f.size.value, "2");
});

test("el panel anticipa los puestos y las salas sin mover la planta antes de guardar", async () => {
  const { fields: f, calls } = await panel();
  assert.match(
    f.layout.textContent,
    /12 puestos.*2 salas de reuniones.*1 sala de descanso/,
  );
  f.limit.value = "18";
  f.limit.oninput();
  assert.match(
    f.layout.textContent,
    /18 puestos.*3 salas de reuniones.*2 salas de descanso/,
  );
  assert.equal(f.meter.max, 12);
  assert.equal(calls.length, 0);
  f.limit.value = "4";
  f.limit.oninput();
  assert.match(f.layout.textContent, /5.*100/);
  f.limit.value = "6";
  f.limit.oninput();
  assert.match(f.layout.textContent, /6 puestos.*1 sala de reuniones/);
  await f.save.onclick();
  assert.equal(f.meter.max, 6);
  f.size.value = "1";
  await f.add.onclick();
  assert.match(f.layout.textContent, /6 puestos.*1 sala de reuniones/);
  assert.equal(f.meter.value, 6);
  assert.equal(f.add.disabled, true);
});
