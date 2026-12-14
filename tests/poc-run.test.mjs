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
    ["finance", 1],
    ["sysadmin", 2],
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

// Mount the live panel with a synthetic project and actual IDs from the page.
async function panel() {
  const { mountProject } = await import("../src/view/poc-run.mjs");
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(
    new URL("../src/view/poc.html", import.meta.url),
    "utf8",
  );
  const node = () => ({
    value: "",
    textContent: "",
    hidden: false,
    children: [],
    dataset: {},
    setAttribute(name, value) {
      this[name] = value;
    },
    removeAttribute(name) {
      delete this[name];
    },
    append(...children) {
      this.children.push(...children);
    },
    replaceChildren(...children) {
      this.children = children;
    },
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
    },
    focus() {
      doc.activeElement = this;
    },
    scrollIntoView() {},
    contains(target) {
      return (
        this === target ||
        this.children.some((child) => child.contains?.(target))
      );
    },
  });
  const nodes = new Map(
    Array.from(html.matchAll(/\bid="([^"]+)"/g), ([, id]) => [id, node()]),
  );
  const get = (id) => {
    assert.ok(nodes.has(id), id);
    return nodes.get(id);
  };
  const doc = { getElementById: get, createElement: node };
  const outgoing = [],
    downloads = [],
    changes = [];
  let block = false;
  const controller = mountProject({
    document: doc,
    reduced: () => false,
    briefFor: () => ({
      title: "Portal",
      feature: "Revisión",
      lesson: "Examinar el trabajo",
      prompt: "Prueba A",
      alternative: "Prueba B",
      change: "Otro requisito",
      hint: "Elige A o B",
    }),
    planProject(id, prompt) {
      if (!prompt.trim()) return { error: "Falta el encargo" };
      const plan = example(id);
      plan.summary = prompt.endsWith("B") ? "Alternativa" : "Inicial";
      plan.outcome = plan.summary + " verificada";
      if (id === "web")
        plan.steps.at(-1).preview = {
          type: "site",
          variant: "studio",
          version: 2,
        };
      return plan;
    },
    showScene(run) {
      changes.push(run?.index ?? "draft");
    },
    showPreview(preview) {
      changes.push(preview?.type ?? "office");
    },
    async sendDraft(destination, data) {
      if (block) throw Error("NOT_READY");
      outgoing.push([destination, data]);
      return true;
    },
    siteDocument: (v) => "<html>" + v + "</html>",
    download: (...args) => downloads.push(args),
  });
  const choose = (id = "dev", draft) =>
    controller.select(
      {
        id,
        label: id,
        roles: ["Dirección", "Gestión", "Diseño", "Pruebas", "Revisión"],
      },
      draft,
    );
  choose();
  return {
    controller,
    changes,
    choose,
    get,
    click: (id) => get(id).onclick(),
    downloads,
    outgoing,
    block: () => {
      block = true;
    },
  };
}
test("el prompt viene cargado, se valida mientras se escribe y la persona conserva el control del encargo", async () => {
  const { controller: ui, get, click, changes } = await panel();
  assert.equal(get("project-prompt").value, "Prueba A");
  assert.equal(get("project-check").textContent, "Inicial");
  click("change-prompt");
  assert.equal(get("project-check").textContent, "Alternativa");
  click("reset-prompt");
  get("project-prompt").value = " ";
  get("project-prompt").oninput();
  assert.equal(get("begin-project").disabled, true);
  click("begin-project");
  assert.equal(ui.run, null);
  get("project-prompt").value = "Prueba A";
  get("project-prompt").oninput();
  assert.equal(get("begin-project").disabled, false);
  click("begin-project");
  assert.equal(get("project-draft").hidden, true);
  assert.equal(get("project-work").hidden, false);
  assert.equal(changes.at(-1), 0);
  assert.equal(get("run-rail").children.length, 7);
  assert.equal(get("run-title").textContent, "Tarea 0");
  assert.equal(get("run-rows").children.length, 1);
  assert.equal(get("run-next").hidden, false);
  click("run-next");
  click("run-back");
  assert.equal(ui.run.index, 0);
  ui.command("next");
  ui.command("next");
  ui.command("next");
  assert.equal(get("run-gate").hidden, false);
  assert.equal(get("run-next").hidden, true);
  ui.command("next");
  ui.command("last");
  assert.equal(ui.run.waiting, true);
  assert.equal(get("run-approve").textContent, "Repetir");
  click("run-approve");
  click("run-next");
  click("run-next");
  assert.equal(get("run-result").hidden, false);
  assert.equal(get("run-outcome").textContent, "Inicial verificada");
  click("run-history");
  assert.equal(get("run-record").open, true);
  assert.ok(get("record-content").textContent.includes("Acta 6"));
  click("record-close");
  assert.equal(get("run-record").open, false);
  click("run-edit");
  assert.equal(get("project-prompt").value, "Prueba A");
  assert.equal(get("project-work").hidden, true);
  click("change-prompt");
  click("begin-project");
  ui.command("next");
  ui.command("next");
  ui.command("next");
  click("run-approve");
  click("run-next");
  click("run-next");
  assert.equal(get("run-outcome").textContent, "Alternativa verificada");
  assert.match(get("run-previous").textContent, /Inicial verificada/);
});

test("el resultado web llega a la descarga tras la decisión y el traspaso entre pestañas es expreso", async () => {
  const {
    controller: ui,
    get,
    click,
    downloads,
    choose,
    outgoing,
    block,
  } = await panel();
  choose("web", "Prueba B");
  assert.equal(get("project-prompt").value, "Prueba B");
  assert.equal(outgoing.length, 0);
  await click("send-prompt");
  assert.match(get("transfer-status").textContent, /recibió el texto/i);
  assert.doesNotMatch(get("transfer-status").textContent, /borrador abierto/i);
  assert.deepEqual(outgoing, [
    ["assistant", { caseId: "web", prompt: "Prueba B" }],
  ]);
  block();
  await click("send-prompt");
  assert.match(get("transfer-status").textContent, /pestaña/);
  click("begin-project");
  click("save-site");
  click("save-report");
  assert.equal(downloads.length, 0);
  click("run-next");
  click("run-next");
  click("run-next");
  click("run-approve");
  click("run-next");
  click("run-next");
  assert.equal(get("save-site").hidden, false);
  click("save-site");
  click("save-report");
  assert.equal(downloads.length, 2);
  assert.ok(downloads[0].includes("<html>studio</html>"));
  assert.ok(downloads[1].some((v) => v.includes("Acta 6")));
  choose("soc");
  assert.equal(ui.run, null);
  assert.equal(get("project-prompt").value, "Prueba A");
  assert.equal(get("transfer-status").textContent, "");
  assert.equal(get("run-rail").hidden, true);
});

test("la recepción de un envío anterior no se atribuye al texto que se acaba de editar", async () => {
  const { get, click, outgoing } = await panel();
  const ack = click("send-prompt");
  get("project-prompt").value = "Prueba B";
  get("project-prompt").oninput();
  await ack;
  assert.equal(outgoing[0][1].prompt, "Prueba A");
  assert.equal(get("transfer-status").textContent, "");
  assert.equal(get("send-prompt").disabled, false);
});
test("el cambio de variante permite recuperar un encargo editado sin releer el prompt de ejemplo", async () => {
  const { get, click } = await panel();
  const value = "Mis instrucciones de ejemplo A";
  get("project-prompt").value = value;
  get("project-prompt").oninput();
  click("change-prompt");
  assert.equal(get("project-prompt").value, "Prueba B");
  assert.match(get("change-label").textContent, /mi prompt/i);
  click("change-prompt");
  assert.equal(get("project-prompt").value, value);
});
test("cada planta tiene responsables identificables en escena y al narrar el paso", async () => {
  const { projectTeam } = await import("../src/view/poc-run.mjs");
  const { briefFor, planProject } = await import("../src/view/poc-briefs.mjs");
  const { shot } = await import("../src/view/tour.mjs");
  const { cases } = await import("../src/view/poc-cases.mjs");
  const consulting = cases.find((s) => s.id === "consulting");
  const { steps } = planProject("consulting", briefFor("consulting").prompt);
  const names = new Set();
  const { frames } = story();
  for (const step of steps.filter((s) => s.floor !== undefined)) {
    const team = projectTeam(consulting, step);
    const person = shot(frames, step, 0, true, false, team).staff.find(
      (p) => p.id === step.actor,
    );
    assert.equal(person.name, team.names[step.actor - 1]);
    names.add(person.name);
  }
  assert.equal(names.size, 4);
});
test("el temporizador explica el avance y se detiene durante las decisiones", async () => {
  const { projectRun } = await timeline();
  const p = projectRun(example(), false);
  assert.equal(p.remaining, 9);
  p.tick(2.2);
  assert.equal(p.remaining, 7);
  p.togglePause();
  p.tick(100);
  assert.equal(p.remaining, null);
  p.togglePause();
  assert.equal(p.remaining, 7);
  p.tick(100);
  p.tick(100);
  p.tick(100);
  assert.equal(p.waiting, true);
  assert.equal(p.remaining, null);
  p.approve();
  assert.equal(p.remaining, 9);
});
test("el selector anuncia la función de cada caso y el enlace del asistente vuelve a la oficina", async () => {
  const { readFile } = await import("node:fs/promises");
  const html = await readFile(
    new URL("../src/view/poc.html", import.meta.url),
    "utf8",
  );
  for (const word of [
    "Reservas y CI/CD",
    "Bases de datos",
    "Incidentes",
    "Cartera de inversión",
    "Diseño y soporte",
    "Suboficinas",
  ])
    assert.ok(html.includes(word), word);
  assert.match(
    await readFile(
      new URL("../src/view/assistant.html", import.meta.url),
      "utf8",
    ),
    /Volver a la oficina/,
  );
});
