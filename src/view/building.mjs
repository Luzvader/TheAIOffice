import {
  actionsFor,
  acceptsWork,
  membersFor,
  changeSummary,
  categoryLabel,
  providerSummary,
} from "./floors.mjs";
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
  proposeChange: "Proponer cambio",
  consent: "Dar conformidad",
  confirmChange: "Confirmar cambio",
  rejectChange: "Rechazar cambio",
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
    f.items.some((i) => i.proposal)
      ? node("small", "Cambio pendiente", "waiting")
      : node(
          "small",
          (f.reportsTo ? "Sub-CEO " + f.number : "CEO") +
            " · " +
            open +
            " por hacer",
        ),
  );
  if (f.category)
    description.append(
      node(
        "small",
        categoryLabel(f.category) + (f.expired ? " · Caducado" : " · Temporal"),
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
  if (item.kind === "todo") tags.append(node("span", "TODO"));
  if (item.kind === "directive") tags.append(node("span", "Directriz"));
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
  if (item.proposal) {
    const stale =
      (f.expired && item.proposal.title !== null) ||
      (item.proposal.operator === null && board.members?.length);
    body.append(
      node(
        "p",
        stale
          ? "La propuesta ya no se puede aplicar. Recházala para preparar otra."
          : changeSummary(item.proposal, name),
        "decision",
      ),
    );
  }
  const buttons = node("div", undefined, "buttons");
  for (const action of actionsFor(board, f.rights, item)) {
    const control = button(
      labels[action],
      () => transition(action, item),
      ["accept", "consent", "confirmChange"].includes(action)
        ? "primary"
        : undefined,
    );
    control.dataset.key = action + "-" + item.id;
    buttons.append(control);
  }
  row.append(body);
  if (buttons.childElementCount) row.append(buttons);
  return row;
}
function providerCard(provider) {
  const summary = providerSummary(provider, name);
  const panel = node("div", summary, "decision");
  const controls = node("div", undefined, "buttons");
  for (const approve of [true, false]) {
    const label = approve ? "Autorizar alta" : "Descartar";
    const control = button(
      label,
      () =>
        ask(label, summary, label, () => () => ({
          action: "decideProvider",
          proposal: provider.id,
          approve,
        })),
      approve ? "primary" : undefined,
    );
    control.dataset.key = String(approve) + "-" + provider.id;
    controls.append(control);
  }
  panel.append(controls);
  return panel;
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
  if (f.available === false)
    $("#boss").textContent +=
      " · Sin operador habilitado para recibir encargos";
  if (f.specialty) $("#boss").textContent += " · " + f.specialty;
  if (f.category)
    $("#boss").textContent +=
      " · " +
      categoryLabel(f.category) +
      (f.expired
        ? " · Plazo finalizado. Solo se puede concluir el trabajo iniciado o trasladar pendientes."
        : " hasta el " + new Date(f.expiresAt).toLocaleString("es-ES"));
  $("#providers").hidden = !board.manager;
  $("#requests").replaceChildren(...(board.providers ?? []).map(providerCard));
  $("#new").hidden = f.expired || !f.rights.includes("create");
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
  $("#requests").replaceChildren();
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
    const result = await request(endpoint(), cmd);
    if (cmd.action === "route") selected = result.floor;
    dialog.close();
    if (cmd.action === "transfer") selected = cmd.target;
    if (cmd.action === "delegate") selected = cmd.floor;
    if (
      cmd.action === "open" ||
      (cmd.action === "decideProvider" && cmd.approve)
    )
      selected = board.floors.length;
    await refresh();
    if (board) $("#heading").focus({ preventScroll: true });
  } catch (error) {
    const text =
      error.message === "409"
        ? "Hay un duplicado o han cambiado el encargo o su destino. Revisa la versión actual."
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
      const specialty = field("Especialidad (opcional)", null, 50);
      specialty.required = false;
      specialty.oninput = null;
      const member = field("Acceso inicial", [
        ["", "Solo para mí"],
        ...members(),
      ]);
      return () => ({
        action: "open",
        name: title.value,
        specialty: specialty.value.trim() || undefined,
        member: member.value || undefined,
      });
    },
  );
}
function proposeProvider() {
  ask(
    "Nueva suboficina temporal",
    "El CEO preparará una propuesta. El plazo empezará cuando autorices el alta. El trabajo en curso se conservará al vencer.",
    "Preparar propuesta",
    () => {
      const category = field("Modalidad", [
        ["supplier", "Proveedor"],
        ["subcontractor", "Subcontrata"],
      ]);
      const title = field("Nombre de la suboficina", null, 50);
      const specialty = field("Especialidad", null, 50);
      const hours = field("Duración en horas");
      hours.type = "number";
      hours.min = 1;
      hours.max = 8760;
      hours.value = "24";
      const member = field("Acceso inicial", [
        ["", "Solo para mí"],
        ...members(),
      ]);
      return () => ({
        action: "proposeProvider",
        category: category.value,
        name: title.value,
        specialty: specialty.value,
        hours: Number(hours.value),
        member: member.value || undefined,
      });
    },
  );
}

function permissions() {
  const floor = selected;
  if (current().expired) {
    const assigned = board.grants
      .filter((g) => g.floor === floor)
      .map((g) => g.member);
    if (!assigned.length)
      return message("No hay accesos que retirar en esta planta.");
    return ask(
      "Retirar acceso",
      "El plazo ha terminado. Solo se pueden retirar accesos.",
      "Retirar acceso",
      () => {
        const member = field("Persona", members(assigned));
        return () => ({
          action: "grant",
          floor,
          member: member.value,
          rights: null,
        });
      },
    );
  }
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
function suggest(title, target) {
  const hint = node("output");
  const control = button(
    "Sugerir destino",
    async () => {
      if (!title.reportValidity() || busy) return;
      const summary = title.value;
      lock(true);
      try {
        const result = await request(endpoint(), {
          action: "suggestDestination",
          title: summary,
        });
        if (!dialog.open || !title.isConnected || title.value !== summary)
          return;
        const floor = board.floors.find((f) => f.number === result.floor);
        if (!floor) {
          hint.textContent =
            "Elige una planta. El CEO no ha encontrado una coincidencia única.";
          target.value = "";
          return;
        }
        target.value = String(floor.number);
        target.dataset.preview = target.value;
        hint.textContent =
          "Destino sugerido · " +
          level(floor) +
          ". Revisa el objetivo antes de asignarlo.";
      } catch {
        hint.textContent = "No se pudo consultar al CEO. Revisa la conexión.";
      } finally {
        lock(false);
      }
    },
    "suggest",
  );
  control.type = "button";
  function reset() {
    delete target.dataset.preview;
    hint.textContent = "";
  }
  title.addEventListener("input", () => {
    if (target.dataset.preview) target.value = "";
    reset();
  });
  target.onchange = reset;
  $("#fields").append(control, hint);
}

function add(delegate) {
  const floor = selected;
  ask(
    delegate ? "Asignar objetivo" : "Nueva tarea",
    delegate
      ? "El CEO buscará el nombre o la especialidad en el objetivo. Al asignarlo, se añadirá a la planta elegida sin interrumpir otras tareas."
      : "El texto se compartirá con quienes puedan ver " + current().name + ".",
    delegate ? "Asignar" : "Crear tarea",
    () => {
      const title = field(delegate ? "Objetivo" : "Tarea");
      const types = [
        ["task", "Tarea"],
        ["todo", "TODO"],
      ];
      if (delegate) types.push(["directive", "Directriz"]);
      const kind = field("Tipo", types);
      const target = delegate
        ? chooseFloor(board.floors.filter(acceptsWork))
        : null;
      if (target) {
        target.required = true;
        target.add(new Option("Elige una planta", ""), 0);
        if (!floor || !acceptsWork(current())) target.value = "";
        suggest(title, target);
      }
      const id = crypto.randomUUID();
      return () => {
        const entry = { id, title: title.value, kind: kind.value };
        if (target?.dataset.preview)
          return { ...entry, action: "route", target: Number(target.value) };
        return {
          ...entry,
          action: delegate ? "delegate" : "create",
          floor: target ? Number(target.value) : floor,
        };
      };
    },
  );
}
function transition(action, { floor, id, version, title, proposal }) {
  const base = { action, floor, id, version };
  if (action === "proposeChange") {
    ask(
      labels[action],
      "En curso · " +
        title +
        "\nLa propuesta no interrumpe el trabajo. Solo se aplicará cuando estén las aprobaciones necesarias.",
      "Enviar propuesta",
      () => {
        if (current().expired) {
          $("#hint").textContent +=
            "\nHa vencido el plazo. Solo puedes proponer devolver el encargo a pendientes.";
          return () => ({ ...base, change: "release" });
        }
        const change = field("Acción", [
          ["revise", "Actualizar objetivo"],
          ["release", "Liberar y devolver a pendientes"],
        ]);
        const next = field("Nuevo objetivo");
        change.onchange = () => {
          next.parentElement.hidden = next.disabled =
            change.value === "release";
        };
        return () => ({
          ...base,
          change: change.value,
          ...(next.disabled ? {} : { title: next.value }),
        });
      },
    );
  } else if (["consent", "confirmChange", "rejectChange"].includes(action)) {
    ask(
      labels[action],
      "En curso · " + title + "\n" + changeSummary(proposal, name),
      labels[action],
      () => () => ({ ...base, proposal: proposal.id }),
    );
  } else if (action === "transfer") {
    ask(
      "Delegar al CEO",
      title +
        "\nSe moverá el encargo a la planta elegida, sin crear una copia.",
      "Mover objetivo",
      () => {
        const target = chooseFloor(
          board.floors.filter((f) => f.number !== floor && acceptsWork(f)),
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
$("#provider").onclick = proposeProvider;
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
