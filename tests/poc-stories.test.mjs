import test from "node:test";
import assert from "node:assert/strict";
import { cases } from "../src/view/poc-cases.mjs";

const ids = ["sysadmin", "soc", "finance", "personal", "web", "consulting"];
const rooms = ["all", "ceo", "sun", "moon", "desks", "break"];
const slug = /^[a-z][a-z0-9-]*$/;

function assertText(value) {
  assert.equal(typeof value, "string");
  assert.ok(value.trim().length > 0);
}

function step(caseId, stepId) {
  const match = cases
    .find(({ id }) => id === caseId)
    ?.steps.find(({ id }) => id === stepId);
  assert.ok(match, `Falta el paso ${stepId} en ${caseId}`);
  return match;
}

function numbers(row) {
  return row[1]
    .match(/\d[\d.\u00a0\u202f]*/g)
    .map((value) => Number(value.replace(/[.\u00a0\u202f]/g, "")));
}

test("el catálogo conserva el orden de los recorridos", () => {
  assert.deepEqual(
    cases.map(({ id }) => id),
    ids,
  );
});

for (const caseId of ids) {
  test(`${caseId} ofrece un recorrido completo con cinco puestos y resultados por paso`, () => {
    const story = cases.find(({ id }) => id === caseId);
    assert.deepEqual(Object.keys(story).sort(), [
      "id",
      "label",
      "roles",
      "steps",
      "title",
    ]);
    assertText(story.label);
    assertText(story.title);
    assert.equal(story.roles.length, 5);
    assert.equal(new Set(story.roles).size, 5);
    assert.match(story.roles[0], /^Dirección\b/u);
    story.roles.forEach(assertText);
    assert.ok(story.steps.length >= 4 && story.steps.length <= 6);
    assert.equal(story.steps[0].frame, 0);
    assert.equal(story.steps.at(-1).frame, 5);
    assert.equal(
      new Set(story.steps.map(({ id }) => id)).size,
      story.steps.length,
    );
    let previousFrame = -1;
    for (const entry of story.steps) {
      assert.deepEqual(Object.keys(entry).sort(), [
        "example",
        "frame",
        "id",
        "label",
        "room",
        "rows",
        "text",
        "title",
      ]);
      assert.match(entry.id, slug);
      [entry.label, entry.title, entry.text, entry.example].forEach(assertText);
      assert.ok(
        Number.isInteger(entry.frame) &&
          entry.frame > previousFrame &&
          entry.frame <= 5,
      );
      previousFrame = entry.frame;
      assert.ok(rooms.includes(entry.room));
      assert.ok(entry.rows.length >= 2 && entry.rows.length <= 4);
      for (const row of entry.rows) {
        assert.ok(Array.isArray(row));
        assert.equal(row.length, 2);
        row.forEach(assertText);
      }
    }
  });
}

test("el ensayo de recuperación contrasta objetivos y medidas antes de cerrar", () => {
  assert.match(step("sysadmin", "prepare").text, /mantenimiento/);
  const rehearsal = step("sysadmin", "verify");
  const [objectiveTime, measuredTime] = numbers(rehearsal.rows[0]);
  const [objectiveLoss, measuredLoss] = numbers(rehearsal.rows[1]);
  const [restored, expected] = numbers(rehearsal.rows[2]);
  assert.ok(measuredTime <= objectiveTime);
  assert.ok(measuredLoss <= objectiveLoss);
  assert.equal(restored, expected);
  assert.match(step("sysadmin", "close").text, /acta/);
});

test("el SOC concilia los eventos sintéticos y entrega la alerta al analista", () => {
  const intake = step("soc", "intake");
  assert.match(intake.text, /da de alta|incorpora/);
  assert.match(intake.text, /recepción de los 12|recibe los 12/);
  const [events] = numbers(intake.rows[0]);
  const [routine, expected, escalated] = step("soc", "classify").rows.map(
    ([key, value]) => Number(value),
  );
  assert.equal(events, routine + expected + escalated);
  const handoff = step("soc", "handoff");
  assert.equal(numbers(handoff.rows[0])[0], escalated);
  assert.match(handoff.text, /analista/);
  assert.ok(step("soc", "classify").frame < handoff.frame);
});

test("el informe de cartera cuadra las posiciones y la variación del periodo", () => {
  const [previous, ...positions] = step("finance", "intake").rows.map(
    (row) => numbers(row)[0],
  );
  const [total, variation, ...weights] = step("finance", "value").rows;
  const [current] = numbers(total);
  assert.equal(
    current,
    positions.reduce((sum, amount) => sum + amount, 0),
  );
  assert.equal(numbers(variation)[0], current - previous);
  assert.equal(numbers(weights[0])[0], (positions[0] / current) * 100);
  assert.equal(step("finance", "close").rows[0][1], total[1]);
});

test("el presupuesto doméstico concilia gastos, saldo y diferencia con el plan", () => {
  const [income, plan] = step("personal", "intake").rows.map(
    (row) => numbers(row)[0],
  );
  const expenses = step("personal", "group").rows.map((row) => numbers(row)[0]);
  const [spent, balance, variance] = step("personal", "balance").rows.map(
    (row) => numbers(row)[0],
  );
  assert.equal(
    spent,
    expenses.reduce((sum, amount) => sum + amount, 0),
  );
  assert.equal(balance, income - spent);
  assert.equal(variance, plan - spent);
  assert.equal(
    step("personal", "close").rows[0][1],
    step("personal", "balance").rows[1][1],
  );
});

test("la agencia genera la vista previa en el fotograma previsto y llega a la aceptación", () => {
  const preview = step("web", "preview");
  assert.equal(preview.frame, 3);
  assert.ok(step("web", "brief").frame < preview.frame);
  assert.ok(preview.frame < step("web", "review").frame);
  assert.ok(step("web", "review").frame < step("web", "accept").frame);
});

test("la consultora reúne los cuatro entregables del encargo y concilia el presupuesto", () => {
  const request = step("consulting", "dispatch");
  const tour = step("consulting", "floors");
  assert.equal(tour.frame, 2);
  assert.equal(tour.room, "ceo");
  const deliverables = step("consulting", "work");
  assert.equal(deliverables.frame, 3);
  assert.deepEqual(
    deliverables.rows.map(([office]) => office),
    ["Desarrollo", "Sistemas", "SOC", "Finanzas"],
  );
  assert.deepEqual(tour.rows, deliverables.rows);
  const review = step("consulting", "review");
  for (const [, deliverable] of deliverables.rows) {
    assert.ok(
      review.rows.some(([, references]) => references.includes(deliverable)),
    );
  }
  const [budget] = numbers(request.rows[1]);
  const [total, balance, breakdown] = step("consulting", "close").rows;
  const [cost] = numbers(total);
  const [remaining] = numbers(balance);
  const officeCosts = numbers(breakdown);
  assert.equal(officeCosts.length, deliverables.rows.length);
  assert.equal(
    cost,
    officeCosts.reduce((sum, amount) => sum + amount, 0),
  );
  assert.equal(cost + remaining, budget);
});
test("el guion web revisa el contenido que realmente muestra la portada fija", () => {
  const text = JSON.stringify(cases.find((c) => c.id === "web"));
  assert.doesNotMatch(text, /contacto|llamada a la acción/i);
  for (const id of ["intake", "brief", "review"]) {
    const stepText = JSON.stringify(step("web", id));
    assert.match(stepText, /hornada/i);
    assert.doesNotMatch(stepText, /arquitectura|Casa Patio/i);
  }
});

test("cada sub-CEO recoge el encargo de Dirección y regresa a su planta", () => {
  const chapter = step("consulting", "floors");
  assert.doesNotMatch(chapter.title, /Dirección visita/);
  assert.match(chapter.text, /sub-CEO/i);
  assert.match(chapter.text, /elige|selecciona/i);
  assert.match(chapter.text, /regresa|vuelve/i);
});
