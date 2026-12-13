import { capacity } from "./staffing.mjs";
import { mountStaffing } from "./staffing-ui.mjs";
import { readNames, drawNames, changeSet } from "./editor.mjs";
import { connectProject, login } from "./studio-link.mjs";

const $ = (id) => document.getElementById(id);
const taskNames = {
  review: "En revisión",
  changes: "Cambios solicitados",
  accepted: "Aceptado",
};
const sex = { man: "Hombre", woman: "Mujer", nonbinary: "No binario" };

export function projectUI({ apply, clear, options, inspect }) {
  const local =
    location.protocol === "http:" && location.hostname === "127.0.0.1";
  const gate = $("project-gate"),
    picker = $("pick-desk"),
    editor = $("profile-editor");
  let link,
    resume,
    openFragment = false,
    state,
    draft,
    preview,
    active,
    scope,
    names = [],
    upload = 0,
    generation = 0,
    pendingLogin,
    closing = false,
    saving = false,
    unmount,
    pendingStaff;

  function clearStaffing() {
    unmount?.();
    unmount = pendingStaff = undefined;
    $("project-occupancy").textContent = "";
  }
  async function resize(next) {
    if (!state?.canEdit || !link || saving) return false;
    const current = link;
    pendingStaff = next;
    saving = editor.disabled = true;
    try {
      await current.saveStaffing(next);
      return link === current;
    } catch {
      return false;
    } finally {
      if (link === current) {
        pendingStaff = undefined;
        saving = editor.disabled = false;
      }
    }
  }
  function showStaffing(previous) {
    const settings = capacity(5, state.plan);
    if (!state.canEdit) {
      $("project-occupancy").textContent =
        state.plan.agents.length + " de " + settings.agentLimit + " agentes";
      return;
    }
    // El panel confirma su propia operación al resolver onChange.
    // Una plantilla llegada por otro cliente sí requiere un montaje nuevo.
    if (
      unmount &&
      JSON.stringify(settings) ===
        JSON.stringify(pendingStaff ?? capacity(5, previous))
    )
      return;
    clearStaffing();
    unmount = mountStaffing($("project-staffing"), {
      base: 5,
      settings,
      onChange: resize,
    });
  }

  function feedback(text = "", error = false) {
    $("editor-feedback").textContent = text;
    $("editor-feedback").classList.toggle("error", error);
  }
  function forgetFile() {
    upload++;
    names = [];
    $("txt-file").value = "";
    $("txt-names").textContent = "";
    $("name-import").open = false;
    $("name-mode").value = "combined";
  }
  function reset(previous) {
    const next = structuredClone(state.plan);
    // Aplicar solo los campos editados localmente sobre el plano vigente.
    if (previous) {
      for (const key of ["name", "theme"])
        if (draft[key] !== previous[key]) next[key] = draft[key];
      for (const agent of next.agents) {
        const before = previous.agents.find((row) => row.id === agent.id);
        const edit = draft.agents.find((row) => row.id === agent.id);
        if (!before || !edit) continue;
        for (const key of ["name", "gender", "look"])
          if ((edit[key] ?? null) !== (before[key] ?? null))
            agent[key] = edit[key];
      }
    }
    draft = next;
    preview = undefined;
    $("theme-office").value = draft.theme;
    $("name-office").value = draft.name;
    listDesks(previous ? Number(picker.value) : (active ?? 1));
    if (!previous) forgetFile();
    feedback();
  }
  function listDesks(desk) {
    picker.replaceChildren(
      ...draft.agents.map(
        (a) => new Option(a.title + " · " + a.name, String(a.desk)),
      ),
    );
    fill(desk);
  }
  function fill(desk) {
    picker.value = String(desk);
    const person = draft.agents.find((a) => a.desk === desk);
    $("agent-name").value = person.name;
    $("agent-look").value = person.look;
    $("agent-gender").value = person.gender ?? "";
  }
  function details(person) {
    active = person?.desk;
    $("edit-desk").hidden = !(person && state?.canEdit);
    const task = state?.tasks.find((t) => t.correlationId === state.run);
    const proof = task?.evidence
      .filter((e) => e.agentId === person?.agentId)
      .at(-1);
    $("evidence").textContent = person
      ? [sex[person.gender], proof?.result].filter(Boolean).join(" · ")
      : "";
  }
  function paint() {
    const plan = preview ?? state.plan;
    $("project-name").textContent = plan.name;
    $("office-title").textContent =
      scope + " · " + (preview ? "Vista previa" : plan.name);
    apply(plan, state.snapshot);
  }
  function receive(next) {
    if (!next)
      return lock(
        "Sin conexión o acceso. Comprueba tu sesión y vuelve a abrir el proyecto.",
      );
    const previous = state;
    state = next;
    $("studio").hidden = false;
    if (!previous) {
      $("studio").classList.remove("locked");
      gate.close();
      $("enter-office").disabled = false;
      options.setProject(scope);
      $("scope-note").textContent = local
        ? "Ejemplo local · Cambios en memoria."
        : next.canEdit
          ? "Puedes editar la oficina."
          : "Solo lectura · El manager edita los puestos.";
      editor.hidden = !next.canEdit;
      $("office-toggle").focus({ preventScroll: true });
    }
    const changed =
      JSON.stringify(previous?.plan) !== JSON.stringify(next.plan);
    if (changed || !unmount) showStaffing(previous?.plan);
    if (changed) {
      if (next.canEdit) {
        reset(previous?.plan);
        if (previous && !saving)
          feedback(
            "La oficina ha cambiado. Revisa los datos antes de guardar.",
          );
      }
    }
    if (JSON.stringify(previous?.tasks) !== JSON.stringify(next.tasks)) {
      $("choose-task").replaceChildren(
        ...next.tasks.map(
          (t, i) => new Option(i + 1 + " · " + t.summary, t.correlationId),
        ),
      );
    }
    const task = next.tasks.find((t) => t.correlationId === next.run);
    $("run-picker").hidden = !task;
    $("run-empty").hidden = !!task;
    $("choose-task").value = next.run ?? "";
    $("run-state").textContent = task
      ? taskNames[task.state] + " · " + task.summary
      : "";
    paint();
  }
  // Una respuesta anterior no puede montar la escena ni cerrar la sesión siguiente.
  function disconnect() {
    clearStaffing();
    generation++;
    pendingLogin?.abort();
    pendingLogin = undefined;
    link?.close();
    link = resume = undefined;
    openFragment = false;
  }
  function lock(message = "") {
    disconnect();
    state = preview = draft = active = scope = undefined;
    saving = false;
    editor.disabled = false;
    editor.hidden = true;
    $("studio").classList.add("locked");
    $("studio").hidden = false;
    if (!local) $("gate-project").value = "";
    options.close();
    clear();
    forgetFile();
    for (const id of [
      "gate-code",
      "name-office",
      "agent-name",
      "agent-gender",
      "agent-look",
      "theme-office",
    ])
      $(id).value = "";
    for (const id of [
      "pick-desk",
      "choose-task",
      "run-state",
      "office-title",
      "scope-note",
      "evidence",
      "editor-feedback",
    ])
      $(id).replaceChildren();
    $("project-name").textContent = "The AI Office";
    for (const id of ["enter-office", "gate-project", "gate-code"])
      $(id).disabled = closing;
    $("gate-feedback").textContent = closing ? "Cerrando sesión…" : message;
    if (!gate.open) gate.showModal();
    if (!closing) $("gate-project").focus();
  }
  async function enter() {
    if (!gate.open || closing || (!local && document.hidden)) return;
    disconnect();
    const ticket = generation;
    const id = $("gate-project").value.trim();
    if (
      !/^[a-z][a-z0-9-]{0,47}$/.test(id) ||
      (local && !["portal", "web"].includes(id))
    ) {
      $("gate-feedback").textContent = local
        ? "Elige portal o web."
        : "Comprueba el identificador de proyecto.";
      return;
    }
    $("enter-office").disabled = true;
    $("gate-feedback").textContent = "Abriendo oficina…";
    const code = $("gate-code").value;
    $("gate-code").value = "";
    try {
      if (!local && location.protocol !== "https:") throw new Error();
      if (!local && code) {
        pendingLogin = new AbortController();
        await login(code, pendingLogin.signal);
        if (ticket !== generation) return;
        pendingLogin = undefined;
      }
      scope = id;
      link = connectProject(
        id,
        (next) => {
          if (ticket === generation) receive(next);
        },
        { example: local },
      );
    } catch {
      if (ticket === generation)
        lock("No se pudo iniciar la sesión. Revisa el código de acceso.");
    }
  }
  function attempt(action) {
    return () => {
      if (!state?.canEdit || saving) return;
      try {
        action();
      } catch (e) {
        feedback(e.message, true);
      }
    };
  }
  function test() {
    changeSet(state.plan, draft);
    preview = structuredClone(draft);
    listDesks(Number(picker.value));
    paint();
    inspect(Number(picker.value));
    feedback("Vista previa sin guardar.");
  }
  function random(team) {
    const selected = draft.agents.filter(
      (a) => team || a.desk === Number(picker.value),
    );
    const taken = draft.agents
      .filter((a) => !selected.includes(a))
      .map((a) => a.name);
    const chosen = drawNames(
      names,
      taken,
      selected.length,
      $("name-mode").value === "exclusive",
    );
    selected.forEach((a, i) => {
      a.name = chosen[i];
      if (!team) a.look = (a.look + 1 + Math.floor(Math.random() * 7)) % 8;
    });
    fill(Number(picker.value));
    test();
  }
  for (const id of [
    "agent-name",
    "agent-look",
    "agent-gender",
    "theme-office",
    "name-office",
  ]) {
    $(id).oninput = () => {
      if (!draft) return;
      const person = draft.agents.find((a) => a.desk === Number(picker.value));
      person.name = $("agent-name")
        .value.trim()
        .normalize("NFC")
        .replace(/\s+/gu, " ");
      person.look = Number($("agent-look").value);
      person.gender = $("agent-gender").value || null;
      draft.theme = $("theme-office").value;
      draft.name = $("name-office")
        .value.trim()
        .normalize("NFC")
        .replace(/\s+/gu, " ");
      feedback("Cambios pendientes.");
    };
  }
  $("txt-file").onchange = async () => {
    const ticket = ++upload;
    const file = $("txt-file").files[0];
    names = [];
    $("txt-names").textContent = "";
    if (!file) return;
    try {
      const list = await readNames(file);
      if (upload !== ticket) return;
      names = list;
      $("txt-names").textContent =
        list.length + " sin repetir · " + list.join(", ");
    } catch (e) {
      if (upload === ticket) $("txt-names").textContent = e.message;
    }
  };
  $("randomize").onclick = attempt(() => random(false));
  $("random-team").onclick = attempt(() => random(true));
  $("preview-edit").onclick = attempt(test);
  $("cancel-edit").onclick = attempt(() => {
    reset();
    paint();
    feedback("Cambios descartados.");
  });
  $("save-edit").onclick = async () => {
    if (!state?.canEdit || saving) return;
    try {
      changeSet(state.plan, draft);
    } catch (e) {
      feedback(e.message, true);
      return;
    }
    const current = link;
    saving = editor.disabled = true;
    feedback("Guardando…");
    try {
      await current.save(draft);
      if (link !== current) return;
      saving = editor.disabled = false;
      reset();
      paint();
      feedback("Cambios guardados.");
      $("save-edit").focus({ preventScroll: true });
    } catch {
      if (link === current)
        lock(
          "No se pudo guardar. Vuelve a abrir la oficina para comprobar los cambios.",
        );
    }
  };
  $("edit-desk").onclick = () => {
    fill(active);
    options.show("project-panel");
    picker.focus();
  };
  picker.onchange = () => {
    fill(Number(picker.value));
    inspect(Number(picker.value));
  };
  $("choose-task").onchange = () => link.select($("choose-task").value);
  $("switch-project").onclick = () => lock();
  $("leave-project").onclick = async () => {
    if (!link || closing) return;
    // Un 204 pendiente todavía puede quitar la cookie. Ni siquiera offline
    // debe habilitar otra entrada hasta recibir la respuesta o agotar el plazo.
    closing = true;
    const pending = link.logout();
    link = undefined;
    lock();
    let message;
    try {
      await pending;
      message = "Sesión cerrada.";
    } catch {
      message = "No se pudo confirmar el cierre de sesión.";
    }
    closing = false;
    lock(message);
  };
  $("gate-form").onsubmit = (e) => {
    e.preventDefault();
    enter();
  };
  gate.oncancel = (e) => e.preventDefault();
  $("code-label").hidden = local;
  $("leave-project").hidden = local;
  if (local)
    $("gate-intro").textContent =
      "Ejemplo local · Elige portal o web para probar la oficina. Los cambios se conservan hasta parar el servidor.";
  const id = new URLSearchParams(location.hash.slice(1)).get("project");
  if (id) history.replaceState(null, "", location.pathname);
  lock();
  $("gate-project").value = id ?? (local ? "portal" : "");
  openFragment = !!id;
  if (id && (local || !document.hidden)) enter();

  if (!local)
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (pendingLogin || (link && !state)) return lock();
        if (!link) return;
        $("studio").hidden = true;
        clearStaffing();
        resume = link.suspend();
        link = undefined;
        // Detener la escena y el sonido sin destruir el formulario.
        clear();
        if (saving) {
          saving = editor.disabled = false;
          feedback("Comprueba los cambios antes de volver a guardar.");
        }
      } else if (resume) {
        link = resume();
        resume = undefined;
      } else if (openFragment) enter();
    });
  window.addEventListener("offline", () =>
    lock("Sin conexión. Vuelve a abrir la oficina al recuperar la red."),
  );
  window.addEventListener("pagehide", () => lock());
  return { details };
}
