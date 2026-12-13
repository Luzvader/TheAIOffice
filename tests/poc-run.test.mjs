import test from "node:test";
import assert from "node:assert/strict";
import { officeRun } from "../examples/office-run.mjs";
import { story } from "../examples/poc.mjs";

const timeline = () => import("../src/view/poc-timeline.mjs");
function example(id = "dev") {
  const steps = [1, 2, 3, 4, 3, 4, 5].map((frame, i) => ({
    label: "Fase " + i,
    frame,
    title: "Tarea " + i,
    actor: (i % 5) + 1,
    action: "Comprobación",
    artifact: "Acta " + i,
    rows: [["Cuenta", String(i)]],
    ...(i === 3 && {
      gate: {
        question: "¿Lo repetimos?",
        approve: "Repetir",
        reason: "Revisar el total",
      },
    }),
  }));
  return {
    id,
    status: "done",
    summary: "Correo opcional",
    outcome: "Versión corregida",
    steps,
  };
}

test("el ensayo de corrección y reintento solo modifica la tarea afectada y no altera otros recorridos", () => {
  const { frames, revisions } = story();
  assert.deepEqual(Object.keys(revisions).sort(), [
    "dev",
    "finance",
    "sysadmin",
  ]);
  for (const [id, index] of [
    ["dev", 2],
    ["finance", 2],
    ["sysadmin", 3],
  ]) {
    const r = revisions[id];
    assert.deepEqual(Object.keys(r).sort(), [
      "accepted",
      "decision",
      "review",
      "working",
    ]);
    assert.equal(r.decision[index].state, "planned");
    assert.equal(
      r.decision[index].version,
      frames[3][index].version + (id === "sysadmin" ? 1 : 2),
    );
    for (const [phase, frame] of [
      ["working", 3],
      ["review", 4],
      ["accepted", 5],
    ]) {
      const current = r[phase];
      assert.deepEqual(
        current.map((d) => d.state),
        frames[frame].map((d) => d.state),
      );
      assert.ok(current[index].version > frames[frame][index].version);
      for (const [i, desk] of current.entries()) {
        assert.deepEqual(Object.keys(desk).sort(), [
          "desk",
          "role",
          "state",
          "version",
        ]);
        if (i !== index) assert.deepEqual(desk, frames[frame][i]);
      }
    }
  }
  assert.deepEqual(story().revisions, revisions);
});

test("el motor impide repetir fuera de la ejecución y rechaza tareas o acciones ajenas", () => {
  const run = officeRun();
  assert.throws(() => run.rework("design", "correct"), /INVALID_STEP/);
  for (const action of ["meet", "assign", "work"]) run.advance(action);
  const before = run.snapshot();
  for (const args of [
    ["plan", "fail"],
    ["qa", "accept"],
    ["missing", "correct"],
  ]) {
    assert.throws(() => run.rework(...args), /INVALID_STEP/);
    assert.deepEqual(run.snapshot(), before);
  }
  assert.equal(run.rework("design", "correct")[2].state, "planned");
  assert.throws(() => run.rework("design", "correct"), /INVALID_STEP/);
  run.advance("review");
  run.advance("finish");
  assert.ok(run.snapshot().every(({ state }) => state === "accepted"));
});

test("la oficina avanza sola, espera una decisión explícita y solo permite visitar etapas alcanzadas", async () => {
  const { projectRun } = await timeline();
  const project = projectRun(example(), false);
  assert.equal(project.index, 0);
  assert.equal(project.auto, true);
  assert.equal(project.seek(4), false);
  project.tick(1);
  assert.equal(project.index, 0);
  project.togglePause();
  project.tick(100);
  assert.equal(project.index, 0);
  project.togglePause();
  for (const n of [1, 2, 3]) {
    assert.equal(project.tick(100), true);
    assert.equal(project.index, n);
    assert.equal(project.furthest, n);
  }
  assert.equal(project.waiting, true);
  assert.equal(project.auto, false);
  assert.equal(project.approved, false);
  assert.equal(project.next(), false);
  assert.equal(project.seek(4), false);
  project.toggleAuto();
  project.tick(150);
  assert.equal(project.index, 3);
  assert.equal(project.approve(), true);
  assert.equal(project.approve(), false);
  assert.equal(project.approved, true);
  assert.equal(project.index, 4);
  assert.equal(project.auto, true);
  project.tick(100);
  project.tick(100);
  assert.equal(project.complete, true);
  assert.equal(project.auto, false);
  assert.equal(project.next(), false);
  assert.equal(project.seek(3), true);
  assert.equal(project.waiting, false);
  assert.equal(project.furthest, 6);
  assert.equal(project.next(), true);
  assert.equal(project.index, 4);
  assert.equal(project.seek(-1), false);
  assert.equal(project.seek(NaN), false);
  assert.equal(project.seek(6), true);
  project.toggleAuto();
  assert.equal(project.index, 6);
  assert.equal(project.complete, true);
});

test("el usuario puede controlar cada turno con movimiento reducido y volver al modo automático", async () => {
  const { projectRun } = await timeline();
  const p = projectRun(example(), true);
  assert.equal(p.paused, true);
  assert.equal(p.auto, false);
  assert.equal(p.approve(), false);
  p.togglePause();
  p.tick(100);
  assert.equal(p.index, 0);
  p.next();
  p.next();
  p.next();
  p.tick(100);
  assert.equal(p.index, 3);
  p.approve();
  assert.equal(p.auto, false);
  p.toggleAuto();
  assert.equal(p.auto, true);
  p.motion(true);
  assert.equal(p.auto, false);
  assert.equal(p.paused, true);
  p.tick(100);
  assert.equal(p.index, 4);
  p.motion(false);
  p.toggleAuto();
  p.tick(100);
  assert.equal(p.index, 5);
  p.manual();
  assert.equal(p.auto, false);
  assert.equal(p.seek(0), true);
  assert.equal(p.seek(3), true);
  p.toggleAuto();
  p.tick(100);
  assert.equal(p.index, 4);
});

test("la proyección sigue el primer intento, la devolución, la nueva versión y el cierre", async () => {
  const { projectRun } = await timeline();
  const data = story();
  for (const id of ["dev", "sysadmin", "finance", "soc"]) {
    const p = projectRun(example(id), true);
    const frames = data.frames;
    const r = data.revisions[id];
    for (const frame of [1, 2, 3]) {
      assert.equal(p.snapshot(data), frames[frame]);
      p.next();
    }
    assert.equal(p.snapshot(data), r?.decision ?? frames[4]);
    p.approve();
    assert.equal(p.snapshot(data), r?.working ?? frames[3]);
    p.next();
    assert.equal(p.snapshot(data), r?.review ?? frames[4]);
    p.next();
    assert.equal(p.snapshot(data), r?.accepted ?? frames[5]);
    p.seek(3);
    assert.equal(p.snapshot(data), r?.decision ?? frames[4]);
    p.seek(2);
    assert.equal(p.snapshot(data), frames[3]);
  }
});

test("el acta recoge el requisito, quién intervino y las evidencias alcanzadas sin incluir el prompt", async () => {
  const { projectRun, projectReport } = await timeline();
  const plan = example();
  plan.prompt = "Detalle privado";
  const p = projectRun(plan, true);
  const report = () => projectReport(p, ({ actor }) => "Agente " + actor);
  assert.match(report(), /Correo opcional/);
  assert.match(report(), /Acta 0/);
  assert.doesNotMatch(report(), /Tarea 1|Detalle privado|Versión corregida/);
  p.next();
  p.next();
  p.next();
  assert.match(report(), /¿Lo repetimos\?/);
  assert.doesNotMatch(report(), /Acta 4/);
  p.approve();
  p.next();
  p.next();
  assert.match(report(), /Versión corregida/);
  assert.match(report(), /Agente 2/);
  assert.match(report(), /Cuenta.*6/);
  assert.doesNotMatch(report(), /Detalle privado/);
  p.seek(1);
  assert.match(report(), /Acta 6/);
});
