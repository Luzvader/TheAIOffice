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
  if (story.id === "dev")
    team.roles = ["CEO", "Team Leader", "Desarrollo", "Pruebas", "Auditoría"];
  if (step?.assignments) {
    team.roles = [...team.roles];
    for (const assignment of step.assignments)
      team.roles[assignment.actor - 1] = "Team Leader de " + assignment.team;
  }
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
  const rail = $("run-rail");
  let story,
    brief,
    plan,
    run = null,
    last,
    previous,
    preview;
  const speaker = (step, actor = step.actor) => {
    if (actor === "hr") return "Clara · RRHH";
    const person = staff[actor - 1];
    const team = projectTeam(story, step);
    const name = team.roles?.[actor - 1] ?? person.title;
    return [team.names?.[actor - 1] ?? person.name, team.location, name]
      .filter(Boolean)
      .join(" · ");
  };
  function focus(id) {
    $(id).focus({ preventScroll: true });
  }
  function draft() {
    run = null;
    preview = null;
    $("run-teams").hidden = true;
    $("project-draft").hidden = false;
    $("project-work").hidden = true;
    rail.hidden = true;
    rail.replaceChildren();
    text("record-content", "");
    text("run-previous", "");
    text("project-prompt", brief.prompt);
    plan = planProject(story.id, brief.prompt);
    $("begin-project").disabled = !!plan.error;
    text("project-check", plan.error ?? plan.summary);
    showScene(null);
  }
  function select(next) {
    if (story === next) return resume();
    story = next;
    brief = briefFor(story.id);
    last = previous = null;
    text("project-feature", brief.feature);
    text("project-title", brief.title);
    text("project-lesson", brief.lesson);
    draft();
    text("announce", story.label + ". " + brief.feature + ". " + brief.lesson);
  }
  function resume() {
    if (!run) draft();
    else {
      run.manual();
      render();
    }
  }
  function restart() {
    draft();
    focus("project-title");
  }
  function begin() {
    if (run || plan.error) return;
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
    $("run-teams").hidden = !step.assignments;
    $("team-tasks").replaceChildren(
      ...(step.assignments ?? []).map(({ actor, task, agents }) => {
        const row = doc.createElement("div");
        const lead = doc.createElement("dt");
        lead.textContent = speaker(step, actor);
        const work = doc.createElement("dd");
        work.textContent = task;
        row.append(lead, work);
        for (const agent of agents) {
          const job = doc.createElement("dd");
          job.textContent = agent.name + " · " + agent.task;
          row.append(job);
        }
        return row;
      }),
    );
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
    const hold = run.deferred || plan.status === "hold";
    const actor = speaker(step);
    const moveFocus =
      $("project-work").contains(doc.activeElement) &&
      !["run-next", "run-auto", "run-back", "run-choice"].some(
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
        ? step.gate.required
          ? "Paso obligatorio"
          : "Tu decisión"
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
    $("run-choice").hidden = waiting && !!step.gate.required;
    text("run-choice", waiting ? "Dejar en espera" : "Volver al inicio");
    if (waiting) {
      text("gate-title", step.gate.question);
      text("gate-reason", step.gate.reason);
      text("run-approve", step.gate.approve);
    }
    if (complete) {
      last = run.outcome;
      text("run-outcome", run.outcome);
      $("run-result").dataset.hold = String(hold);
      $("run-previous").hidden = !previous || previous === last;
      text("run-previous", previous ? "Antes · " + previous : "");
    }
    controls();
    showScene(run);
    if (step.preview && (complete || (waiting && !step.gate.required)))
      showVersion(step.preview.version, false);
    if (moveFocus || doc.activeElement?.hidden || doc.activeElement?.disabled)
      focus("run-title");
  }
  function move(action) {
    if (run && action()) {
      render();
    }
  }
  function command(name) {
    if (name === "restart") {
      restart();
      return true;
    }
    if (!run) return name === "next" || name === "back" || name === "last";
    if (name === "next") move(() => run.next());
    else if (name === "back") move(() => run.seek(run.index - 1));
    else if (name === "last") move(() => run.seek(run.furthest));
    else return false;
    return true;
  }

  bind("begin-project", begin);
  bind("run-choice", () => {
    if (run?.waiting) move(() => run.defer());
    else restart();
  });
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
      $("run-teams").hidden = true;
      rail.hidden = true;
    },
  };
}
