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
    task: "Probar la interfaz móvil",
  },
  {
    name: "Sistemas",
    id: "sysadmin",
    roles: ["Operaciones", "Copia", "Restauración"],
    task: "Verificar la restauración",
  },
  {
    name: "SOC",
    id: "soc",
    roles: ["Coordinación", "Clasificación", "Triaje"],
    task: "Revisar los avisos de prueba",
  },
  {
    name: "Finanzas",
    id: "finance",
    roles: ["Contabilidad", "Conciliación", "Control"],
    task: "Cuadrar el informe",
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

function workshop(box, id, state, manual) {
  const controls = el("div", null, "activity-buttons");
  const result = el("small");
  result.setAttribute("role", "status");
  function option(label, message) {
    controls.append(
      action(label, () => {
        manual();
        state.result = message;
        result.textContent = message;
      }),
    );
  }
  if (id === "sysadmin") {
    option(
      "Probar copia parcial",
      "Falta el índice de prueba. Mantenimiento en espera.",
    );
    option(
      "Restaurar copia íntegra",
      "Índice y contenido de ejemplo recuperados. Verificación correcta.",
    );
  } else if (id === "soc") {
    box.append(
      el("small", "Aviso etiquetado como simulacro. ¿Cómo lo registrarías?"),
    );
    option(
      "Ensayo",
      "Aviso de prueba clasificado. Falta el visto bueno humano.",
    );
    option("Pendiente", "Aviso reservado para revisión de una persona.");
  } else if (id === "finance") {
    option(
      "Conciliar",
      "El equipo separa el apunte repetido para revisarlo. No se mueve dinero.",
    );
  } else if (id === "personal") {
    option(
      "Probar 20 € más de gasto",
      "El saldo de este ejercicio baja 20 €. No se hizo ningún pago.",
    );
    option("Restablecer", "Se conserva el presupuesto de partida.");
  }
  result.textContent = state.result ?? "";
  box.append(controls, result);
}

function floors(box, state, { manual, loadScene, visitStop }, visiting) {
  const tabs = el("div", null, "departments");
  const task = el("small");
  task.setAttribute("role", "status");
  function update() {
    task.textContent = departments[state.floor ?? 0].task;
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
  for (const [label, value] of chapter.rows) {
    const row = el("div", null, "row");
    row.append(el("span", label), el("b", value));
    box.append(row);
  }
  if (
    story.id === "consulting" &&
    (chapter.id === "floors" || chapter.frame === 3)
  )
    floors(box, state, actions, chapter.id === "floors");
  else if (story.id === "web" && chapter.id === "preview")
    actions.openPreview();
  else if (chapter.frame === 3) workshop(box, story.id, state, actions.manual);
  page.append(box);
}
