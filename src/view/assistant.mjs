const cases = new Map([
  [
    "dev",
    [
      "Desarrollo",
      "Planifica la mejora de un formulario de alta móvil. Si falta el correo, conserva el nombre y muestra un aviso. Incluye dos pruebas de aceptación.",
    ],
  ],
  [
    "sysadmin",
    [
      "Sistemas",
      "Organiza un ensayo de recuperación de un inventario ficticio de 120 registros. La copia es de las 08:55 y la parada comienza a las 09:00. Define qué comprobar antes de reabrir.",
    ],
  ],
  [
    "soc",
    [
      "SOC",
      "Redacta el parte de un ejercicio defensivo con 12 eventos ficticios. Ocho son habituales y tres corresponden a mantenimiento. Deja EV-12 pendiente de revisión humana.",
    ],
  ],
  [
    "finance",
    [
      "Firma de inversión",
      "Prepara una conciliación ficticia con 12.000 € en acciones, 8.000 € en bonos y 4.000 € en efectivo. Compara con el cierre previo de 23.000 €, sin recomendaciones.",
    ],
  ],
  [
    "personal",
    [
      "Finanzas personales",
      "Comprueba el presupuesto mensual ficticio de un hogar con 2.100 € de ingresos y gastos de 900 €, 440 € y 200 €. Explica la diferencia frente a los 1.600 € previstos.",
    ],
  ],
  [
    "web",
    [
      "Agencia web",
      "Prepara el encargo de una portada para la panadería ficticia Miga de Alba. Destaca la masa madre y el pan recién hecho a las 08:00. Incluye una revisión para móvil.",
    ],
  ],
  [
    "consulting",
    [
      "Consultora TI",
      "Reparte el piloto de un portal de incidencias entre Desarrollo, Sistemas, SOC y Finanzas. Define un resultado verificable por equipo y una revisión conjunta con un límite de 1.800 €.",
    ],
  ],
]);
// HTML maxlength counts UTF-16 units. The API and notebook count code points.
function validText(value, max, min = 1) {
  if (typeof value !== "string" || !value.isWellFormed()) return false;
  const length = [...value].length;
  return length >= min && length <= max;
}
const errors = {
  INVALID: "Revisa los datos y la longitud de los textos.",
  LOCKED: "Acceso bloqueado. Vuelve a abrir el cuaderno o la conexión.",
  EXPIRED: "La autorización ha caducado. Vuelve a revisar el envío.",
  BUSY: "Hay otra petición en curso. Espera a que termine.",
  LIMIT:
    "Se alcanzó un límite. Reduce el contenido antes de volver a intentarlo.",
  AUTH: "Acceso denegado. Comprueba el enlace privado y, si usas NVIDIA, revisa la clave en la terminal.",
  RATE_LIMIT:
    "Se alcanzó el límite de solicitudes. Espera antes de volver a probar.",
  TIMEOUT: "Se agotó el tiempo de espera.",
  UNAVAILABLE:
    "No se pudo conectar. Comprueba el servicio y el enlace de la terminal.",
  INVALID_RESPONSE: "La respuesta del servicio no tiene el formato esperado.",
  CANCELLED: "Solicitud cancelada.",
  BAD_PASSWORD: "No se pudo abrir. Comprueba el nombre, la frase y la copia.",
  EXISTS: "Ese cuaderno ya existe. Ábrelo o restaura en otro perfil.",
  NOT_FOUND: "No se encontró el cuaderno o la nota en este navegador.",
  CONFLICT: "El cuaderno ha cambiado en otra pestaña. Vuelve a abrirlo.",
  STORAGE:
    "Almacenamiento local no disponible. Revisa los permisos de este navegador.",
};
const explain = (error, fallback) =>
  Object.hasOwn(errors, error?.message)
    ? errors[error.message]
    : errors[fallback];
const quota = " El envío podría haber consumido cuota.";
const modes = {
  efficient: [
    "Ahorro",
    "Respuesta breve con todas las notas únicas. El límite de salida depende del rol.",
  ],
  focus: [
    "Extractos",
    "Se pueden omitir párrafos de las notas largas. Revisa los extractos antes de enviar.",
  ],
  full: [
    "Completo",
    "Incluye todas las notas marcadas y permite una respuesta más extensa.",
  ],
};

function describeBudget(budget, payload, messages, ceiling) {
  const notes = payload.notes.map((note) => note.trim());
  const duplicates =
    payload.tokenMode === "full" ? 0 : notes.length - new Set(notes).size;
  if (
    !budget ||
    !Object.hasOwn(modes, budget.mode) ||
    budget.mode !== payload.tokenMode ||
    !Number.isSafeInteger(budget.maxTokens) ||
    budget.maxTokens < 1 ||
    budget.maxTokens > ceiling ||
    budget.inputChars !==
      messages.reduce((n, m) => n + [...m.content].length, 0) ||
    !Number.isSafeInteger(budget.fullInputChars) ||
    budget.fullInputChars < budget.inputChars ||
    budget.duplicateNotes !== duplicates ||
    (budget.mode === "full" &&
      (budget.maxTokens !== ceiling ||
        budget.fullInputChars !== budget.inputChars)) ||
    !Array.isArray(budget.excerptedNotes) ||
    budget.excerptedNotes.length > notes.length ||
    !budget.excerptedNotes.every(
      (n, i, indices) =>
        budget.mode === "focus" &&
        Number.isSafeInteger(n) &&
        n > (indices[i - 1] ?? 0) &&
        n <= notes.length &&
        notes.indexOf(notes[n - 1]) === n - 1,
    )
  )
    throw new Error("INVALID_RESPONSE");
  const {
    mode,
    maxTokens,
    inputChars,
    fullInputChars,
    duplicateNotes,
    excerptedNotes,
  } = budget;
  const saved = fullInputChars - inputChars;
  return [
    modes[mode][0] +
      " · " +
      inputChars +
      " caracteres de entrada" +
      (saved ? " (" + saved + " menos que en Completo)" : "") +
      ".",
    "Hasta " + maxTokens + " tokens de salida.",
    duplicateNotes === 1
      ? "Se excluye una nota duplicada."
      : duplicateNotes
        ? "Se excluyen " + duplicateNotes + " notas duplicadas."
        : "",
    excerptedNotes.length
      ? (excerptedNotes.length === 1
          ? "Se usan extractos de la nota "
          : "Se usan extractos de las notas ") +
        excerptedNotes.join(", ") +
        ". Revisa las omisiones marcadas con […]."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}
const validProfile = (p) =>
  p &&
  ["nvidia", "ollama", "lm-studio", "agent"].includes(p.id) &&
  ["label", "model", "origin"].every((k) => typeof p[k] === "string" && p[k]) &&
  Number.isSafeInteger(p.maxTokens) &&
  p.maxTokens > 0 &&
  p.maxTokens <= 1024 &&
  typeof p.remote === "boolean";

function takeAccess(page) {
  const params = new URLSearchParams(page.location.hash.slice(1));
  const values = params.getAll("access");
  if (!values.length) return null;
  page.history.replaceState(null, "", page.location.pathname);
  // Check decoded keys before accepting any code, regardless of their order.
  if (params.has("draft")) return { mixed: true };
  const valid = values.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(values[0]);
  return { code: valid ? values[0] : "" };
}

export async function mountAssistant({
  root = document,
  page = window,
  request = fetch,
  transfer,
  loadBrain = () => import("./brain.mjs"),
} = {}) {
  let session = takeAccess(page);
  if (transfer === undefined) {
    transfer = await import("./poc-handoff.mjs").catch(() => null);
    // A different link opened during the import supersedes the first one.
    if (page.location.hash) session = takeAccess(page);
  }
  const hash = page.location.hash.slice(1);
  const receiving =
    !session && (transfer ? transfer.isDraftLink() : hash.startsWith("draft="));
  if ((!receiving || !transfer) && !cases.has(hash) && hash)
    page.history.replaceState(null, "", page.location.pathname);
  const $ = (id) => root.getElementById(id);
  const text = (id, value) => {
    $(id).textContent = value;
  };
  const el = (tag, content) => {
    const node = root.createElement(tag);
    node.textContent = content;
    return node;
  };
  const bind = (id, fn) => {
    $(id).onclick = fn;
  };
  const close = (id) => {
    if ($(id).open) $(id).close();
  };
  const form = (id, fn) => {
    $(id).onsubmit = (e) => {
      e.preventDefault();
      return fn();
    };
  };
  let current = cases.has(hash) ? hash : "dev";
  let profile = null,
    active = null,
    approval = null,
    disposed = false,
    transferring = false,
    revision = 0;
  let book = null,
    name = "",
    generation = 0,
    searchId = 0,
    editId,
    mode,
    writing = false,
    opening = false;
  const selected = new Map();
  // Solo las notas con desplazamiento necesitan otra parada de teclado.
  const noteLayout = page.ResizeObserver
    ? new page.ResizeObserver((entries) => {
        for (const { target } of entries)
          target.tabIndex = target.scrollHeight > target.clientHeight ? 0 : -1;
      })
    : null;

  async function api(endpoint, body, signal) {
    const headers = {};
    if (session?.code && body?.provider !== "builtin")
      headers["X-Office-Session"] = session.code;
    if (body) headers["Content-Type"] = "application/json";
    const response = await request("/assistant/" + endpoint, {
      method: body ? "POST" : "GET",
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal,
      cache: "no-store",
      mode: "same-origin",
      redirect: "error",
      credentials: "omit",
      referrerPolicy: "same-origin",
    });
    const result = await response.json();
    if (!response.ok || result?.error)
      throw new Error(result?.error ?? "UNAVAILABLE");
    return result;
  }
  const local = () => $("provider").value === "builtin";
  const tokenMode = () => (local() ? undefined : $("token-mode").value);
  function showMode() {
    $("token-settings").hidden = local();
    $("token-hint").hidden = local();
    text("token-hint", local() ? "" : (modes[tokenMode()]?.[1] ?? ""));
  }
  function state() {
    $("send").disabled = !!active || !!approval;
    $("cancel").hidden = !active;
    $("request-form").setAttribute("aria-busy", String(!!active));
    text("action", local() ? "Generar plan" : "Revisar envío");
    const valid = validPrompt();
    $("to-office").disabled = !transfer || transferring || !valid;
    $("save-prompt").hidden = !book;
    $("save-prompt").disabled = !valid;
    $("save-answer").hidden = !book || $("result").hidden;
    text("count", [...$("prompt").value].length + " / 2000");
    const count = selected.size;
    text(
      "selection",
      count
        ? count === 1
          ? "1 nota adjunta"
          : count + " notas adjuntas"
        : "Sin notas adjuntas",
    );
    text("selected-count", count + " de 3 notas marcadas para este encargo.");
    $("unselect").disabled = !count;
  }
  function clearResult() {
    $("result").hidden = true;
    text("answer", "");
    text("usage", "");
    $("partial").hidden = true;
  }
  function dismissApproval() {
    approval = null;
    close("approval");
    $("messages").replaceChildren();
    text("destination", "");
    text("cost", "");
    text("budget", "");
  }
  function interrupt(message = "") {
    const uncertain = active?.external;
    active?.controller.abort();
    active = null;
    dismissApproval();
    text("notice", message + (uncertain ? quota : ""));
    state();
  }
  function changed() {
    revision++;
    $("locked").inert = false;
    text("draft-status", "");
    interrupt(
      active || approval
        ? "La solicitud anterior se canceló al modificar el encargo."
        : "",
    );
    clearResult();
    state();
  }
  function destination() {
    $("token-mode").value = "efficient";
    showMode();
    if (local())
      text(
        "connection",
        "Reglas locales sin clave ni conexión a un modelo. Consumo de 0 tokens.",
      );
    else if (profile)
      text(
        "connection",
        (profile.remote ? "Envío externo" : "Servicio local") +
          " · " +
          profile.origin +
          " · " +
          profile.model,
      );
    text(
      "policy",
      local()
        ? "Solo se incluyen el encargo y las notas marcadas."
        : "Podrás revisar todo el contenido antes de enviarlo.",
    );
    changed();
  }
  function validPrompt() {
    const value = $("prompt").value;
    return !!value.trim() && validText(value, 2000);
  }
  bind("to-office", async () => {
    if (!transfer || disposed || transferring || !validPrompt()) return;
    const stamp = revision;
    transferring = true;
    state();
    text("draft-status", "Esperando a la oficina…");
    let received = false;
    try {
      received = await transfer.sendDraft("office", {
        caseId: current,
        prompt: $("prompt").value,
      });
    } catch {
      // Keep the text available for an explicit retry.
    } finally {
      transferring = false;
      if (!disposed) state();
    }
    if (!disposed && revision === stamp)
      text(
        "draft-status",
        received
          ? "La oficina recibió el borrador en otra pestaña."
          : "No se pudo confirmar la entrega. Comprueba si el navegador permite abrir pestañas y vuelve a intentarlo.",
      );
  });
  function draft() {
    return {
      caseId: current,
      role: $("role").value,
      provider: $("provider").value,
      ...(!local() && { tokenMode: tokenMode() }),
      prompt: $("prompt").value.trim(),
      notes: [...selected.values()],
    };
  }
  function review(payload, result) {
    if (
      typeof result?.ticket !== "string" ||
      !result.ticket ||
      !Array.isArray(result.messages) ||
      !result.messages.length ||
      !result.messages.every(
        (m) => typeof m?.role === "string" && typeof m.content === "string",
      )
    )
      throw new Error("INVALID_RESPONSE");
    const details = describeBudget(
      result.budget,
      payload,
      result.messages,
      profile.maxTokens,
    );
    approval = { payload, ticket: result.ticket };
    text("budget", details);
    text(
      "destination",
      [profile.label, profile.model, profile.origin].join(" · "),
    );
    text(
      "cost",
      profile.remote
        ? "El texto saldrá de tu equipo. Puede consumir cuota del proveedor."
        : "El texto se enviará al servicio local seleccionado.",
    );
    const messages = $("messages");
    messages.replaceChildren();
    for (const message of result.messages)
      messages.append(
        el(
          "strong",
          message.role === "system"
            ? "Instrucciones del modelo"
            : "Contenido del encargo",
        ),
        el("pre", message.content),
      );
    $("approval").showModal();
    $("approval-title").focus();
    $("approval").scrollTop = 0;
  }
  async function run(confirmed) {
    if (active || approval || disposed) return;
    const payload = confirmed?.payload ?? draft();
    if (!validPrompt()) {
      text("notice", "Escribe un encargo de hasta 2000 caracteres.");
      $("prompt").focus();
      return;
    }
    if (!payload.notes.every((note) => validText(note, 6000))) {
      text(
        "notice",
        "Revisa las notas adjuntas. El máximo por nota es de 6000 caracteres.",
      );
      return;
    }
    const provider = payload.provider !== "builtin";
    if (provider && payload.provider !== profile?.id) {
      text("notice", errors.AUTH);
      return;
    }
    const preparing = provider && !confirmed;
    const job = {
      controller: new AbortController(),
      external: false,
    };
    active = job;
    clearResult();
    state();
    try {
      if (payload.notes.length) {
        const source = book,
          stamp = generation;
        const attachments = [...selected];
        const prompt = $("prompt").value;
        const stillCurrent = () =>
          active === job &&
          source === book &&
          stamp === generation &&
          prompt === $("prompt").value &&
          current === payload.caseId &&
          $("role").value === payload.role &&
          $("provider").value === payload.provider &&
          tokenMode() === payload.tokenMode &&
          selected.size === attachments.length &&
          attachments.every(([id, value]) => selected.get(id) === value);
        text("notice", "Comprobando las notas seleccionadas…");
        try {
          if (!source) throw new Error("LOCKED");
          const latest = await source.list(payload.caseId);
          if (!stillCurrent()) {
            if (active === job)
              interrupt("El encargo cambió. Vuelve a revisarlo.");
            return;
          }
          if (
            attachments.some(
              ([id, value]) =>
                !latest.some((note) => note.id === id && note.text === value),
            )
          )
            throw new Error("CONFLICT");
        } catch (error) {
          if (stillCurrent()) {
            memoryError(error);
            text("notice", explain(error, "STORAGE"));
          }
          return;
        }
      }
      job.external = provider && !preparing;
      text(
        "notice",
        preparing
          ? "Preparando la revisión…"
          : provider
            ? "Esperando respuesta…"
            : "Preparando el plan local…",
      );
      const output = await api(
        preparing ? "prepare" : "run",
        confirmed ? { ...payload, ticket: confirmed.ticket } : payload,
        job.controller.signal,
      );
      if (active !== job) return;
      text("notice", "");
      if (preparing) {
        review(payload, output);
        return;
      }
      if (typeof output?.text !== "string" || !output.text.trim())
        throw new Error("INVALID_RESPONSE");
      text("answer", output.text);
      const usage = output.usage;
      const tokens =
        Number.isSafeInteger(usage?.input) &&
        usage.input >= 0 &&
        Number.isSafeInteger(usage?.output) &&
        usage.output >= 0
          ? usage.input +
            " tokens de entrada" +
            (Number.isSafeInteger(usage.cachedInput) &&
            usage.cachedInput > 0 &&
            usage.cachedInput <= usage.input
              ? " (" + usage.cachedInput + " de caché)"
              : "") +
            " · " +
            usage.output +
            " de salida"
          : provider
            ? "Consumo no disponible"
            : "0 tokens de modelo";
      text("usage", [output.model, tokens].filter(Boolean).join(" · "));
      text(
        "partial",
        output.truncated
          ? provider
            ? "Respuesta incompleta. El modelo alcanzó el límite de salida." +
              (payload.tokenMode === "full"
                ? ""
                : " Puedes elegir Completo y revisar un nuevo envío.")
            : "El planificador local recortó una referencia a 600 caracteres."
          : "",
      );
      $("partial").hidden = !output.truncated;
      $("result").hidden = false;
      $("result").focus();
      $("result").scrollIntoView({ block: "nearest" });
    } catch (error) {
      if (active === job) {
        dismissApproval();
        const reason =
          provider && error?.message === "LIMIT"
            ? "Se alcanzó el límite de intentos o vistas previas. Comprueba la cuota disponible antes de volver a probar."
            : explain(error, "UNAVAILABLE");
        text("notice", reason + (job.external ? quota : ""));
      }
    } finally {
      if (active === job) {
        active = null;
        state();
      }
    }
  }
  form("request-form", () => run());
  bind("cancel", () =>
    interrupt("Solicitud cancelada. Puedes volver a probar cuando quieras."),
  );
  bind("decline", () => interrupt("Envío cancelado."));
  $("approval").oncancel = $("decline").onclick;
  bind("confirm-send", () => {
    const confirmed = approval;
    if (!confirmed) return;
    dismissApproval();
    if (JSON.stringify(confirmed.payload) !== JSON.stringify(draft())) {
      interrupt("El encargo cambió. Vuelve a revisarlo.");
      return;
    }
    return run(confirmed);
  });
  $("prompt").oninput = changed;
  $("role").onchange = changed;
  $("provider").onchange = destination;
  $("token-mode").onchange = () => {
    showMode();
    changed();
  };
  bind("example", () => {
    $("prompt").value = cases.get(current)[1];
    changed();
    $("prompt").focus();
  });
  bind("help", () => $("connections").showModal());
  bind("close-help", () => close("connections"));

  function clearAccess() {
    $("password").value = "";
    $("file").value = "";
    $("book-name").value = "";
    text("access-status", "");
    close("access");
    opening = false;
    $("access-submit").disabled = false;
  }
  function clearEditor() {
    editId = undefined;
    $("note").value = "";
    text("edit-status", "");
    close("edit");
  }
  function resetContext(lock) {
    $("token-mode").value = "efficient";
    showMode();
    generation++;
    searchId++;
    if (lock) {
      book?.lock();
      book = null;
      name = "";
    }
    writing = false;
    $("save-note").disabled = false;
    clearAccess();
    clearEditor();
    selected.clear();
    noteLayout?.disconnect();
    $("notes").replaceChildren();
    $("search").value = "";
    $("prompt").value = "";
    text("memory-status", "");
    text("scope", "");
    text("empty", "");
    $("workspace").hidden = !book;
    $("locked").hidden = !!book;
    $("lock").hidden = !book;
    changed();
  }
  function memoryError(error, id = "memory-status") {
    if (error?.message === "LOCKED" || error?.message === "CONFLICT") {
      resetContext(true);
      id = "memory-status";
    }
    text(id, explain(error, "STORAGE"));
  }
  function selectCase(id) {
    current = cases.has(id) ? id : "dev";
    $("case").value = current;
    $("guide").href = "/#" + current;
  }
  function chooseCase(id) {
    selectCase(id);
    $("guide").hidden = false;
    page.history.replaceState(null, "", page.location.pathname + "#" + current);
    resetContext(false);
    if (book) return refresh();
  }
  $("case").onchange = () => chooseCase($("case").value);
  bind("lock", () => {
    resetContext(true);
    text("memory-status", "Cuaderno bloqueado.");
    $("open-book").focus();
  });
  function shut() {
    disposed = true;
    session = null;
    profile = null;
    config?.abort();
    resetContext(true);
  }
  page.addEventListener("pagehide", shut);
  page.addEventListener("pageshow", (event) => {
    if (event.persisted) page.location.reload();
  });
  for (const [operation, label] of [
    ["create", "Crear cuaderno"],
    ["unlock", "Abrir cuaderno"],
    ["restore", "Restaurar copia"],
  ]) {
    bind(operation === "unlock" ? "open-book" : operation + "-book", () => {
      if ($("locked").inert) return;
      mode = operation;
      text("access-title", label);
      text("access-submit", label);
      $("file-label").hidden = operation !== "restore";
      $("file").required = operation === "restore";
      $("access").showModal();
      $("book-name").focus();
    });
  }
  bind("close-access", () => {
    generation++;
    clearAccess();
  });
  $("access").oncancel = $("close-access").onclick;
  form("access-form", async () => {
    if (book || opening) return;
    const stamp = ++generation;
    const slug = $("book-name").value,
      pass = $("password").value,
      action = mode,
      file = $("file").files[0];
    $("password").value = "";
    if (!/^[a-z][a-z0-9-]{0,47}$/.test(slug) || !validText(pass, 256, 12)) {
      text("access-status", errors.INVALID);
      return;
    }
    if (action === "restore" && (!file || file.size > 4 * 1024 * 1024)) {
      text("access-status", "Selecciona una copia de hasta 4 MiB.");
      return;
    }
    opening = true;
    $("access-submit").disabled = true;
    text("access-status", "Abriendo el cuaderno…");
    try {
      const { createBrain } = await loadBrain();
      const brain = createBrain();
      const data = action === "restore" ? await file.text() : null;
      if (stamp !== generation) return;
      if (action === "create" && (await brain.exists(slug)))
        throw new Error("EXISTS");
      if (stamp !== generation) return;
      const opened =
        action === "restore"
          ? await brain.restore(slug, pass, data)
          : await brain[action](slug, pass);
      if (stamp !== generation) {
        opened.lock();
        return;
      }
      book = opened;
      name = slug;
      clearAccess();
      $("locked").hidden = true;
      $("workspace").hidden = false;
      $("lock").hidden = false;
      state();
      $("new-note").focus();
      await refresh();
    } catch (error) {
      if (stamp === generation) memoryError(error, "access-status");
    } finally {
      if (stamp === generation) {
        opening = false;
        $("access-submit").disabled = false;
      }
    }
  });
  function noteButton(label, action) {
    const button = el("button", label);
    button.onclick = action;
    button.className = "subtle";
    return button;
  }
  async function useNote(note, version) {
    if (!book || version !== searchId) return;
    const value = note.text;
    if (!value.trim() || !validText(value, 2000)) {
      text(
        "memory-status",
        "El encargo admite hasta 2000 caracteres. Revisa la nota antes de usarla.",
      );
      return;
    }
    const stamp = revision;
    const previous = $("prompt").value;
    const unchanged = () =>
      version === searchId &&
      stamp === revision &&
      previous === $("prompt").value;
    try {
      const latest = await book.list(current);
      if (!unchanged()) return;
      if (!latest.some((item) => item.id === note.id && item.text === value))
        throw new Error("CONFLICT");
    } catch (error) {
      if (unchanged()) memoryError(error);
      return;
    }
    if (
      previous &&
      previous !== value &&
      !page.confirm(
        "¿Sustituir el borrador actual por esta nota? Se desmarcarán todas las notas adjuntas.",
      )
    )
      return;
    selected.clear();
    $("prompt").value = value;
    changed();
    text("memory-status", "");
    text(
      "draft-status",
      "Nota copiada al borrador. Puedes editarla antes de enviarla.",
    );
    $("prompt").focus();
    return refresh();
  }
  function noteRow(note) {
    const version = searchId;
    const row = el("li", "");
    const label = el("label", "");
    const mark = el("input", "");
    mark.type = "checkbox";
    mark.checked = selected.has(note.id);
    mark.onchange = () => {
      if (mark.checked && selected.size >= 3) {
        mark.checked = false;
        text(
          "memory-status",
          "Ya hay tres notas marcadas. Desmarca una antes de añadir otra.",
        );
        return;
      }
      if (mark.checked) selected.set(note.id, note.text);
      else selected.delete(note.id);
      text("memory-status", "");
      changed();
    };
    const content = el("span", note.text);
    content.tabIndex = 0;
    noteLayout?.observe(content);
    label.append(mark, content);
    const tools = el("div", "");
    tools.className = "row";
    tools.append(
      el("small", new Date(note.updatedAt).toLocaleDateString("es-ES")),
      noteButton("Editar", () => edit(note.text, note.id)),
      noteButton("Borrar", () => {
        if (page.confirm("¿Borrar esta nota del cuaderno?"))
          return write((b) => b.remove(current, note.id), "Nota borrada.");
      }),
      noteButton("Usar como encargo", () => useNote(note, version)),
    );
    row.append(label, tools);
    return row;
  }
  async function refresh() {
    if (!book) return;
    const id = ++searchId;
    text("scope", name + " · " + cases.get(current)[0]);
    const query = $("search").value.trim();
    noteLayout?.disconnect();
    $("notes").replaceChildren();
    if (!validText($("search").value, 6000, 0)) {
      text("empty", "Revisa la búsqueda. El máximo es de 6000 caracteres.");
      return;
    }
    text("empty", "Buscando notas…");
    try {
      const notes = await book.list(current, query);
      if (id !== searchId) return;
      text(
        "empty",
        notes.length
          ? ""
          : query
            ? "No hay coincidencias. Prueba con otra búsqueda."
            : "Todavía no hay notas para este caso.",
      );
      $("notes").append(...notes.map(noteRow));
    } catch (error) {
      if (id === searchId) {
        text("empty", "");
        memoryError(error);
      }
    }
  }
  $("search").oninput = refresh;
  bind("match", () => {
    $("search").value = $("prompt").value.trim();
    return refresh();
  });
  bind("unselect", () => {
    selected.clear();
    changed();
    return refresh();
  });
  function edit(value = "", id) {
    if (!book || writing) return;
    editId = id;
    $("note").value = value;
    text("edit-title", id === undefined ? "Nueva nota" : "Editar nota");
    text(
      "edit-status",
      !validText(value, 6000, 0)
        ? "Revisa el texto antes de guardarlo. El máximo es de 6000 caracteres."
        : "",
    );
    $("edit").showModal();
    $("note").focus();
  }
  bind("new-note", () => edit());
  bind("save-prompt", () => {
    if (validPrompt()) edit($("prompt").value);
  });
  bind("save-answer", () => edit($("answer").textContent));
  bind("close-edit", clearEditor);
  $("edit").oncancel = clearEditor;
  async function write(operation, success) {
    if (!book || writing) return;
    writing = true;
    $("save-note").disabled = true;
    const stamp = generation;
    try {
      await operation(book);
      if (stamp !== generation) return;
      clearEditor();
      $("search").value = "";
      if (selected.size) {
        selected.clear();
        changed();
      }
      text("memory-status", success);
      await refresh();
    } catch (error) {
      if (stamp === generation)
        memoryError(error, $("edit").open ? "edit-status" : "memory-status");
    } finally {
      if (stamp === generation) {
        writing = false;
        $("save-note").disabled = false;
      }
    }
  }
  form("note-form", () => {
    const value = $("note").value.trim();
    if (!value || !validText($("note").value, 6000)) {
      text("edit-status", errors.INVALID);
      return;
    }
    return write((b) => b.save(current, value, editId), "Nota guardada.");
  });
  bind("clear", () => {
    if (
      book &&
      page.confirm(
        "¿Vaciar todas las notas de " +
          cases.get(current)[0] +
          "? Esta acción no se puede deshacer.",
      )
    )
      return write(
        (b) => b.clear(current),
        "Se han vaciado las notas de este caso.",
      );
  });
  bind("backup", async () => {
    if (!book || writing) return;
    const stamp = generation;
    try {
      const copy = await book.backup();
      if (stamp !== generation) return;
      const link = el("a", "");
      link.download = name + ".json";
      link.href = URL.createObjectURL(
        new Blob([copy], { type: "application/json" }),
      );
      try {
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }
      text("memory-status", "Copia cifrada de todo el cuaderno preparada.");
    } catch (error) {
      if (stamp === generation) memoryError(error);
    }
  });

  let config;
  async function connect() {
    config?.abort();
    if (session?.mixed) {
      config = null;
      text(
        "draft-status",
        "No se pudo recibir el borrador. Abre por separado el enlace de la oficina y el de conexión.",
      );
      return;
    }
    const controller = new AbortController();
    config = controller;
    try {
      const { connection } = await api("config", null, controller.signal);
      if (disposed || config !== controller) return;
      if (session?.code !== "" && validProfile(connection)) {
        profile = connection;
        const option = el("option", profile.label + " · " + profile.model);
        option.value = profile.id;
        $("provider").append(option);
        text(
          "connection",
          "Planificador por reglas. También puedes elegir " +
            profile.label +
            " en Destino.",
        );
      } else if (session)
        text(
          "connection",
          "Enlace no válido. El planificador local sigue disponible. Revisa Conexiones.",
        );
    } catch {
      if (!disposed && config === controller)
        text(
          "connection",
          "No se pudo consultar la conexión. Comprueba el servidor local.",
        );
    }
  }
  bind("included", (event) => {
    event.preventDefault();
    $("memory").focus();
    $("memory").scrollIntoView({ block: "start" });
  });
  page.addEventListener("hashchange", () => {
    if (disposed) return;
    const target = page.location.hash.slice(1);
    const nextSession = takeAccess(page);
    if (!nextSession) return chooseCase(target);
    session = nextSession;
    profile = null;
    resetContext(true);
    const option = el("option", "Planificador local");
    option.value = "builtin";
    $("provider").replaceChildren(option);
    $("provider").value = "builtin";
    destination();
    return connect();
  });
  // Preserve the draft link and any typing while the module was loading.
  if (receiving) selectCase($("case").value);
  else chooseCase(current);
  destination();
  if (!transfer)
    text(
      "draft-help",
      "La transferencia entre pestañas no está disponible. Puedes seguir usando el asistente y tu cuaderno.",
    );

  // The local planner is ready before configuration or a draft arrives.
  $("loading").hidden = true;
  $("assistant").hidden = false;
  if (!receiving) return connect();

  const stamp = revision;
  // Wait for the case before opening a notebook dialog that a case change would clear.
  $("locked").inert = true;
  text("draft-status", "Recibiendo el borrador de la oficina…");
  const hasLocalWork = () =>
    $("case").value !== "dev" ||
    $("role").value !== "ceo" ||
    !local() ||
    $("prompt").value !== "";
  function applyDraft(draft) {
    if (
      disposed ||
      stamp !== revision ||
      (page.location.hash && page.location.hash !== "#" + hash) ||
      hasLocalWork()
    )
      return false;

    chooseCase(draft.caseId);
    $("prompt").value = draft.prompt;
    changed();
    text(
      "draft-status",
      "Borrador recibido. Puedes editarlo sin enviarlo a un modelo. Para guardarlo, abre o crea un cuaderno y pulsa «Guardar encargo».",
    );
    const applied = revision;
    $("prompt").focus();
    return (
      !disposed &&
      applied === revision &&
      $("case").value === draft.caseId &&
      $("prompt").value === draft.prompt.replace(/\r\n?/g, "\n")
    );
  }
  const received = await transfer
    ?.receiveDraft("assistant", applyDraft)
    .catch(() => null);
  $("locked").inert = false;
  if (disposed) return;
  $("guide").hidden = false;
  if (!received && stamp === revision) {
    text(
      "draft-status",
      hasLocalWork()
        ? "Se han conservado tus cambios. El borrador de la oficina no se aplicó."
        : "No se pudo recibir el borrador. Vuelve a intentarlo desde la oficina.",
    );
  }
}

if (typeof document !== "undefined") void mountAssistant();
