// The task projection stays unchanged. Roles, rooms and decor illustrate each brief.
const decor = {
  sysadmin: ["#8faebf", "#406783", "#e39055", "square"],
  soc: ["#98b7ac", "#37616b", "#d8a037", "circle"],
  finance: ["#bfd1ad", "#416855", "#5872a0", "rectangle"],
  personal: ["#ecc39d", "#af5e51", "#569688", "circle"],
  web: ["#baafdb", "#735798", "#ea984f", "circle"],
  consulting: ["#a8c9bc", "#357c75", "#cf6a42", "square"],
};
export const departments = [
  {
    name: "Desarrollo",
    id: "web",
    roles: ["Aplicación", "Interfaz", "Pruebas"],
    task: "Probar el formulario",
    result: "Formulario v1 con categoría y prioridad.",
  },
  {
    name: "Sistemas",
    id: "sysadmin",
    roles: ["Operaciones", "Copia", "Restauración"],
    task: "Ensayar la restauración",
    result: "Acta de recuperación del ticket de prueba.",
  },
  {
    name: "SOC",
    id: "soc",
    roles: ["Coordinación", "Clasificación", "Triaje"],
    task: "Clasificar los avisos",
    result: "Ficha de la alerta sintética asignada.",
  },
  {
    name: "Finanzas",
    id: "finance",
    roles: ["Contabilidad", "Conciliación", "Control"],
    task: "Conciliar los costes",
    result: "Hoja de costes de las cuatro suboficinas.",
  },
];

export function teamFor(story, chapter, state) {
  if (story.id === "dev") return { id: "dev", floor: "Diseño" };
  const department =
    story.id === "consulting" && ["floors", "work"].includes(chapter.id)
      ? departments[state.floor ?? 0]
      : null;
  const id = department?.id ?? story.id;
  const [wall, sunChair, sofa, sun] = decor[id];
  const colors = [
    0xc75440,
    parseInt(sunChair.slice(1), 16),
    parseInt(sofa.slice(1), 16),
    0x466896,
    0x765291,
  ];
  return {
    id: story.id + "-" + id,
    floor: department?.name,
    location: department?.name,
    headquarters: department && [
      "Dirección",
      "Coordinación del piloto",
      "Planificación",
      "Seguimiento",
      "Secretaría",
    ],
    roles: department
      ? ["Dirección", ...department.roles, "Revisión"]
      : story.roles,
    colors,
    style: {
      wall,
      sunChair,
      sofa,
      sun,
      moon: sun === "circle" ? "square" : "circle",
      bouquet: id === "personal",
    },
  };
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function action(text, handler) {
  const button = el("button", text);
  button.onclick = handler;
  return button;
}

function choice(label, result, accepted) {
  return { label, result, accepted };
}

// Independent cross-checks of the synthetic report, without any account or service.
export function exercise(id) {
  switch (id) {
    case "sysadmin": {
      const expected = 120;
      return {
        prompt: "Restaura una copia del inventario de prueba.",
        choices: [expected - 1, expected].map((records) =>
          choice(
            records === expected ? "Copia de las 08:55" : "Copia parcial",
            records +
              " de " +
              expected +
              " registros. " +
              (records === expected
                ? "El recuento coincide."
                : "Falta un registro. Prueba la otra copia."),
            records === expected,
          ),
        ),
      };
    }
    case "soc":
      return {
        prompt: "¿Cómo registrar el aviso sintético EV-12?",
        choices: [
          choice(
            "Mantenimiento",
            "El calendario no explica EV-12. Conserva la alerta para el turno.",
            false,
          ),
          choice(
            "Derivar al turno",
            "EV-12 queda asignado para revisión humana. El contexto sigue pendiente.",
            true,
          ),
        ],
      };
    case "finance": {
      const assets = 12_000 + 8_000;
      const cash = 4_000;
      return {
        prompt: "¿Qué saldo coincide con las tres posiciones?",
        choices: [assets, assets + cash].map((total) =>
          choice(
            total.toLocaleString("es-ES") + " €",
            total.toLocaleString("es-ES") +
              " €. " +
              (total === assets
                ? "Falta sumar el efectivo."
                : "Cuadra con el cierre. Diferencia de 1.000 € respecto al corte anterior."),
            total !== assets,
          ),
        ),
      };
    }
    case "personal": {
      const balance = 2100 - (900 + 440 + 200);
      return {
        prompt: "¿Qué saldo dejan las tres partidas del hogar?",
        choices: [balance - 20, balance].map((total) =>
          choice(
            total + " €",
            total +
              " €. " +
              (total === balance
                ? "Ingresos menos gastos. El saldo coincide."
                : "Hay 20 € de diferencia. Revisa las partidas."),
            total === balance,
          ),
        ),
      };
    }
  }
}

function workshop(box, id, state, { manual, loadScene }) {
  const { prompt, choices } = exercise(id);
  const controls = el("div", null, "activity-buttons");
  const result = el("small");
  result.setAttribute("role", "status");
  function sync() {
    Array.from(controls.children).forEach((button, i) =>
      button.setAttribute("aria-pressed", String(state.choice === i)),
    );
    result.textContent = choices[state.choice]?.result ?? "";
  }
  for (const [index, entry] of choices.entries()) {
    controls.append(
      action(entry.label, () => {
        manual();
        state.choice = index;
        state.review = entry.accepted;
        sync();
        loadScene();
      }),
    );
  }
  box.append(el("small", "Tu prueba · " + prompt, "prompt"), controls, result);
  sync();
}

function client(box, chapter, { openPreview }) {
  if (chapter.id === "preview") openPreview();
  box.append(
    el(
      "small",
      chapter.frame === 5
        ? "Miga de Alba · Entrega simulada sin publicar la web."
        : "Miga de Alba · Masa madre y primera hornada a las 08:00.",
    ),
  );
}

function floors(box, state, { manual, loadScene, visitStop }, visiting) {
  const tabs = el("div", null, "departments");
  const task = el("small");
  task.setAttribute("role", "status");
  function update() {
    const current = departments[state.floor ?? 0];
    task.textContent = visiting
      ? "Encargo · " + current.task
      : "Resultado · " + current.result;
    Array.from(tabs.children).forEach((button, i) =>
      button.setAttribute("aria-pressed", String((state.floor ?? 0) === i)),
    );
  }
  departments.forEach(({ name }, index) => {
    tabs.append(
      action(name, () => {
        manual();
        state.floor = index;
        update();
        loadScene();
      }),
    );
  });
  box.append(tabs, task);
  update();
  if (visiting) {
    const status = el("small");
    status.id = "visit-state";
    status.setAttribute("role", "status");
    const stops = el("div", null, "stops");
    for (const [id, label] of [
      ["outbound", "Ida"],
      ["meeting", "Entrega"],
      ["return", "Vuelta"],
    ])
      stops.append(action(label, () => visitStop(id)));
    box.append(stops, status);
  }
}

export function renderExample(page, story, chapter, state, actions) {
  page.append(el("h1", chapter.title), el("p", chapter.text));
  const box = el("div", null, "example lab");
  box.append(el("div", chapter.example, "caption"));
  const unit =
    story.id === "consulting" && ["floors", "work"].includes(chapter.id);
  for (const [label, value] of unit ? [] : chapter.rows) {
    const row = el("div", null, "row");
    row.append(el("span", label), el("b", value));
    box.append(row);
  }
  if (unit) floors(box, state, actions, chapter.id === "floors");
  else if (story.id === "web") client(box, chapter, actions);
  else if (chapter.frame === 3 && exercise(story.id))
    workshop(box, story.id, state, actions);
  else if (chapter.frame === 5 && state.review === false) {
    const answer = exercise(story.id).choices.find((option) => option.accepted);
    box.append(
      el(
        "small",
        "Tu prueba quedó pendiente. El equipo usó la opción «" +
          answer.label +
          "». " +
          answer.result,
        "correction",
      ),
    );
  }
  page.append(box);
}
