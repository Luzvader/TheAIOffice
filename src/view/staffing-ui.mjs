import { capacity, MAX_AGENT_LIMIT } from "./staffing.mjs";
import { roomCounts, roomSummary } from "./site.mjs";

export function mountStaffing(host, { base, settings, onChange, draft }) {
  let current = capacity(base, settings);
  let live = true,
    busy = false;
  const doc = host.ownerDocument ?? document;
  function make(tag, part, caption) {
    const node = doc.createElement(tag);
    node.className = "staffing-" + part;
    node.dataset.staffing = part;
    if (caption !== undefined) node.textContent = caption;
    if (tag === "button") node.type = "button";
    return node;
  }
  function field(row, part, label, type = "number") {
    const box = make("label", "field");
    const input = make("input", part);
    input.type = type;
    input.autocomplete = "off";
    input.dir = "auto";
    if (type === "number") {
      input.min = "1";
      input.step = "1";
      input.inputMode = "numeric";
    }
    box.append(make("span", "caption", label), input);
    row.append(box);
    return input;
  }
  const panel = make("div", "panel");
  const heading = make("div", "heading");
  const count = make("strong", "count");
  const space = make("span", "space");
  heading.append(count, space);
  const meter = make("progress", "meter");
  meter.setAttribute("aria-label", "Puestos ocupados");
  const quota = make("div", "quota");
  const limit = field(quota, "limit", "Máximo de agentes");
  limit.max = String(MAX_AGENT_LIMIT);
  const save = make("button", "save", "Guardar límite");
  quota.append(save);
  const layout = make("p", "layout");
  layout.setAttribute("aria-live", "polite");
  const groups = make("div", "groups");
  const row = make("div", "row");
  const team = field(row, "team", "Equipo", "text");
  const size = field(row, "size", "Agentes");
  const add = make("button", "add", "Añadir agentes");
  const hint = make("p", "hint");
  const status = make("p", "status");
  status.setAttribute("role", "status");
  panel.append(heading, meter, quota, layout, groups, row, add, hint, status);
  host.replaceChildren(panel);

  const used = () => base + current.agentTeams.length;
  const free = () => current.agentLimit - used();
  function preview() {
    const n = Number(limit.value);
    const valid = Number.isInteger(n) && n >= used() && n <= MAX_AGENT_LIMIT;
    if (!valid) {
      layout.textContent =
        "Elige entre " + used() + " y " + MAX_AGENT_LIMIT + " puestos.";
      return;
    }
    const rooms = roomCounts(n);
    const caption = n === current.agentLimit ? "Plano actual" : "Al guardar";
    layout.textContent =
      caption +
      " · " +
      n +
      (n === 1 ? " puesto" : " puestos") +
      " · " +
      roomSummary(rooms);
  }
  limit.oninput = preview;
  function message(value, error = false) {
    status.textContent = value;
    status.dataset.error = String(error);
  }
  function controls() {
    panel.setAttribute("aria-busy", String(busy));
    save.disabled = limit.disabled = busy;
    team.disabled = size.disabled = add.disabled = busy || free() === 0;
    for (const chip of groups.children) chip.disabled = busy || free() === 0;
  }
  function draw(keepDraft = false) {
    const total = used();
    const left = free();
    count.textContent = total + " de " + current.agentLimit + " agentes";
    space.textContent =
      left === 1
        ? "1 plaza libre"
        : left > 0
          ? left + " plazas libres"
          : "Completa";
    meter.max = current.agentLimit;
    meter.value = total;
    limit.min = String(total);
    limit.value = String(current.agentLimit);
    preview();
    const teams = new Map();
    for (const name of current.agentTeams)
      teams.set(name, (teams.get(name) ?? 0) + 1);
    groups.replaceChildren(
      ...Array.from(teams, ([name, n]) => {
        const chip = make("button", "chip", name + " · " + n);
        chip.setAttribute(
          "aria-label",
          "Ampliar " + name + " · " + n + " agentes",
        );
        chip.onclick = () => {
          team.value = name;
          size.value = "1";
          size.focus();
        };
        return chip;
      }),
    );
    groups.hidden = !teams.size;
    let index = 1;
    const keys = new Set(
      Array.from(teams.keys(), (n) => n.toLocaleLowerCase("es")),
    );
    while (keys.has("equipo " + index)) index++;
    if (!keepDraft) team.value = "Equipo " + index;
    size.max = String(left);
    if (!keepDraft || size.value === "0")
      size.value = String(Math.min(3, left));
    hint.textContent = left
      ? "La primera persona de cada equipo nuevo lo coordina. Usa el mismo nombre para ampliarlo."
      : total < MAX_AGENT_LIMIT
        ? "Para añadir más agentes, sube el máximo y guarda el límite."
        : "Esta planta ha alcanzado el máximo de " +
          MAX_AGENT_LIMIT +
          " agentes.";
    controls();
  }
  async function commit(next, success) {
    busy = true;
    controls();
    message("Aplicando cambios…");
    try {
      const accepted = await onChange({
        ...next,
        agentTeams: [...next.agentTeams],
      });
      if (!live) return;
      if (accepted === false) throw new Error();
      const keepDraft = next.agentTeams.length === current.agentTeams.length;
      current = next;
      draw(keepDraft);
      message(success);
    } catch {
      if (live)
        message(
          "No se pudo aplicar el cambio. Comprueba la plantilla y vuelve a intentarlo.",
          true,
        );
    } finally {
      busy = false;
      if (live) controls();
    }
  }
  save.onclick = () => {
    if (!live || busy) return;
    const agentLimit = Number(limit.value);
    if (
      !Number.isInteger(agentLimit) ||
      agentLimit < used() ||
      agentLimit > MAX_AGENT_LIMIT
    ) {
      message(
        "Hay " +
          used() +
          " puestos ocupados. Elige un máximo entero entre " +
          used() +
          " y " +
          MAX_AGENT_LIMIT +
          ".",
        true,
      );
      limit.focus();
      return;
    }
    if (agentLimit === current.agentLimit) {
      message("El máximo ya es de " + agentLimit + " agentes.");
      return;
    }
    return commit(
      capacity(base, { agentLimit }, current),
      "Plano actualizado para " +
        agentLimit +
        (agentLimit === 1 ? " agente." : " agentes."),
    );
  };
  add.onclick = () => {
    if (!live || busy || !free()) return;
    if (Number(limit.value) !== current.agentLimit) {
      message("Guarda el nuevo límite antes de añadir agentes.", true);
      save.focus();
      return;
    }
    const n = Number(size.value);
    if (!Number.isInteger(n) || n < 1 || n > free()) {
      message(
        free() === 1
          ? "Queda una plaza. Añade 1 agente."
          : "Elige entre 1 y " + free() + " agentes.",
        true,
      );
      size.focus();
      return;
    }
    let next;
    try {
      next = capacity(
        base,
        { agentTeams: [...current.agentTeams, ...Array(n).fill(team.value)] },
        current,
      );
    } catch {
      message(
        "Escribe un nombre de equipo de 1 a 18 caracteres en una línea.",
        true,
      );
      team.focus();
      return;
    }
    return commit(
      next,
      next.agentTeams.at(-1) +
        " · " +
        (n === 1 ? "1 agente incorporado." : n + " agentes incorporados."),
    );
  };
  for (const input of [limit, team, size])
    input.onkeydown = (event) => {
      if (event.key !== "Enter" || event.isComposing || event.repeat) return;
      event.preventDefault();
      (input === limit ? save : add).onclick();
    };
  draw();
  // Si cambia la ocupación durante la edición, volver a validar el mismo
  // borrador sobre el nuevo límite. Los datos no se guardan al restaurarlo.
  if (draft) {
    limit.value = draft.limit;
    team.value = draft.team;
    if (draft.size !== "0") size.value = draft.size;
    preview();
  }
  return () => {
    if (!live) return;
    live = false;
    if (host.children[0] === panel) host.replaceChildren();
    return { limit: limit.value, team: team.value, size: size.value };
  };
}
