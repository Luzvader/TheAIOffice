import { capacity, extraStaff } from "./staffing.mjs";
import { officeLayout } from "./site.mjs";
import { mountStaffing } from "./staffing-ui.mjs";
import { departments } from "./poc-lab.mjs";

// The HQ and each department own a roster. A visiting Sub-CEO occupies
// one permanent desk upstairs only, even when the trip crosses floors.
export function officeLevel(story, team, scene) {
  if (scene.mode && !scene.upper) return -1;
  if (story.id === "dev" && scene.upper) return 0;
  if (story.id !== "consulting") return -1;
  return departments.findIndex((d) => d.name === team.location);
}

export function demoStaffing(doc, { manual, refresh, visit }) {
  const $ = (id) => doc.getElementById(id);
  const dialog = $("staff-dialog");
  const selector = $("staff-floor");
  const rosters = new Map();
  let active, mounted, unmount;
  // La consulta vive solo en la planta actual de esta pestaña. Nunca se
  // escribe junto a la plantilla ni se añade un equipo.
  function presence(roster, request) {
    const regular = roster.base + roster.settings.agentTeams.length;
    const available = regular < roster.settings.agentLimit;
    roster.attending = available && request;
    const state = roster.attending
      ? "En consulta · 1 plaza"
      : available
        ? "En espera · No ocupa plaza"
        : "En espera · Hace falta una plaza libre";
    for (const id of ["team-hr-status", "hr-status", "hr-guide"])
      $(id).textContent = state;
    return regular + Number(roster.attending);
  }
  const message = (temporary) => {
    $("staff-persistence").textContent = temporary
      ? "Sin almacenamiento. Los ajustes duran hasta que recargues esta página."
      : "Esta pestaña conserva solo el límite y los nombres de equipo de la demo. Evita introducir datos personales.";
  };
  function load(key, base) {
    let config,
      temporary = false;
    try {
      const data = globalThis.sessionStorage.getItem(key);
      if (data !== null && data.length <= 12000)
        config = capacity(base, JSON.parse(data));
    } catch {
      temporary = true;
    }
    return { key, base, temporary, settings: config ?? capacity(base) };
  }
  function save(roster, next) {
    roster.settings = next;
    try {
      globalThis.sessionStorage.setItem(roster.key, JSON.stringify(next));
      roster.temporary = false;
    } catch {
      roster.temporary = true;
    }
    message(roster.temporary);
    refresh();
  }
  function office(story, floor) {
    const key = "TheAIOffice:demo:staff:1:" + story.id + ":" + floor;
    // El encargo fijo requiere una plaza para Clara incluso si la pestaña
    // conserva una plantilla completa de una versión anterior.
    if (!rosters.has(key))
      rosters.set(
        key,
        story.id === "web"
          ? { key, base: 5, settings: capacity(5) }
          : load(key, story.id === "dev" && floor === 0 ? 1 : 5),
      );
    const roster = rosters.get(key);
    const limit = roster.settings.agentLimit;
    if (roster.site?.limit !== limit)
      roster.site = officeLayout("demo/office/" + story.id, limit, floor + 1);
    return roster;
  }
  function select(story, team, scene, interactive, step) {
    const floor = officeLevel(story, team, scene);
    active = office(story, floor);
    const assignments = interactive && step?.assignments;
    const agents =
      assignments &&
      assignments.flatMap(({ actor, team, agents }) =>
        agents.map((agent) => ({ ...agent, group: actor, team })),
      );
    if (agents) {
      // Usar solo la plantilla temporal mientras dura el mantenimiento.
      const settings = capacity(active.base, {
        agentTeams: agents.map(({ team }) => team),
      });
      active = {
        ...active,
        settings,
        site:
          active.site.limit === settings.agentLimit
            ? active.site
            : officeLayout(
                "demo/office/" + story.id,
                settings.agentLimit,
                floor + 1,
              ),
      };
    }
    const demoLimit =
      interactive &&
      story.id === "consulting" &&
      floor === step?.floor &&
      step.demoLimit;
    if (demoLimit) {
      // Mostrar ambos planos sin sobrescribir los equipos de la pestaña.
      active = {
        ...active,
        settings: capacity(active.base, {
          agentLimit: demoLimit,
          agentTeams: Array.from({ length: demoLimit - active.base }, (_, i) =>
            active.base + i >= 12
              ? "Pruebas de carga"
              : i < 4
                ? "Reservas"
                : "Disponibilidad",
          ),
        }),
        site: officeLayout("demo/office/consulting", demoLimit, floor + 1),
      };
    }
    active.floor = floor;
    active.canConfigure = story.id === "consulting" && !demoLimit;
    active.changeable = interactive && active.canConfigure;
    $("staff-open").hidden = $("map-edit").hidden = !active.canConfigure;
    if (dialog.open && !active.canConfigure) dialog.close();
    active.name =
      floor < 0
        ? story.id === "consulting"
          ? "Sede central"
          : story.label
        : "Suboficina de " + team.floor;
    const { base, settings } = active;
    const people = extraStaff(base, settings);
    if (agents) {
      for (const [i, person] of people.entries()) {
        Object.assign(person, agents[i], {
          role: "specialist",
          title: person.team,
          color: team.colors[agents[i].group - 1],
          state: "running",
        });
      }
    }
    const used = presence(
      active,
      interactive && story.id === "web" && step?.actor === "hr",
    );
    const count = String(used) + "/" + settings.agentLimit;
    $("staff-count").textContent = count;
    const showCount = Boolean(demoLimit || agents);
    $("trial-count").hidden = !showCount;
    $("trial-count").textContent = showCount ? count : "";
    $("staff-open").setAttribute(
      "aria-label",
      "Ampliar oficina · " + count + " agentes · " + active.name,
    );
    const main = scene.mode ? office(story, -1).site : active.site;
    const upper = scene.mode
      ? office(story, officeLevel(story, team, { upper: true })).site
      : undefined;
    return {
      main,
      upper,
      site: active.site,
      name: active.name,
      used,
      attending: active.attending,
      extras: people,
      loadTest: Boolean(demoLimit),
    };
  }
  function mount() {
    unmount?.();
    const roster = active;
    mounted = roster;
    $("staff-title").textContent = roster.changeable
      ? "Consultora TI"
      : roster.name;
    $("staff-selector").hidden = !roster.changeable;
    selector.value = String(roster.floor);
    message(roster.temporary);
    $("staff-confirm").hidden = true;
    $("staff-reset").hidden = false;
    unmount = mountStaffing($("staff-controls"), {
      base: roster.base,
      settings: roster.settings,
      onChange(next) {
        if (!dialog.open || active !== roster) return false;
        save(roster, next);
      },
    });
  }
  selector.replaceChildren(
    ...["Sede central", ...departments.map((d) => d.name)].map((name, i) => {
      const option = doc.createElement("option");
      option.value = String(i - 1);
      option.textContent = name;
      return option;
    }),
  );
  selector.onchange = () => {
    const n = Number(selector.value);
    if (
      !dialog.open ||
      !active.changeable ||
      !Number.isInteger(n) ||
      n < -1 ||
      n >= departments.length
    )
      return;
    visit(n);
    mount();
  };
  $("staff-open").onclick = () => {
    if (!active?.canConfigure || dialog.open) return;
    manual();
    mount();
    dialog.showModal();
  };
  $("staff-done").onclick = $("staff-close").onclick = () => dialog.close();
  dialog.onclose = () => {
    if (dialog.open) return;
    mounted = undefined;
    unmount?.();
    unmount = undefined;
  };
  $("staff-reset").onclick = () => {
    $("staff-reset").hidden = true;
    $("staff-confirm").hidden = false;
    $("staff-cancel").focus();
  };
  $("staff-cancel").onclick = () => {
    $("staff-reset").hidden = false;
    $("staff-confirm").hidden = true;
    $("staff-reset").focus();
  };
  $("staff-clear").onclick = () => {
    if (!dialog.open || $("staff-confirm").hidden) return;
    if (active !== mounted) {
      dialog.close();
      return;
    }
    save(mounted, capacity(mounted.base));
    mount();
    $("staff-reset").focus();
  };
  return {
    select,
    get open() {
      return dialog.open;
    },
  };
}
