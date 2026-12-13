import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { player, shot, shortcut } from "../src/view/tour.mjs";
import { story } from "../examples/poc.mjs";

test("el selector ofrece seis recorridos y dos escenarios financieros independientes", async () => {
  const html = await readFile(
    new URL("../src/view/poc.html", import.meta.url),
    "utf8",
  );
  assert.match(html, /id="chooser"/);
  for (const id of [
    "dev",
    "sysadmin",
    "soc",
    "finance",
    "personal",
    "web",
    "consulting",
  ])
    assert.ok(html.includes('id="choose-' + id + '"'), id);
  assert.match(html, /aria-haspopup="dialog"/);
});

test("el último paso y los tiempos cambian con el recorrido y no se hereda el avance", () => {
  const short = [{ seconds: 4 }, { seconds: 8 }, {}];
  const p = player(false, short);
  p.toggleAuto();
  p.tick(4);
  assert.equal(p.index, 1);
  p.tick(8);
  assert.equal(p.index, 2);
  assert.equal(p.auto, false);
  p.go(12);
  assert.equal(p.index, 2);
  const next = player(true, [{}, {}]);
  assert.equal(next.index, 0);
  assert.ok(next.paused);
  assert.equal(next.auto, false);
});

test("los campos y selectores propios de un ejemplo conservan sus teclas", () => {
  for (const tagName of ["SELECT", "INPUT", "TEXTAREA"]) {
    for (const key of ["ArrowRight", "ArrowLeft", "Home", "End", " ", "Escape"])
      assert.equal(shortcut({ key, target: { tagName } }), undefined);
  }
  assert.equal(
    shortcut({ key: "Home", target: { isContentEditable: true } }),
    undefined,
  );
});

test("la oficina adapta el equipo y los muebles sin cambiar las tareas del motor", () => {
  const { frames } = story();
  const roles = ["Dirección", "Sistemas", "Copias", "Pruebas", "Revisión"];
  const chapter = { id: "check", room: "desks", frame: 3 };
  const adapted = shot(frames, chapter, 0, true, false, {
    roles,
    style: { wall: "#acd3cb" },
  });
  const base = shot(frames, chapter, 0, true, false);
  assert.deepEqual(
    adapted.staff.map((person) => person.title),
    roles,
  );
  assert.equal(adapted.style.wall, "#acd3cb");
  assert.notDeepEqual(
    base.staff.map((person) => person.title),
    roles,
  );
  assert.notEqual(base.style.wall, adapted.style.wall);
  for (const person of adapted.staff) {
    assert.equal(person.state, "running");
    assert.ok(["type", "check"].includes(adapted.sample(person).action));
  }
});
test("las comprobaciones de cada caso producen un resultado calculado o una decisión trazable", async () => {
  const { exercise } = await import("../src/view/poc-lab.mjs");
  const check = (id, option, expected) => {
    const choice = exercise(id).choices[option];
    assert.match(choice.result, expected);
    return choice.accepted;
  };
  assert.equal(check("sysadmin", 0, /119 de 120/), false);
  assert.equal(check("sysadmin", 1, /120 de 120/), true);
  assert.equal(check("soc", 0, /EV-12/), false);
  assert.equal(check("soc", 1, /revisión humana/), true);
  assert.equal(check("finance", 0, /20.000/), false);
  assert.equal(check("finance", 1, /24.000/), true);
  assert.equal(check("personal", 0, /540/), false);
  assert.equal(check("personal", 1, /560/), true);
});

test("cada planta de la consultora identifica a su visitante y a los profesionales del proyecto común", async () => {
  const { teamFor, departments } = await import("../src/view/poc-lab.mjs");
  const { frames } = story();
  const company = { id: "consulting" };
  const visit = { id: "floors", frame: 2, room: "ceo" };
  const work = { id: "work", frame: 3, room: "desks" };
  assert.deepEqual(
    departments.map((d) => d.name),
    ["Desarrollo", "Sistemas", "SOC", "Finanzas"],
  );
  for (const [floor, d] of departments.entries()) {
    const unit = teamFor(company, visit, { floor });
    assert.equal(unit.floor, d.name);
    const upper = shot(frames, visit, 0, false, false, unit);
    assert.equal(upper.upper, true);
    assert.ok(upper.staff.length > 1);
    assert.ok(upper.staff.some((p) => p.title === unit.roles[2]));
    const teamRoles = upper.staff.slice(1).map((p) => p.title);
    upper.stop("meeting");
    assert.ok(upper.staff.every((p) => !teamRoles.includes(p.title)));
    assert.equal(upper.staff[0].title, "Dirección");
    upper.stop("return");
    assert.deepEqual(
      upper.staff.slice(1).map((p) => p.title),
      teamRoles,
    );
    upper.stop("meeting");
    assert.equal(upper.staff.length, 6);
    assert.equal(upper.staff.filter((p) => p.id === 9).length, 1);
    const office = teamFor(company, work, { floor });
    assert.equal(office.location, d.name);
    assert.equal(office.roles.length, 5);
    assert.ok(d.result.length > 10);
  }
});

test("la cámara muestra el equipo presente aunque el guion sugiera una sala vacía", async () => {
  const { frames } = story();
  for (const [frame, where] of [
    [1, "ceo"],
    [2, "sun"],
    [3, "desks"],
    [4, "desks"],
    [5, "break"],
  ]) {
    const scene = shot(
      frames,
      { id: "example", frame, room: "moon" },
      0,
      true,
      false,
    );
    assert.equal(scene.room.id, where);
    assert.ok(scene.staff.some((p) => scene.sample(p).place === scene.room.id));
  }
});
