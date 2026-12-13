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
  const message = (temporary) => {
    $("staff-persistence").textContent = temporary
      ? "Sin almacenamiento. Los ajustes duran hasta que recargues esta página."
      : "Esta pestaña conserva solo el límite y los nombres de equipo de la demo. Usa datos ficticios.";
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
    if (!rosters.has(key))
      rosters.set(key, load(key, story.id === "dev" && floor === 0 ? 1 : 5));
    const roster = rosters.get(key);
    const limit = roster.settings.agentLimit;
    if (roster.site?.limit !== limit)
      roster.site = officeLayout("demo/office/" + story.id, limit, floor + 1);
    return roster;
  }
  function select(story, team, scene, interactive) {
    const floor = officeLevel(story, team, scene);
    active = office(story, floor);
    active.floor = floor;
    active.changeable = interactive && story.id === "consulting";
    active.name =
      floor < 0
        ? story.id === "consulting"
          ? "Sede central"
          : story.label
        : "Suboficina de " + team.floor;
    const { base, settings } = active;
    const people = extraStaff(base, settings);
    const count = String(base + people.length) + "/" + settings.agentLimit;
    $("staff-count").textContent = count;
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
      used: base + people.length,
      extras: people,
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
