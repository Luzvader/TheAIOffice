import { design, layoutKey, loadLayout, saveLayout } from "./layout.mjs";
import { capacity } from "./staffing.mjs";
import { mountStaffing } from "./staffing-ui.mjs";
import { runPath } from "./link.mjs";

const $ = (id) => document.getElementById(id);
export const floorName = (n) => (n ? "Suboficina " + n : "Oficina principal");

export function settings({
  scope,
  remote,
  example,
  change,
  invite,
  projectMode,
}) {
  let storage,
    hasDesign = false;
  try {
    storage = window.localStorage;
    hasDesign = !!storage.getItem(layoutKey(scope, 0));
  } catch {
    /* Preferences stay in memory. */
  }
  const buildingKey = "office.building.v1/" + scope;
  const styles = new Map();
  let active = 0,
    levels = [0],
    mode = "both",
    preview = false,
    section = projectMode ? "project-panel" : "design-panel";
  try {
    const saved = JSON.parse(storage.getItem(buildingKey));
    if (["both", "stairs", "lift"].includes(saved?.mode)) mode = saved.mode;
    if (
      !remote &&
      Number.isInteger(saved?.count) &&
      saved.count > 0 &&
      saved.count <= 100
    )
      levels = Array.from({ length: saved.count }, (_, i) => i);
  } catch {
    /* Invalid or unavailable storage. */
  }
  if (projectMode) levels = [0];
  function persist() {
    try {
      storage.setItem(
        buildingKey,
        JSON.stringify({ mode, count: remote ? 0 : levels.length }),
      );
      return true;
    } catch {
      return false;
    }
  }
  const teams = new Map();
  const staffingKey = (n) => "office.staffing.v1/" + scope + "/" + n;
  let mountedFloor, unmount;
  function staffing(n) {
    if (!teams.has(n)) {
      let source, value;
      try {
        source = storage.getItem(staffingKey(n));
        if (source) value = capacity(8, JSON.parse(source));
      } catch {
        // La jornada puede continuar con los ocho puestos iniciales.
      }
      teams.set(n, { source, value: value ?? capacity(8) });
    }
    return teams.get(n).value;
  }
  function showStaffing(n, refreshPanel = false) {
    if (!refreshPanel && mountedFloor === n) return;
    unmount?.();
    unmount = undefined;
    mountedFloor = n;
    $("floor-team-settings").hidden = n === undefined;
    if (n === undefined) return;
    const notice = $("floor-team-status");
    notice.textContent = "";
    const host = $("floor-staffing");
    const key = staffingKey(n);
    const dispose = mountStaffing(host, {
      base: 8,
      settings: staffing(n),
      onChange(next) {
        const locks = window.navigator?.locks;
        return locks?.request
          ? locks.request(key, () => apply(next))
          : apply(next);
      },
    });
    unmount = dispose;

    function apply(next) {
      // La misma planta puede haber vuelto a abrirse mientras esperábamos.
      if (unmount !== dispose) return false;
      const entry = teams.get(n);
      const value = capacity(8, next, entry.value);
      let stale = false,
        saved = false;
      try {
        stale = storage.getItem(key) !== entry.source;
        if (!stale) {
          const source = JSON.stringify(value);
          storage.setItem(key, source);
          entry.source = source;
          saved = true;
        }
      } catch {
        // Sin almacenamiento, conservar los cambios en esta pestaña.
      }
      if (stale) {
        const field = (name) => host.querySelector(`[data-staffing="${name}"]`);
        const team = field("team").value;
        const size = field("size").value;
        const editingLimit = value.agentLimit !== entry.value.agentLimit;
        teams.delete(n);
        showStaffing(n, true);
        change();
        notice.textContent =
          "El equipo cambió en otra pestaña. Revisa las plazas y vuelve a intentarlo.";
        field("team").value = team;
        field("size").value = size;
        if (editingLimit) {
          field("limit").value = String(value.agentLimit);
          field("limit").oninput?.();
        }
        field(
          editingLimit || field("team").disabled ? "limit" : "team",
        ).focus();
        notice.scrollIntoView?.({ block: "nearest" });
        return false;
      }
      notice.textContent = "";
      entry.value = value;
      $("settings-status").textContent = saved
        ? ""
        : "Equipo aplicado solo a esta pestaña.";
      change();
    }
  }
  const inputs = [...document.querySelectorAll("[data-design]")];
  for (const input of [
    $("sun-shape"),
    $("moon-shape"),
    $("new-sun"),
    $("new-moon"),
  ]) {
    for (const [value, title] of [
      ["square", "Cuadrado"],
      ["rectangle", "Rectángulo"],
      ["circle", "Círculo"],
    ])
      input.add(new Option(title, value));
  }
  const defaults = design();
  $("new-sun").value = defaults.sun;
  $("new-moon").value = defaults.moon;
  const read = () =>
    design(
      Object.fromEntries(
        inputs.map((input) => [
          input.dataset.design,
          input.type === "checkbox" ? input.checked : input.value,
        ]),
      ),
    );
  function fill(style) {
    for (const input of inputs) {
      const value = style[input.dataset.design];
      if (input.type === "checkbox") input.checked = value;
      else input.value = value;
    }
  }
  function style(n) {
    if (n === active && preview) return read();
    if (!styles.has(n)) styles.set(n, loadLayout(storage, scope, n));
    return styles.get(n);
  }
  const connection = () =>
    levels.length > 1 && levels.includes(0) ? mode : null;
  function refresh() {
    $("office-title").textContent = floorName(active);
    $("save-design").textContent =
      !remote && !active && !hasDesign ? "Crear oficina" : "Guardar diseño";
    $("floor-link").hidden = !connection();
    $("floor-link").querySelector("span").textContent = floorName(active);
    $("connection-type").value = mode;
    $("create-panel").hidden = remote || levels.length >= 100;
    $("invitation").hidden = remote || !connection();
    $("floors").replaceChildren();
    $("destination").replaceChildren();
    for (const n of levels) {
      const button = document.createElement("button");
      button.textContent = floorName(n);
      button.setAttribute("aria-pressed", String(n === active));
      button.onclick = () => {
        close();
        select(n, true);
      };
      $("floors").append(button);
      if (n)
        $("destination").add(
          new Option(floorName(n), String(n), false, n === active),
        );
    }
    fill(style(active));
  }
  function select(n, manual = false) {
    active = n;
    preview = false;
    refresh();
    change(manual);
  }
  function cancel() {
    if (!preview) return;
    preview = false;
    fill(style(active));
    change();
  }
  function close() {
    cancel();
    if (projectMode) section = "project-panel";
    $("office-menu").hidden = true;
    $("office-toggle").setAttribute("aria-expanded", "false");
  }
  function show(panel) {
    if (panel !== section) cancel();
    section = panel;
    $("office-menu").hidden = false;
    $("office-toggle").setAttribute("aria-expanded", "true");
    for (const button of $("sections").children) {
      const id = button.getAttribute("aria-controls");
      $(id).hidden = panel !== id;
      button.setAttribute("aria-pressed", String(id === panel));
    }
    $("office-menu").scrollTop = 0;
    $("settings-status").textContent = "";
    $("close-office").focus({ preventScroll: true });
  }
  for (const button of $("sections").children) {
    const panel = button.getAttribute("aria-controls");
    if (projectMode)
      button.hidden = !["project-panel", "design-panel"].includes(panel);
    button.onclick = () => show(panel);
  }
  if (projectMode) {
    for (const label of document.querySelectorAll("[data-project-label]"))
      label.textContent = label.dataset.projectLabel;
    $("office-toggle").querySelector("span").textContent = "Proyecto";
    $("office-toggle").setAttribute("aria-label", "Proyecto");
  }
  $("office-toggle").onclick = () =>
    $("office-menu").hidden ? show(section) : close();
  $("live").onclick = () => show(projectMode ? "project-panel" : "run-panel");
  $("close-office").onclick = () => {
    close();
    $("office-toggle").focus();
  };
  $("floor-link").onclick = () => show("floor-panel");
  for (const input of inputs)
    input.onchange = () => {
      preview = true;
      change();
    };
  $("restore").onclick = () => {
    fill(design());
    preview = true;
    change();
  };
  $("save-design").onclick = () => {
    const value = read();
    styles.set(active, value);
    preview = false;
    const saved = saveLayout(storage, scope, active, value);
    if (!active) hasDesign = true;
    $("save-design").textContent = "Guardar diseño";
    $("settings-status").textContent = saved
      ? "Diseño guardado."
      : "Diseño aplicado solo a esta pestaña.";
    change();
  };
  $("connection-type").onchange = () => {
    mode = $("connection-type").value;
    if (!persist())
      $("settings-status").textContent = "Cambio aplicado solo a esta pestaña.";
    change();
  };
  $("add-floor").onclick = () => {
    if (remote || levels.length >= 100) return;
    const n = levels.length;
    const value = design({
      sun: $("new-sun").value,
      moon: $("new-moon").value,
    });
    levels.push(n);
    styles.set(n, value);
    const saved = persist() && saveLayout(storage, scope, n, value);
    select(n, true);
    $("settings-status").textContent =
      floorName(n) + (saved ? " creada." : " creada solo en esta pestaña.");
    $("destination").focus();
  };
  $("delegate").onclick = () => {
    const n = Number($("destination").value);
    if (!remote && n && levels.includes(n)) {
      close();
      invite(n);
    }
  };
  const local =
    location.protocol === "http:" && location.hostname === "127.0.0.1";
  $("session-panel").hidden = location.protocol !== "https:";
  $("local-run").hidden = !local || example;
  $("local-run").onclick = () => {
    location.hash = "local";
  };
  $("tour").hidden = !(example || remote);
  $("tour").onclick = () => {
    if (location.hash === "#tour") location.reload();
    else location.hash = "tour";
  };
  $("retry").onclick = () => location.reload();
  $("run-link").onclick = () => {
    const project = $("project-key").value.trim(),
      run = $("run-key").value.trim();
    try {
      runPath(project, run);
      location.hash = new URLSearchParams({
        project,
        run,
        floors: $("with-floors").checked ? "1" : "0",
      }).toString();
    } catch {
      $("link-message").textContent =
        "Comprueba el proyecto y el identificador de ejecución.";
    }
  };
  $("mode-name").textContent = remote
    ? "Sesión del proyecto"
    : example
      ? "Motor local · Portal"
      : "Recorrido de ejemplo";
  $("mode-info").textContent = remote
    ? "La oficina sigue los estados de la ejecución autorizada."
    : "El recorrido automático muestra una jornada ficticia. El motor local permite avanzar un encargo de prueba sin usar modelos.";
  $("floor-message").textContent = remote
    ? "Solo se muestran las plantas disponibles en la sesión."
    : "Estas plantas y las visitas de ejemplo solo se ven en este navegador.";
  refresh();
  return {
    close,
    show,
    setProject(id) {
      scope = "project/" + id;
      styles.clear();
      section = "project-panel";
      refresh();
    },
    style,
    connection,
    active: () => active,
    has: (n) => levels.includes(n),
    setLevels(next) {
      if (JSON.stringify(next) === JSON.stringify(levels)) return;
      levels = next;
      select(levels.includes(active) ? active : (levels[0] ?? 0));
    },
    staffing,
    displayFloor(n, editable) {
      showStaffing(editable && !remote && !example ? n : undefined);
      $("floor-link").querySelector("span").textContent = floorName(n);
    },
  };
}
