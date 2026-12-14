import test from "node:test";
import assert from "node:assert/strict";
import { briefFor, planProject } from "../src/view/poc-briefs.mjs";

const ids = [
  "dev",
  "sysadmin",
  "soc",
  "finance",
  "personal",
  "web",
  "consulting",
];
const variants = {
  dev: "Desarrolla el alta de huéspedes para reservar un hotel desde el móvil. Usa correo opcional, conserva el nombre y simula el flujo CI/CD hasta producción.",
  sysadmin:
    "Actualiza las bases de datos de reservas en Windows Server. Valida 240 registros, aplica el parche, reinicia por turnos y mantén la vigilancia.",
  soc: "Investiga una alerta de TheHive con 12 eventos ficticios. Simula la contención, la limpieza y la prevención. Entrega un parte con referencia interna.",
  finance:
    "Simula la gestión de una cartera con 10.000 € en acciones, 8.000 € en bonos y 5.000 € en efectivo. Cierre previo de 23.000 €. Reacciona a cambios del mercado y audita el saldo.",
  personal:
    "Repite el presupuesto de mayo con un objetivo mensual de 1.450 €. Conserva los 2.100 € de ingresos y los gastos de 900 €, 440 € y 200 €.",
  web: "Recibe por chatbot el encargo de un estudio de arquitectura, Estudio Umbral. Presenta Casa Patio y simula la compra de estudioumbral.example, el despliegue y el soporte.",
  consulting:
    "Como CEO, coordina el portal de reservas de un hotel entre cuatro suboficinas. Revisa el piloto con un límite de 1.350 € y detén la entrega si se supera.",
};
const legacyPrompts = [
  "Planifica la mejora de un formulario de alta móvil. Si falta el correo, conserva el nombre y muestra un aviso. Incluye dos pruebas de aceptación.",
  "Organiza un ensayo de recuperación de un inventario ficticio de 120 registros. La copia es de las 08:55 y la parada comienza a las 09:00. Define qué comprobar antes de reabrir.",
  "Redacta el parte de un ejercicio defensivo con 12 eventos ficticios. Ocho son habituales y tres corresponden a mantenimiento. Deja EV-12 pendiente de revisión humana.",
  "Prepara una conciliación ficticia con 12.000 € en acciones, 8.000 € en bonos y 4.000 € en efectivo. Compara con el cierre previo de 23.000 €, sin recomendaciones.",
  "Comprueba el presupuesto mensual ficticio de un hogar con 2.100 € de ingresos y gastos de 900 €, 440 € y 200 €. Explica la diferencia frente a los 1.600 € previstos.",
  "Prepara el encargo de una portada para la panadería ficticia Miga de Alba. Destaca la masa madre y el pan recién hecho a las 08:00. Incluye una revisión para móvil.",
  "Reparte el piloto de un portal de incidencias entre Desarrollo, Sistemas, SOC y Finanzas. Define un resultado verificable por equipo y una revisión conjunta con un límite de 1.800 €.",
];
const limits = {
  title: 38,
  feature: 30,
  lesson: 90,
  prompt: 200,
};
const stepKeys = [
  "label",
  "title",
  "action",
  "actor",
  "frame",
  "artifact",
  "rows",
];

function text(value, limit) {
  assert.equal(typeof value, "string");
  assert.ok(value.trim().length && [...value].length <= limit, value);
  assert.doesNotMatch(value, /[<>]/);
}

function hasResult(id, prompt) {
  const plan = planProject(id, prompt);
  assert.equal(plan.error, undefined, plan.error);
  return plan;
}

function rejects(id, ...prompts) {
  for (const prompt of prompts) {
    const result = planProject(id, prompt);
    assert.deepEqual(Object.keys(result), ["error"], String(prompt));
    text(result.error, 200);
  }
}

function assertPlan(id, plan) {
  assert.deepEqual(Object.keys(plan).sort(), [
    "id",
    "outcome",
    "status",
    "steps",
    "summary",
  ]);
  assert.equal(plan.id, id);
  text(plan.summary, 95);
  text(plan.outcome, 100);
  assert.ok(["done", "hold"].includes(plan.status));
  assert.ok(
    plan.steps.length >= 5 &&
      plan.steps.length <= (id === "web" ? 12 : id === "consulting" ? 10 : 8),
  );
  assert.equal(plan.steps[0].frame, 1);
  assert.equal(plan.steps.at(-1).frame, plan.status === "done" ? 5 : 4);
  const gates = plan.steps.filter((step) => Object.hasOwn(step, "gate"));
  const guided = ["web", "consulting"].includes(id);
  assert.equal(gates.length, guided || id === "dev" ? 2 : 1);
  for (const [i, step] of gates.entries()) {
    assert.notEqual(step, plan.steps.at(-1));
    assert.equal(!!step.gate.required, guided && i === 0);
    text(step.gate.question, 100);
    text(step.gate.approve, 27);
    text(step.gate.reason, 150);
  }
  for (const [index, step] of plan.steps.entries()) {
    assert.ok(stepKeys.every((key) => Object.hasOwn(step, key)));
    assert.ok(
      Object.keys(step).every(
        (key) =>
          [...stepKeys, "gate", "floor", "preview", "demoLimit"].includes(
            key,
          ) ||
          (id === "sysadmin" && key === "assignments"),
      ),
    );
    text(step.label, 16);
    text(step.title, 45);
    text(step.action, 130);
    assert.doesNotMatch(step.action, /\.\s+\p{Lu}/u);
    text(step.artifact, 45);
    assert.ok(
      (id === "web" && step.actor === "hr") ||
        (Number.isInteger(step.actor) && step.actor >= 1 && step.actor <= 5),
    );
    assert.ok(
      Number.isInteger(step.frame) && step.frame >= 1 && step.frame <= 5,
    );
    assert.ok(step.frame !== 5 || index === plan.steps.length - 1);
    assert.ok(step.rows.length >= 2 && step.rows.length <= 4);
    for (const row of step.rows) {
      assert.equal(row.length, 2);
      row.forEach((value) => text(value, 65));
    }
    assert.ok(id === "consulting" || !Object.hasOwn(step, "floor"));
    assert.ok(["dev", "web"].includes(id) || !Object.hasOwn(step, "preview"));
  }
}

for (const [index, id] of ids.entries()) {
  test(`${id} reconoce ambos encargos, cambia el resultado y acepta el ejemplo del asistente`, () => {
    const brief = briefFor(id);
    assert.deepEqual(Object.keys(brief).sort(), Object.keys(limits).sort());
    for (const [key, limit] of Object.entries(limits)) text(brief[key], limit);
    assert.ok(brief.prompt.length >= 100 && variants[id].length >= 100);
    const original = hasResult(id, brief.prompt);
    assert.deepEqual(
      hasResult(id, brief.prompt + " Nota del usuario: PRIVADO."),
      original,
    );
    const alternative = hasResult(id, variants[id]);
    assertPlan(id, original);
    assertPlan(id, alternative);
    assertPlan(id, hasResult(id, legacyPrompts[index]));
    assert.notEqual(original.summary, alternative.summary);
    assert.notEqual(original.outcome, alternative.outcome);
  });
}

test("valida identificadores y texto Unicode sin devolver texto del usuario", () => {
  for (const id of ["toString", "__proto__", "", null, 2]) {
    assert.throws(() => briefFor(id), RangeError);
    assert.throws(() => planProject(id, ""), RangeError);
  }
  rejects(
    "web",
    "",
    "  ",
    42,
    null,
    "\uD800",
    "Panadería\0",
    "Proyecto sin requisito",
    "panadería 🚲" + "🚲".repeat(2000),
  );
  const privateText = "DatoPrivadoDePrueba";
  const prefix = `Panadería con comentario ${privateText} `;
  const plan = hasResult(
    "web",
    prefix + "🚲".repeat(2000 - [...prefix].length),
  );
  assert.ok(!JSON.stringify(plan).includes(privateText));
  assert.ok(!JSON.stringify(plan).includes("🚲"));
});

test("desarrollo conserva las versiones y valida los dos niveles de exigencia", () => {
  for (const [prompt, required] of [
    ["El correo será obligatorio", true],
    ["Correo electrónico opcional", false],
    ["Necesito que el correo sea opcional", false],
    ["El correo no es obligatorio", false],
  ]) {
    const plan = hasResult("dev", prompt);
    const previews = plan.steps
      .slice(plan.steps.findIndex((step) => step.preview))
      .map((step) => step.preview);
    assert.deepEqual(
      [...new Set(previews.map((preview) => preview.version))],
      [1, 2],
    );
    for (const preview of previews)
      assert.deepEqual(preview, {
        type: "signup",
        version: preview.version,
        required,
      });
    assert.match(JSON.stringify(plan.steps), /nombre se borra|nombre borrado/i);
  }
  rejects(
    "dev",
    "Correo obligatorio u opcional",
    "Necesito un formulario de alta.",
  );
});

test("sistemas reintenta con copia íntegra y valida el volumen indicado", () => {
  const plan = hasResult(
    "sysadmin",
    "Recuperar 1.250 registros del inventario",
  );
  assert.match(plan.summary, /1250|1\.250/);
  const byGate = plan.steps.findIndex((step) => step.gate);
  assert.match(JSON.stringify(plan.steps.slice(0, byGate + 1)), /parcial/i);
  assert.match(JSON.stringify(plan.steps.slice(byGate + 1)), /íntegra/i);
  assert.match(plan.outcome, /1250|1\.250/);
  rejects(
    "sysadmin",
    "0 registros",
    "12,5 registros",
    "-5 registros",
    "1.25 registros",
    "1e3 registros",
    "1 250 registros",
    "100 o 200 registros",
    "Registros: ninguno",
    "1.000.001 registros",
    "100 registros o 200 registros",
    "Recuperar inventario",
  );
});

test("Sistemas anuncia los equipos dinámicos sin pedirlos en el encargo", () => {
  const { prompt, lesson } = briefFor("sysadmin");
  assert.match(lesson, /crea.*equipos.*paralelo/i);
  assert.doesNotMatch(prompt, /equipo|asigna|reparte/i);
  assert.match(
    prompt,
    /reservas.*Windows Server.*120 registros.*parche.*reinicia por turnos.*Event Logs.*durante/i,
  );
});

test("Sistemas coordina tres equipos sin adelantar el segundo turno", () => {
  const { steps } = hasResult("sysadmin", variants.sysadmin);
  assert.deepEqual(
    steps.map((s) => s.label),
    [
      "Inventario",
      "Respaldo",
      "Parada",
      "Respaldo válido",
      "Réplica",
      "Supervisión",
      "Rotación",
      "Guardia",
    ],
  );
  assert.ok(steps[2].gate);
  assert.ok(steps.slice(0, 3).every((step) => !step.assignments));
  assert.equal(steps[7].assignments, undefined);
  for (const step of steps.slice(3, 7)) {
    assert.deepEqual(
      step.assignments.map((a) => a.team),
      ["BBDD", "Servidores", "Logs"],
    );
    assert.deepEqual(
      step.assignments.map((a) => a.actor),
      [3, 4, 5],
    );
    for (const { task } of step.assignments) text(task, 65);
  }
  assert.match(steps[3].assignments[0].task, /240/);
  for (const [index, node] of [
    [4, "BD-B"],
    [6, "BD-A"],
  ]) {
    const [db, server, logs] = steps[index].assignments;
    for (const { task } of [db, server, logs]) assert.ok(task.includes(node));
    assert.match(db.task, /motor/i);
    assert.match(server.task, /parche/i);
    assert.match(logs.task, /retraso|reinicio/i);
  }
  assert.match(steps[5].assignments[1].task, /espera/i);
  assert.match(steps[5].assignments[2].task, /sincron/i);
  assert.match(steps[7].action, /ambos nodos/i);
});

test("el parte defensivo limita lo que pasa al otro turno", () => {
  const part = hasResult(
    "soc",
    "Parte de 12 eventos con referencia. Contacto persona@example.invalid y caso PRIVADO-936.",
  );
  assert.match(part.outcome, /referencia/i);
  assert.match(
    hasResult("soc", "Resumen mínimo con referencia de caso.").outcome,
    /con referencia/i,
  );
  assert.doesNotMatch(JSON.stringify(part), /persona@example|PRIVADO-936/);
  const minimal = hasResult(
    "soc",
    "Parte mínimo sin identificadores. Lote de 12 eventos.",
  );
  assert.match(minimal.outcome, /sin referencia/i);
  assert.ok(
    minimal.steps.some((step) => step.gate && /parte/i.test(step.artifact)),
  );
  rejects(
    "soc",
    "Sin referencia y con referencia",
    "No hay datos para interpretar",
  );
});

test("finanzas concilia importes editables y corrige antes de firmar", () => {
  const plan = hasResult(
    "finance",
    "3.000 € en acciones, bonos 2000 € y efectivo de 500 €. Cierre previo de 4.900 €.",
  );
  assert.match(plan.outcome, /5500|5\.500/);
  assert.match(JSON.stringify(plan.steps), /600/);
  assert.ok(plan.steps.findIndex((step) => step.gate) < plan.steps.length - 1);
  rejects(
    "finance",
    "Acciones 300, bonos 100",
    "Acciones -100 €, bonos 0 y efectivo 0",
    "Acciones 1 € y acciones 2 €, bonos 1 € y efectivo 1 €",
  );
});

test("el presupuesto compara gasto y objetivo editados sin mezclar el saldo", () => {
  const withItems = hasResult(
    "personal",
    "Ingresos: 2000 €. Gastos: 900 €, 475 € y 300 €. Objetivo mensual: 1.600 €.",
  );
  assert.match(withItems.outcome, /75/);
  assert.match(JSON.stringify(withItems), /325/);
  const explicitGoal = hasResult(
    "personal",
    "Objetivo mensual de gasto de 1800 €.\r\nGastos: 1700 €.",
  );
  assert.match(explicitGoal.outcome, /100 € por debajo/);
  rejects(
    "personal",
    "Objetivo 1800. Gastos: ninguno",
    "Objetivo 1800. Gastos 1900 o 1700",
  );
  assert.match(
    hasResult("personal", "Objetivo mensual 1700 y gasto total 1700").outcome,
    /igual|cumplido|justo/i,
  );
  rejects(
    "personal",
    "Objetivo 100 o 200",
    "Gastos 120",
    "Objetivo de 1,200 €",
  );
});

test("web presenta boceto y acabado para cada cliente y exige elección única", () => {
  for (const [prompt, variant] of [
    ["Portada para la panadería", "bakery"],
    ["Estudio de arquitectura", "studio"],
  ]) {
    const plan = hasResult("web", prompt);
    const previews = plan.steps
      .slice(plan.steps.findIndex((step) => step.preview))
      .map(({ preview }) => preview);
    assert.deepEqual(
      [...new Set(previews.map(({ version }) => version))],
      [1, 2],
    );
    for (const preview of previews)
      assert.deepEqual(preview, {
        type: "site",
        variant,
        version: preview.version,
      });
    assert.match(plan.outcome, /HTML/);
  }
  rejects("web", "Panadería o arquitectura", "Una clínica");
});

test("consultoría visita las cuatro plantas y pausa si se supera el techo", () => {
  for (const [prompt, status] of [
    ["Techo de coste: 1499 €", "hold"],
    ["Límite de 1.500 €", "done"],
    ["Presupuesto máximo 1800", "done"],
    ["Presupuesto de hasta 1800 euros", "done"],
  ]) {
    const plan = hasResult("consulting", prompt);
    const floors = plan.steps.filter((step) => Object.hasOwn(step, "floor"));
    assert.deepEqual(
      floors.map((step) => step.floor),
      [0, 0, 0, 1, 2, 3],
    );
    assert.equal(plan.status, status);
    assert.equal(plan.steps.at(-1).frame, status === "hold" ? 4 : 5);
  }
  rejects(
    "consulting",
    "Techo de 1000 o 1200 €",
    "Sin límite de coste",
    "Presupuesto 1.500,50 €",
    "Límite 1..500 €",
    "Límite 1500$",
  );
});

test("una ejecución nueva no hereda cambios de resultados o encargos", () => {
  const first = briefFor("web");
  first.prompt = "Arquitectura";
  assert.notEqual(briefFor("web").prompt, first.prompt);
  const plan = hasResult("web", first.prompt);
  plan.steps.find((step) => step.preview).preview.version = 2;
  assert.equal(
    hasResult("web", first.prompt).steps.find((step) => step.preview).preview
      .version,
    1,
  );
});

test("borrar una partida deja contabilizadas las dos partidas restantes", () => {
  const { prompt } = briefFor("personal");
  for (const edited of [
    prompt.replace("440 € y ", ""),
    prompt.replace("440 € ", ""),
  ]) {
    const plan = hasResult("personal", edited);
    assert.match(plan.outcome, /500 € por debajo del objetivo/);
    assert.equal(
      plan.steps.at(-1).rows.find(([key]) => key === "Gasto real")[1],
      "1100 €",
    );
  }
});

test("el importe anterior a la etiqueta de gasto sustituye al importe de ejemplo", () => {
  const plan = hasResult("personal", "Objetivo 1600 €. 2000 € de gastos.");
  assert.match(plan.outcome, /400 € por encima del objetivo/);
  assert.match(plan.outcome, /Saldo del mes 100 €/);
});

test("interpreta negaciones habituales del correo sin cambiar el sentido", () => {
  for (const prompt of [
    "No es obligatorio el correo",
    "No se requiere el correo",
    "Quiero que el correo no sea obligatorio",
    "El correo no se requiere",
  ]) {
    const plan = hasResult("dev", prompt);
    assert.equal(
      plan.steps.find(({ preview }) => preview).preview.required,
      false,
    );
  }
  rejects(
    "dev",
    "No estoy pidiendo que el correo sea obligatorio",
    "Correo opcional o déjalo pendiente",
    "No es obligatorio el correo. El correo es obligatorio.",
  );
});

test("rechaza intervalos, alternativas y números sobrantes en requisitos numéricos", () => {
  rejects(
    "consulting",
    "Límite de 1.800 € o de 1.200 €",
    "Límite de 1.800 € o de mil euros",
    "Límite de 1.800 € en vez de mil euros",
    "Límite de 1.800 €; 1200 €",
    "Límite de 1.800 €; ١٢٠٠ €",
    "No uses un límite de 1.800 €",
  );
  rejects(
    "sysadmin",
    "Recuperar entre 80 y 120 registros",
    "Recuperar unos 120 registros o alrededor de 80",
    "Recuperar 120 registros, 80 aparte",
  );
  rejects(
    "personal",
    "Objetivo 1600 €. Gastos: 900 €, € y 200 €.",
    "Objetivo 1600 €. Gastos: 900 €, €.",
    "Objetivo 1600 €. Gastos de un importe sin definir.",
    "Objetivo 1600 €. Gastos: 900 €, falso y 200 €.",
    "Objetivo 1600 €. Gastos: 900 €; 200 €.",
    "Objetivo 1600 €. Gastos: 900 € o de 200 €.",
    "Objetivo 1600 €. 2000 € de gastos; 1600 € de gastos.",
  );
  rejects(
    "finance",
    "Acciones 300, bonos 200, efectivo 100. 500 €.",
    "Acciones 200 en bonos, efectivo 100.",
  );
});

test("el parte rechaza alternativas incompletas y negaciones de referencia", () => {
  rejects(
    "soc",
    "Parte sin o con referencia",
    "Parte con o sin referencia",
    "Parte con referencia o sin ella",
    "No quiero un parte con referencia",
  );
  const withoutReference = hasResult(
    "soc",
    "Redacta el parte. No incluyas referencia.",
  );
  assert.match(withoutReference.outcome, /sin referencia/);
});

test("borrar solo la última cifra de gasto deja una lista incompleta", () => {
  const alternative = variants.personal;
  const incomplete = alternative.replace("200 €", "€");
  assert.notEqual(incomplete, alternative);
  rejects("personal", incomplete, "Objetivo 1600 €. Gastos: 900 € y.");
});

test("sin gastos equivale a cero y excluye una lista contradictoria", () => {
  const plan = hasResult("personal", "Objetivo 1600 €. Sin gastos.");
  const rows = new Map(plan.steps.at(-1).rows);
  assert.equal(rows.get("Gasto real"), "0 €");
  assert.match(plan.outcome, /1600 € por debajo del objetivo/);
  rejects(
    "personal",
    "Objetivo 1600 €. Sin gastos. Gastos: 200 €.",
    "Objetivo 1600 €. Sin gastos de alquiler.",
    "Objetivo 1600 €. No registrar gastos.",
  );
});

test("un signo separado no convierte un importe inválido en positivo", () => {
  for (const sign of ["−", "-", "+"]) {
    rejects(
      "finance",
      `12.000 € en acciones, ${sign} 8.000 € en bonos y 4.000 € en efectivo.`,
      `Acciones 12000 €, bonos ${sign} 8000 €, efectivo 4000 €.`,
    );
  }
});

test("el parte rechaza las elecciones contradictorias con pronombre", () => {
  rejects(
    "soc",
    "Parte de 12 eventos con referencia y sin ella",
    "Parte de 12 eventos sin referencia y con ella",
  );
});

test("los proyectos reproducen procesos completos con aprobación antes del impacto", () => {
  for (const [id, before, after] of [
    ["dev", ["hotel", "CI"], ["despliegue", "producción"]],
    ["sysadmin", ["Windows Server", "BD-A"], ["reinicio", "Event Log", "BD-B"]],
    [
      "soc",
      ["SIEM", "TheHive", "EDR", "SSH"],
      ["aislamiento", "CrowdStrike", "RTR", "firewall"],
    ],
    ["finance", ["mercado", "estrategia"], ["compra", "venta", "cotización"]],
    [
      "web",
      ["WhatsApp", "boceto"],
      ["dominio", "CI/CD", "producción", "incidencia"],
    ],
    ["consulting", ["CEO", "hotel", "CI/CD", "SOC"], ["piloto"]],
  ]) {
    const { prompt } = briefFor(id);
    const alternative = variants[id];
    for (const input of [prompt, alternative]) {
      const { steps } = hasResult(id, input);
      const gate = steps.findIndex((s) => s.gate && !s.gate.required);
      for (const [terms, part] of [
        [before, steps.slice(0, gate + 1)],
        [after, steps.slice(gate + 1)],
      ])
        for (const term of terms)
          assert.ok(
            JSON.stringify(part).toLowerCase().includes(term.toLowerCase()),
            id + " " + term,
          );
    }
  }
});

test("la estrategia ficticia conserva el total y nunca vende más acciones de las disponibles", () => {
  for (const [equity, sold] of [
    [0, 0],
    [150, 150],
    [1200, 600],
  ]) {
    const plan = hasResult(
      "finance",
      `Acciones ${equity}, bonos 100, efectivo 50`,
    );
    const orders = plan.steps.find((step) => step.label === "Órdenes");
    const amounts = orders.rows.map(([, value]) =>
      Number(value.replace(/\D/g, "")),
    );
    assert.deepEqual(amounts, [sold, equity - sold, 100 + sold, 50]);
  }
});

test("el inicio presenta el proyecto completo junto a la demostración obligatoria", () => {
  const consulting = briefFor("consulting");
  assert.match(consulting.lesson, /CEO/);
  assert.match(consulting.lesson, /entregas/);
  const web = briefFor("web");
  assert.match(web.lesson, /prototipo/);
  assert.match(web.lesson, /soporte/);
});

test("los encargos y las fases usan el lenguaje de la oficina", async () => {
  const { cases } = await import("../src/view/poc-cases.mjs");
  const copy = JSON.stringify([
    cases,
    ...ids.map((id) => [briefFor(id), planProject(id, briefFor(id).prompt)]),
  ]);
  assert.equal(
    copy.match(/\b(?:simulad\w*|simular?|simulaci[óo]n|fictici\w*)\b/i)?.[0],
    undefined,
  );
});
