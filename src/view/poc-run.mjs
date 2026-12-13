import { projectRun, projectReport } from "./poc-timeline.mjs";
import { teamFor } from "./poc-lab.mjs";
import { staff } from "./day.mjs";

// The same physical desks can belong to distinct teams on other floors.
const floorNames = [
  ["Vera", "Celia", "Mara", "Raúl", "Ada"],
  ["Vera", "Lara", "Pau", "Teo", "Ada"],
  ["Vera", "Eva", "Álex", "Mar", "Ada"],
  ["Vera", "Dani", "Sara", "Jaime", "Ada"],
];
export function projectTeam(story, step) {
  const team = teamFor(
    story,
    { id: step?.floor === undefined ? "project" : "work" },
    { floor: step?.floor },
  );
  if (story.id === "consulting" && team.location)
    team.names = floorNames[step.floor];
  return team;
}

function saveFile(name, type, text) {
  const url = URL.createObjectURL(
    new Blob([text], { type: type + ";charset=utf-8" }),
  );
  try {
    const a = document.createElement("a");
    a.download = name;
    a.href = url;
    a.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function mountProject({
  document: doc,
  reduced,
  briefFor,
  planProject,
  showScene,
  showPreview,
  siteDocument,
  sendDraft,
  download = saveFile,
  syncMotion = () => {},
}) {
  const $ = (id) => doc.getElementById(id);
  const text = (id, value) => {
    $(id).textContent = value;
  };
  const bind = (id, fn) => {
    $(id).onclick = fn;
  };
  const prompt = $("project-prompt");
  const rail = $("run-rail");
  const status = $("transfer-status");
  let story,
    brief,
    run = null,
    last,
    previous,
    savedPrompt,
    transfer,
    preview;
  const speaker = (step) => {
    const person = staff[step.actor - 1];
    const team = projectTeam(story, step);
    const name = team.roles?.[step.actor - 1] ?? person.title;
    return [team.names?.[step.actor - 1] ?? person.name, team.location, name]
      .filter(Boolean)
      .join(" · ");
  };
  function validate() {
    const plan = planProject(story.id, prompt.value);
    const invalid = !!plan.error;
    $("begin-project").disabled = invalid;
    prompt.setAttribute("aria-invalid", String(invalid));
    $("interpretation").dataset.invalid = String(invalid);
    text("check-label", invalid ? "Revisa el prompt" : "Requisito detectado");
    text("project-check", plan.error ?? plan.summary);
    text("prompt-length", [...prompt.value].length + " / 2000");
    const externalOK =
      prompt.value.trim() &&
      prompt.value.isWellFormed() &&
      [...prompt.value].length <= 2000;
    $("send-prompt").disabled = !!transfer || !externalOK;
    text(
      "change-label",
      prompt.value === brief.alternative
        ? savedPrompt === undefined
          ? "Volver al ejemplo"
          : "Recuperar mi prompt"
        : prompt.value === brief.prompt
          ? brief.change
          : "Usar ejemplo alternativo",
    );
    return plan;
  }
  function fill(value) {
    status.textContent = "";
    prompt.value = value;
    validate();
  }
  function resetTransfer() {
    transfer = null;
    status.textContent = "";
    $("share-report").disabled = false;
  }
  function focus(id) {
    $(id).focus({ preventScroll: true });
  }
  function draft() {
    run = null;
    preview = null;
    resetTransfer();
    $("project-draft").hidden = false;
    $("project-work").hidden = true;
    rail.hidden = true;
    rail.replaceChildren();
    text("record-content", "");
    text("run-previous", "");
    validate();
    showScene(null);
  }
  function select(next, incoming) {
    if (story === next && incoming === undefined) return resume();
    story = next;
    brief = briefFor(story.id);
    savedPrompt = undefined;
    last = previous = null;
    text("project-feature", brief.feature);
    text("project-title", brief.title);
    text("project-lesson", brief.lesson);
    text("project-hint", brief.hint);
    prompt.value = incoming ?? brief.prompt;
    draft();
    if (incoming !== undefined)
      status.textContent =
        "Prompt recibido del asistente. Revísalo antes de iniciar.";
    text("announce", story.label + ". " + brief.feature + ". " + brief.lesson);
  }
  function resume() {
    if (!run) draft();
    else {
      run.manual();
      render();
    }
  }
  function edit() {
    draft();
    focus("project-prompt");
    prompt.scrollIntoView({ block: "nearest" });
  }
  function begin() {
    if (run) return;
    const plan = validate();
    if (plan.error) {
      focus("project-prompt");
      return;
    }
    resetTransfer();
    previous = last;
    run = projectRun(plan, reduced());
    $("project-draft").hidden = true;
    $("project-work").hidden = false;
    rail.replaceChildren(
      ...plan.steps.map((step, i) => {
        const button = doc.createElement("button");
        button.title = step.title;
        button.setAttribute("aria-label", String(i + 1) + ". " + step.title);
        const n = doc.createElement("span");
        n.textContent = String(i + 1).padStart(2, "0");
        const label = doc.createElement("b");
        label.textContent = step.label;
        button.append(n, label);
        button.onclick = () => {
          if (run.seek(i)) render();
        };
        return button;
      }),
    );
    render();
    focus("run-title");
    rail.scrollIntoView({ block: "nearest" });
  }
  function evidence(step) {
    text("run-artifact", step.artifact);
    $("run-rows").replaceChildren(
      ...step.rows.map(([label, value]) => {
        const row = doc.createElement("div");
        const key = doc.createElement("dt");
        key.textContent = label;
        const item = doc.createElement("dd");
        item.textContent = value;
        row.append(key, item);
        return row;
      }),
    );
    $("inspect-project").hidden = !step.preview;
    preview = null;
    if (step.preview) {
      text(
        "inspect-project",
        (step.preview.type === "signup" ? "Probar alta" : "Abrir web") +
          " · v" +
          step.preview.version,
      );
      $("view-second").hidden = step.preview.version !== 2;
    }
  }
  function updateTime() {
    const remaining = run?.remaining;
    const label = remaining ? "Siguiente en " + remaining + " s" : "";
    const indicator = $("countdown");
    if (indicator.textContent !== label) indicator.textContent = label;
    if (indicator.hidden === !!label) indicator.hidden = !label;
  }
  function controls() {
    if (!run) return;
    updateTime();
    const { auto, paused, waiting, complete } = run;
    $("run-auto").hidden = waiting || complete;
    $("run-auto").setAttribute("aria-checked", String(auto && !paused));
    $("auto-icon").setAttribute(
      "href",
      auto && !paused ? "#i-pause" : "#i-play",
    );
    text(
      "run-auto-text",
      auto && !paused ? "Pausar avance" : "Avance automático",
    );
  }
  function showVersion(version, manual = true) {
    const data = run?.current.preview;
    if (!data || ![1, 2].includes(version) || version > data.version) return;
    if (manual) run.manual();
    controls();
    preview = { ...data, version };
    showPreview(preview);
    $("view-first").setAttribute("aria-pressed", String(version === 1));
    $("view-second").setAttribute("aria-pressed", String(version === 2));
    text("inspect-project", "Ver la oficina");
  }
  function returnScene() {
    if (!preview) return;
    showPreview(null);
    evidence(run.current);
    focus("inspect-project");
  }
  function render() {
    rail.hidden = false;
    const { current: step, index, plan, waiting, complete } = run;
    const { steps } = plan;
    const label = String(index + 1) + " / " + steps.length;
    const hold = plan.status === "hold";
    const actor = speaker(step);
    const moveFocus =
      $("project-work").contains(doc.activeElement) &&
      !["run-next", "run-auto", "run-back", "run-edit"].some(
        (id) => $(id) === doc.activeElement,
      );
    for (const [i, button] of Array.from(rail.children).entries()) {
      button.disabled = i > run.furthest;
      if (i === index) button.setAttribute("aria-current", "step");
      else button.removeAttribute("aria-current");
      button.dataset.visited = String(i <= run.furthest);
    }
    text("run-index", label);
    text(
      "run-phase",
      waiting
        ? "Tu decisión"
        : complete
          ? hold
            ? "En espera"
            : "Entrega lista"
          : step.label,
    );
    text("run-title", step.title);
    text("run-speaker", actor);
    $("run-avatar").dataset.actor = String(step.actor);
    text("run-avatar", actor[0]);
    text("run-action", step.action);
    text(
      "announce",
      story.label +
        ". " +
        label +
        ". " +
        actor +
        ". " +
        step.action +
        (waiting ? " " + step.gate.question : ""),
    );
    evidence(step);
    $("run-gate").hidden = !waiting;
    $("run-approve").hidden = !waiting;
    $("run-back").disabled = index === 0;
    $("run-next").hidden = complete || waiting;
    $("run-result").hidden = !complete;
    $("save-site").hidden = !(
      complete &&
      !hold &&
      step.preview?.type === "site" &&
      step.preview.version === 2
    );
    text("run-edit", waiting ? "Modificar encargo" : "Editar prompt");
    if (waiting) {
      text("gate-title", step.gate.question);
      text("gate-reason", step.gate.reason);
      text("run-approve", step.gate.approve);
    }
    if (complete) {
      last = plan.outcome;
      text("run-outcome", plan.outcome);
      $("run-result").dataset.hold = String(hold);
      $("run-previous").hidden = !previous;
      text("run-previous", previous ? "Antes · " + previous : "");
      const personal = story.id === "personal";
      text(
        "share-report",
        personal ? "Recordar este presupuesto" : "Llevar al segundo cerebro",
      );
      text(
        "report-hint",
        personal
          ? "Abre el prompt en el asistente. Guárdalo en el cuaderno y reutilízalo el próximo mes."
          : "Abre un resumen en el asistente. Tú decides si lo guardas en el cuaderno.",
      );
    }
    controls();
    showScene(run);
    if (step.preview && (complete || waiting))
      showVersion(step.preview.version, false);
    if (moveFocus || doc.activeElement?.hidden || doc.activeElement?.disabled)
      focus("run-title");
  }
  function move(action) {
    if (run && action()) {
      status.textContent = "";
      render();
    }
  }
  function command(name) {
    if (name === "restart") {
      edit();
      return true;
    }
    if (!run) return name === "next" || name === "back" || name === "last";
    if (name === "next") move(() => run.next());
    else if (name === "back") move(() => run.seek(run.index - 1));
    else if (name === "last") move(() => run.seek(run.furthest));
    else return false;
    return true;
  }

  async function transferDraft(fromResult) {
    if (transfer || (fromResult ? !run?.complete : run !== null)) return;
    const value =
      fromResult && story.id !== "personal"
        ? [
            run.plan.summary,
            run.plan.outcome,
            ...run.current.rows.map((row) => row.join(" · ")),
          ].join("\n")
        : prompt.value;
    if (!value.trim() || [...value].length > 2000 || !value.isWellFormed())
      return;
    const job = (transfer = {});
    const button = $(fromResult ? "share-report" : "send-prompt");
    button.disabled = true;
    status.textContent = "Abriendo el asistente local…";
    let received = false;
    try {
      received = await sendDraft("assistant", {
        caseId: story.id,
        prompt: value,
      });
    } catch {
      /* Keep the editable draft in this tab. */
    }
    if (job !== transfer) return;
    transfer = null;
    button.disabled = false;
    if (!run) validate();
    if (!fromResult && prompt.value !== value) return;
    status.textContent = received
      ? "La otra pestaña recibió el texto. Comprueba el borrador antes de continuar."
      : "No se pudo copiar. Permite abrir una pestaña local y vuelve a intentarlo.";
  }
  prompt.oninput = () => {
    savedPrompt = undefined;
    status.textContent = "";
    validate();
  };
  prompt.onkeydown = (e) => {
    if (
      e.key === "Enter" &&
      (e.ctrlKey || e.metaKey) &&
      !e.isComposing &&
      !e.repeat
    ) {
      e.preventDefault();
      begin();
    }
  };
  bind("begin-project", begin);
  bind("reset-prompt", () => {
    savedPrompt = undefined;
    fill(brief.prompt);
  });
  bind("change-prompt", () => {
    if (prompt.value === brief.alternative) {
      const initial = savedPrompt ?? brief.prompt;
      savedPrompt = undefined;
      fill(initial);
    } else {
      savedPrompt = prompt.value === brief.prompt ? undefined : prompt.value;
      fill(brief.alternative);
    }
  });
  bind("send-prompt", () => transferDraft(false));
  bind("share-report", () => transferDraft(true));
  bind("run-edit", edit);
  bind("run-approve", () => move(() => run.approve()));
  bind("run-next", () => command("next"));
  bind("run-back", () => command("back"));
  bind("run-auto", () => {
    run.toggleAuto();
    syncMotion();
    controls();
  });
  bind("inspect-project", () => {
    if (preview) return returnScene();
    if (!run?.current.preview) return;
    showVersion(run.current.preview.version);
    focus("delivery-host");
    $("delivery-host").scrollIntoView({ block: "nearest" });
  });
  bind("return-scene", returnScene);
  bind("view-first", () => showVersion(1));
  bind("view-second", () => showVersion(2));
  bind("run-history", () => {
    run.manual();
    controls();
    text("record-content", projectReport(run, speaker));
    $("run-record").showModal();
  });
  bind("record-close", () => $("run-record").close());
  bind("save-report", () => {
    if (run?.complete)
      download(
        "acta-" + story.id + ".txt",
        "text/plain",
        projectReport(run, speaker),
      );
  });
  bind("save-site", () => {
    if (!run?.complete || $("save-site").hidden) return;
    const { variant } = run.current.preview;
    download(variant + ".html", "text/html", siteDocument(variant));
  });
  return {
    select,
    updateTime,
    command,
    render,
    controls,
    get run() {
      return run;
    },
    get preview() {
      return preview;
    },
    hide() {
      run?.manual();
      rail.hidden = true;
      resetTransfer();
    },
  };
}
