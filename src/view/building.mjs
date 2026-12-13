import { actionsFor, membersFor } from "./floors.mjs";
const $ = (selector) => document.querySelector(selector);
const dialog = $("dialog");
const form = $("form");
const project = $("#project");
const profile = $("#profile");
const users = new Map([
  ["ines", "Inés"],
  ["leo", "Leo"],
  ["eva", "Eva"],
]);
const name = (id) => users.get(id) ?? id;
const status = {
  pending: "Pendiente",
  running: "En curso",
  review: "En revisión",
  done: "Terminada",
};
const labels = {
  start: "Empezar",
  submit: "Enviar a revisión",
  accept: "Aprobar",
  correct: "Pedir cambios",
  release: "Liberar",
  transfer: "Delegar",
  withdraw: "Retirar de revisión",
  finish: "Cerrar sin revisión",
};
const rights = {
  create: "Crear tareas",
  work: "Trabajar en tareas",
  review: "Revisar entregas",
};
let board,
  csrf,
  selected = 0,
  busy = false,
  generation = 0;

function node(tag, text, style) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (style) element.className = style;
  return element;
}
function button(text, run, style) {
  const control = node("button", text, style);
  control.onclick = run;
  return control;
}
function current() {
  return board.floors.find((f) => f.number === selected) ?? board.floors[0];
}
function level(f) {
  return "Planta " + f.number + " · " + f.name;
}
function boss(f) {
  return f.reportsTo
    ? "Sub-CEO " + f.number + " · Depende del CEO principal"
    : "CEO principal";
}
function floorButton(f) {
  const control = button(
    "",
    () => {
      selected = f.number;
      render();
      $("#heading").focus();
    },
    "floor",
  );
  const description = node("span");
  const open = f.items.filter((i) => i.state !== "done").length;
  description.append(
    node("small", "Planta " + f.number),
    node("b", f.name),
    node(
      "small",
      (f.reportsTo ? "Sub-CEO " + f.number : "CEO") +
        " · " +
        open +
        " por hacer",
    ),
  );
  control.append($("#room").content.cloneNode(true), description);
  if (f.number === selected) control.setAttribute("aria-current", "true");
  control.dataset.key = "floor-" + f.number;
  return control;
}
function card(item, f) {
  const row = node("article");
  const body = node("div", undefined, "card");
  const tags = node("div", undefined, "tags");
  tags.append(node("span", status[item.state], item.state));
  if (item.objective)
    tags.append(
      node("b", f.reportsTo ? "CEO → Sub-CEO " + f.number : "Objetivo del CEO"),
    );
  const text = ["De " + name(item.author)];
  if (item.worker) text.push("A cargo de " + name(item.worker));
  if (item.reviewer) text.push("Revisión de " + name(item.reviewer));
  else if (item.state === "done") text.push("Sin revisión");
  body.append(
    tags,
    node("h3", item.title),
    node("div", text.join(" · "), "meta"),
  );
  if (item.note) body.append(node("p", item.note));
  const buttons = node("div", undefined, "buttons");
  for (const action of actionsFor(board, f.rights, item)) {
    const control = button(
      labels[action],
      () => transition(action, item),
      action === "accept" ? "primary" : undefined,
    );
    control.dataset.key = action + "-" + item.id;
    buttons.append(control);
  }
  row.append(body);
  if (buttons.childElementCount) row.append(buttons);
  return row;
}
function render() {
  const focus = document.activeElement.dataset.key;
  const f = current();
  selected = f.number;
  profile.value = board.user;
  project.value = board.project;
  project.hidden = !board.manager;
  const items = board.floors.flatMap((f) => f.items);
  const completed = items.filter((i) => i.state === "done").length;
  $("h1").textContent = project.value === "atlas" ? "Atlas" : "Portal";
  $("#summary").textContent =
    completed +
    " de " +
    items.length +
    " terminadas · " +
    items.filter((i) => i.state === "running").length +
    " en curso";
  $("#tower").replaceChildren(
    ...board.floors.slice().reverse().map(floorButton),
  );
  $("#level").textContent = "Planta " + f.number;
  $("#heading").textContent = f.name;
  $("#boss").textContent = boss(f) + (f.rights.length ? "" : " · Solo lectura");
  if (board.manager) {
    const audience = f.number
      ? board.grants
          .filter((g) => g.floor === f.number)
          .map((g) => name(g.member))
      : board.members.map(name);
    $("#boss").textContent += audience.length
      ? " · Con " + audience.join(", ")
      : " · Solo tú";
  }
  $("#new").hidden = !f.rights.includes("create");
  $("#open").hidden = $("#assign").hidden = !board.manager;
  $("#access").hidden = !board.manager || !board.members.length;
  $("#suggestion").hidden = !board.suggestion;
  if (board.suggestion)
    $("#suggestion p").textContent =
      "Quedan " +
      board.suggestion.pending +
      " tareas pendientes en Principal. Puedes crear una planta y delegar las que sean independientes.";
  const cards = f.items.map((item) => card(item, f));
  $("#items").replaceChildren(
    ...(cards.length
      ? cards
      : [node("p", "Aún no hay encargos en esta planta.")]),
  );
  $("#office").hidden = false;
  if (focus)
    ($('[data-key="' + focus + '"]') ?? $("#heading")).focus({
      preventScroll: true,
    });
}

async function request(path, data) {
  const options = { signal: AbortSignal.timeout(7000) };
  if (data)
    Object.assign(options, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Office-CSRF": path === "/login" ? "login" : csrf,
      },
      body: JSON.stringify(data),
    });
  const res = await fetch(path, options);
  if (!res.ok) throw new Error(String(res.status));
  if (!data && path === endpoint()) {
    return {
      snapshot: await res.json(),
      token: res.headers.get("X-Office-CSRF"),
    };
  }
  return res.json();
}
const endpoint = () => "/projects/" + project.value + "/floors";
function clear() {
  dialog.close();
  $("#hint").textContent =
    $("#boss").textContent =
    $("#heading").textContent =
      "";
  $("#office").hidden = true;
  $("#fields").replaceChildren();
  $("#items").replaceChildren();
  $("#tower").replaceChildren();
  board = undefined;
  selected = 0;
}
async function refresh() {
  const ticket = ++generation;
  try {
    const { snapshot: next, token } = await request(endpoint());
    if (ticket !== generation) return;
    if (!token) throw new Error("Missing session");
    // Una pestaña puede haber cambiado la sesión compartida entre dos sondeos.
    if (csrf !== token) dialog.close();
    csrf = token;
    if (JSON.stringify(board) !== JSON.stringify(next)) {
      if (
        dialog.open &&
        (board.user !== next.user ||
          board.manager !== next.manager ||
          !next.floors.some(
            (f) =>
              f.number === selected &&
              JSON.stringify(f.rights) === JSON.stringify(current().rights),
          ) ||
          JSON.stringify(board.members) !== JSON.stringify(next.members) ||
          JSON.stringify(board.grants) !== JSON.stringify(next.grants))
      )
        dialog.close();
      board = next;
      render();
    }
    if ($("#status").dataset.retry) message("");
  } catch {
    if (ticket !== generation) return;
    clear();
    message(
      "No se pudo actualizar la oficina. Comprueba tu conexión o vuelve a entrar.",
      true,
    );
  }
}
function message(text, retry = false) {
  const output = $("#status");
  output.textContent = text;
  delete output.dataset.retry;
  if (retry) {
    output.dataset.retry = "true";
    output.append(
      " ",
      button("Volver a entrar", () => enter(true)),
    );
  }
}
function lock(value) {
  busy = profile.disabled = project.disabled = $("#confirm").disabled = value;
}
async function enter(login) {
  if (busy) return;
  ++generation;
  lock(true);
  clear();
  message("");
  try {
    if (login) {
      csrf = (await request("/login", { code: profile.value })).csrf;
      project.value = "portal";
    } else if (!csrf) {
      try {
        csrf = (await request("/session")).csrf;
      } catch {
        csrf = (await request("/login", { code: profile.value })).csrf;
      }
    }
    await refresh();
  } catch {
    message("No se pudo iniciar la sesión de prueba.", true);
  } finally {
    lock(false);
  }
}
async function send(cmd) {
  if (busy) return;
  ++generation;
  lock(true);
  message("");
  try {
    await request(endpoint(), cmd);
    dialog.close();
    if (cmd.action === "transfer") selected = cmd.target;
    if (cmd.action === "delegate") selected = cmd.floor;
    if (cmd.action === "open") selected = board.floors.length;
    await refresh();
    if (board) $("#heading").focus({ preventScroll: true });
  } catch (error) {
    const text =
      error.message === "409"
        ? "El nombre ya existe o el encargo ha cambiado. Revisa la versión actual."
        : "No se ha podido confirmar el cambio. Revisa el acceso y la conexión.";
    if (dialog.open) $("#error").textContent = text;
    else message(text);
    await refresh();
  } finally {
    lock(false);
  }
}

function field(title, options, limit = 160) {
  const label = node("label", title);
  const input = node(options ? "select" : limit > 160 ? "textarea" : "input");
  if (options)
    for (const [id, value] of options) input.add(new Option(value, id));
  else {
    input.required = true;
    input.maxLength = limit;
    input.oninput = () =>
      input.setCustomValidity(input.value.trim() ? "" : "Escribe un texto.");
  }
  label.append(input);
  $("#fields").append(label);
  return input;
}
function ask(title, hint, submit, build) {
  if (busy) return;
  $("#dialogTitle").textContent = title;
  $("#hint").textContent = hint;
  $("#fields").replaceChildren();
  $("#error").textContent = "";
  $("#confirm").textContent = submit;
  const read = build();
  form.onsubmit = (event) => {
    event.preventDefault();
    send(read());
  };
  dialog.showModal();
}
function members(list = board.members) {
  return list.map((id) => [id, name(id)]);
}
function openFloor() {
  ask(
    "Nueva planta",
    "Cada planta tendrá un sub-CEO propio. La persona que elijas podrá crear y realizar tareas. Puedes ajustar sus permisos después.",
    "Crear planta",
    () => {
      const title = field("Nombre de la planta", null, 50);
      const member = field("Acceso inicial", [
        ["", "Solo para mí"],
        ...members(),
      ]);
      return () => ({
        action: "open",
        name: title.value,
        member: member.value || undefined,
      });
    },
  );
}
function permissions() {
  const floor = selected;
  ask(
    "Permisos · " + current().name,
    floor
      ? "Sin acciones marcadas, la persona solo podrá leer. Quita el acceso para ocultar la planta."
      : "Todos los miembros del proyecto pueden ver la planta principal.",
    "Guardar permisos",
    () => {
      const member = field("Persona", members(membersFor(board, floor)));
      const boxes = new Map();
      function check(id, text) {
        const label = node("label");
        const input = node("input");
        input.type = "checkbox";
        label.append(input, text);
        $("#fields").append(label);
        boxes.set(id, input);
        return input;
      }
      const see = floor ? check("see", "Ver la planta") : null;
      for (const [id, text] of Object.entries(rights)) check(id, text);
      function enable() {
        for (const id of Object.keys(rights))
          boxes.get(id).disabled = see && !see.checked;
      }
      member.onchange = () => {
        const grant = board.grants.find(
          (g) => g.floor === floor && g.member === member.value,
        );
        if (see) see.checked = !!grant;
        for (const id of Object.keys(rights))
          boxes.get(id).checked = !!grant?.rights.includes(id);
        enable();
      };
      if (see) see.onchange = enable;
      member.onchange();
      return () => ({
        action: "grant",
        floor,
        member: member.value,
        rights:
          see && !see.checked
            ? null
            : Object.keys(rights).filter((id) => boxes.get(id).checked),
      });
    },
  );
}
function chooseFloor(levels) {
  const target = field(
    "Planta de destino",
    levels.map((f) => [f.number, level(f)]),
  );
  if (levels.some((f) => f.number === selected))
    target.value = String(selected);
  return target;
}
function add(delegate) {
  const floor = selected;
  ask(
    delegate ? "Asignar objetivo" : "Nueva tarea",
    delegate
      ? "El CEO principal enviará el objetivo a la dirección de la planta elegida."
      : "El texto se compartirá con quienes puedan ver " + current().name + ".",
    delegate ? "Asignar" : "Crear tarea",
    () => {
      const title = field(delegate ? "Objetivo" : "Tarea");
      const target = delegate ? chooseFloor(board.floors) : null;
      const id = crypto.randomUUID();
      return () => ({
        action: delegate ? "delegate" : "create",
        title: title.value,
        floor: target ? Number(target.value) : floor,
        id,
      });
    },
  );
}
function transition(action, { floor, id, version, title }) {
  const base = { action, floor, id, version };
  if (action === "transfer") {
    ask(
      "Delegar al CEO",
      title +
        "\nSe moverá el encargo a la planta elegida, sin crear una copia.",
      "Mover objetivo",
      () => {
        const target = chooseFloor(
          board.floors.filter((f) => f.number !== floor),
        );
        return () => ({ ...base, target: Number(target.value) });
      },
    );
  } else if (["submit", "correct", "finish"].includes(action)) {
    ask(labels[action], title, labels[action], () => {
      const note = field(
        action === "correct" ? "Cambios necesarios" : "Resultado compartido",
        null,
        500,
      );
      return () => ({ ...base, note: note.value });
    });
  } else send(base);
}
$("#open").onclick = $("#split").onclick = openFloor;
$("#access").onclick = permissions;
dialog.onclose = () => {
  $("#hint").textContent = $("#dialogTitle").textContent = "";
  $("#fields").replaceChildren();
  form.onsubmit = null;
};
$("#cancel").onclick = () => dialog.close();
$("#assign").onclick = () => add(true);
$("#new").onclick = () => add(false);
profile.onchange = () => enter(true);
project.onchange = () => enter(false);
await enter(false);
let polling = false;
setInterval(async () => {
  if (!busy && !polling && !document.hidden) {
    polling = true;
    try {
      await refresh();
    } finally {
      polling = false;
    }
  }
}, 2000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !busy) refresh();
});
