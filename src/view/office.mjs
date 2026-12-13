const labels = {
  draft: "Borrador",
  planned: "Previsto",
  blocked: "Bloqueado",
  queued: "En cola",
  running: "En curso",
  review: "En revisión",
  uncertain: "Sin confirmar",
  accepted: "Aceptado",
  failed: "Fallido",
  cancelled: "Cancelado",
  cancelling: "Cancelando",
};
const roles = [
  "ceo",
  "hr",
  "leader",
  "specialist",
  "infrastructure",
  "auditor",
  "ciso",
];

export function mergeScene(snapshot, events = []) {
  const desks = new Map();
  for (const batch of [snapshot, events]) {
    if (!Array.isArray(batch)) throw new Error("INVALID_SCENE");
    for (const entry of batch) {
      if (
        !entry ||
        Object.getPrototypeOf(entry) !== Object.prototype ||
        Object.keys(entry).length !== 4
      )
        throw new Error("INVALID_SCENE");
      const { desk, role, state, version } = entry;
      if (
        !Number.isSafeInteger(desk) ||
        desk < 1 ||
        !Number.isSafeInteger(version) ||
        version < 1 ||
        !roles.includes(role) ||
        typeof state !== "string" ||
        !Object.hasOwn(labels, state)
      )
        throw new Error("INVALID_SCENE");
      const prev = desks.get(desk);
      if (
        prev &&
        (role !== prev.role ||
          (prev.version === version && state !== prev.state))
      )
        throw new Error("INVALID_SCENE");
      if (!prev || prev.version < version)
        desks.set(desk, { desk, role, state, version });
    }
  }
  return [...desks.values()];
}

// Instantáneas sintéticas. Cada salto del recorrido condensa varias acciones del equipo.
const team = ["ceo", "leader", "specialist", "specialist", "auditor"];
function scene(version, ...states) {
  return team.map((role, i) => ({
    desk: i + 1,
    role,
    state: states[i],
    version,
  }));
}
const initial = scene(1, "draft", "draft", "draft", "draft", "draft");
const snapshots = {
  dialogue: initial,
  preview: initial,
  blocked: scene(5, "running", "running", "review", "blocked", "review"),
  review: scene(9, "review", "review", "accepted", "review", "accepted"),
  delivery: scene(
    10,
    "accepted",
    "accepted",
    "accepted",
    "accepted",
    "accepted",
  ),
};
const duties = [
  "Vera coordina el proyecto y te presenta la entrega.",
  "Nico dirige UX y reparte el trabajo entre diseño y QA.",
  "Lía diseña el formulario de alta para móviles.",
  "Omar prueba el alta con y sin correo electrónico.",
  "Ada verifica las pruebas al margen del equipo de UX.",
];

export function mount(root) {
  const get = (id) => root.getElementById(id);
  let step = "dialogue";
  let online = true;
  const summary = get("summary");
  const defaultSummary = "Mejorar el alta en móvil";
  summary.value = defaultSummary;

  // El fragmento identifica la sesión de la oficina.
  get("skip-flow").onclick = (event) => {
    event.preventDefault();
    const flow = get("flow");
    flow.focus({ preventScroll: true });
    flow.scrollIntoView();
  };

  function select(desk) {
    for (let i = 1; i <= team.length; i++) {
      get("desk-" + i).setAttribute("aria-pressed", String(i === desk));
    }
    get("detail").textContent = duties[desk - 1];
  }

  function showScene(entries) {
    for (const { desk, state } of entries) {
      const status = get("status-" + desk);
      status.textContent = labels[state];
      status.className = "state " + state;
    }
  }

  function display(next, focus = true) {
    step = next;
    get("approved").hidden = step === "dialogue" || step === "preview";
    get("invalid").hidden = true;
    summary.setAttribute("aria-invalid", "false");
    for (const id of Object.keys(snapshots)) get(id).hidden = id !== step;
    showScene(mergeScene(snapshots[step]));
    select(step === "blocked" ? 4 : step === "review" ? 5 : 1);
    if (focus) get(step + "-title").focus();
  }

  for (let desk = 1; desk <= team.length; desk++) {
    get("desk-" + desk).onclick = () => select(desk);
  }
  const transitions = [
    ["prepare", "dialogue", "preview"],
    ["edit", "preview", "dialogue"],
    ["approve", "preview", "blocked"],
    ["request-proof", "blocked", "review"],
    ["deliver", "review", "delivery"],
    ["restart", "delivery", "dialogue"],
  ];
  for (const [action, from, to] of transitions) {
    get(action).onclick = () => {
      if (!online || step !== from) return;
      if (action === "approve") {
        const text = summary.value.trim();
        if (!text) {
          get("invalid").hidden = false;
          summary.setAttribute("aria-invalid", "true");
          summary.focus();
          return;
        }
        get("shared").textContent = text;
      }
      if (action === "restart") {
        summary.value = defaultSummary;
        get("shared").textContent = "";
        get("note").value = "";
        get("message").textContent = "";
        get("saved").hidden = true;
      }
      display(to);
    };
  }
  get("send").onclick = () => {
    if (!online || step !== "dialogue") return;
    const note = get("note");
    const text = note.value.trim();
    if (text) {
      get("message").textContent = text;
      get("saved").hidden = false;
      note.value = "";
    }
    note.focus();
  };
  get("connection").onclick = () => {
    online = !online;
    get("flow").disabled = !online;
    get("connection").textContent = online ? "Desconectar" : "Reconectar";
    get("network").textContent = online ? "Conectado" : "Sin conexión";
    get("offline").hidden = online;
    if (online) showScene(mergeScene(initial, snapshots[step]));
  };
  display("dialogue", false);
  return {
    snapshot: () => mergeScene(snapshots[step]),
    online: () => online,
  };
}
if (typeof document !== "undefined") {
  const project = location.pathname === "/studio" ? null : mount(document);
  import("./studio.mjs")
    .then(({ studio }) => studio(project, labels))
    .catch(() => {
      if (!project) {
        document.body.textContent =
          "No se pudo abrir la oficina. Recarga la página para volver a intentarlo.";
        return;
      }
      document.getElementById("studio").hidden = true;
      document.getElementById("project").hidden = false;
      document.getElementById("unavailable").hidden = false;
    });
}
