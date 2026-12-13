import { chapters as development, player, shot, shortcut } from "./tour.mjs";
import { cases } from "./poc-cases.mjs";
import { renderExample, teamFor } from "./poc-lab.mjs";
import { mountPreview } from "./poc-web.mjs";
import { rooms } from "./day.mjs";
import { subCEO } from "./visit.mjs";

const $ = (id) => document.getElementById(id);

const labels = {
  draft: "Borrador",
  planned: "Planificada",
  running: "En curso",
  review: "En revisión",
  accepted: "Aceptada",
};
const number = (n) => String(n).padStart(2, "0");
async function start({ frames, budget }, loadStage) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const help = $("help");
  const chooser = $("chooser");
  $("choose-funds").onclick = () => chooser.showModal();
  $("cancel-case").onclick = () => chooser.close();
  $("keys").onclick = () => help.showModal();
  $("close").onclick = () => help.close();

  const canvas = $("office");
  let scene,
    view,
    alternate = false,
    list = false,
    missing = false;
  const catalog = [
    { id: "dev", label: "Desarrollo", steps: development },
    ...cases,
  ];
  let story, chapters, playback, steps, example, team, unmount;
  const title = (chapter) =>
    chapter.title ?? $(chapter.id).querySelector("h1").textContent;
  const pageFor = (chapter) =>
    story.id === "dev" ? $(chapter.id) : $("story-page");
  function selectCase(next) {
    const paused = playback?.paused ?? reduced.matches;
    story = next;
    if (globalThis.location?.hash !== "#" + story.id)
      globalThis.history?.replaceState(null, "", "#" + story.id);
    $("assistant-link").href = "/asistente#" + story.id;
    chapters = story.steps.map((c) =>
      c.id === "floors" ? { ...c, seconds: 26 } : c,
    );
    playback = player(reduced.matches, chapters);
    playback.paused = paused || reduced.matches;
    example = {};
    $("case-label").textContent = "Recorrido · " + story.label;
    const finance = ["finance", "personal"].includes(story.id);
    if (finance) $("choose-funds").setAttribute("aria-current", "true");
    else $("choose-funds").removeAttribute("aria-current");
    for (const entry of catalog) {
      const item = $("choose-" + entry.id);
      if (entry === story) item.setAttribute("aria-current", "true");
      else item.removeAttribute("aria-current");
    }
    $("progress").replaceChildren();
    steps = chapters.map((chapter, index) => {
      const button = document.createElement("button");
      button.title = index + 1 + ". " + title(chapter);
      button.setAttribute("aria-label", button.title);
      button.onclick = () => go(index);
      $("progress").append(button);
      return button;
    });
    display();
  }
  for (const entry of catalog) {
    $("choose-" + entry.id).onclick = () => {
      if (chooser.open) chooser.close();
      selectCase(entry);
    };
  }

  // A renderer failure must not stop the clock or skip the roster update.
  function withView(update) {
    if (!view) return;
    try {
      update(view);
    } catch {
      fallback();
    }
  }

  // Rebuild geometry only if the set of actors or furniture changes.
  let built;
  function configure() {
    const key = [team.id, scene.mode, scene.upper, alternate].join("/");
    if (view && key !== built) {
      const options = {
        staff: scene.staff,
        mode: scene.mode,
        upper: scene.upper,
        style: scene.style,
        sample: (person) => scene.sample(person),
        cards: () => scene.cards(),
      };
      withView((stage) => stage.configure(options));
      built = key;
    }
    $("people").replaceChildren(
      ...scene.staff.map((person) => {
        const row = document.createElement("li");
        const badge = document.createElement("b");
        badge.textContent = person.name[0];
        badge.setAttribute("aria-hidden", "true");
        const name = document.createElement("span");
        const visitor = person.id === subCEO.id;
        name.textContent = visitor ? "Sub-CEO de " + team.floor : person.title;
        const status = document.createElement("strong");
        status.textContent = visitor
          ? scene.upper
            ? "En planta"
            : "De visita"
          : labels[person.state];
        row.append(badge, name, status);
        return row;
      }),
    );

    updateTrip();
    overview(false);
  }

  function updateTrip() {
    $("trip-status").textContent = scene.phase;
    if (story.id === "consulting" && scene.mode)
      $("visit-state").textContent = scene.phase + " · " + team.floor;
  }
  function overview(all = true) {
    const follow = !all && scene.mode ? subCEO : undefined;
    const room = all ? rooms[0] : scene.room;
    $("room").textContent = scene.upper
      ? "Planta de " + team.floor
      : follow
        ? "Visita a Dirección"
        : (team.location ??
          (room.id === "all" ? "Planta principal" : room.label));
    withView((stage) => stage.location(room, follow));
    draw(0, true);
  }

  function draw(dt, instant = false) {
    if (!view || list || unmount) return;
    withView((stage) => {
      stage.invalidate();
      stage.draw(playback.elapsed, dt, instant);
    });
  }

  function showList(enabled) {
    list = enabled;
    $("world").hidden = list;
    $("zoom").hidden = list;
    $("team-view").setAttribute("aria-pressed", String(list));
    $("list").hidden = !list;
    if (!list) draw(0, true);
  }

  function fallback() {
    view = null;
    missing = true;
    $("team-view").hidden = true;
    $("fallback").hidden = false;
    showList(true);
    if (unmount) $("list").hidden = true;
  }

  function loadScene() {
    const current = chapters[playback.index];
    team = teamFor(story, current, example);
    const cue =
      current.frame === 3 && example.review
        ? { ...current, frame: 4 }
        : current;
    scene = shot(
      frames,
      cue,
      playback.elapsed,
      playback.paused,
      alternate,
      team,
    );
    configure();
  }

  function controls() {
    $("pause-text").textContent = playback.paused ? "Reanudar" : "Pausar";
    $("play-icon").setAttribute(
      "href",
      playback.paused ? "#i-play" : "#i-pause",
    );
    $("auto").setAttribute("aria-checked", String(playback.auto));
  }

  function display() {
    const { index } = playback;
    const current = chapters[index];
    const page = pageFor(current);
    const last = index === chapters.length - 1;
    const moveFocus =
      $("pages").contains(document.activeElement) ||
      (index === 0 && document.activeElement === $("back"));
    for (const c of development) $(c.id).hidden = $(c.id) !== page;
    $("story-page").hidden = story.id === "dev";
    closePreview();
    $("story-page").replaceChildren();
    if (story.id !== "dev")
      renderExample(page, story, current, example, {
        manual,
        loadScene,
        openPreview,
        visitStop,
      });
    chapters.forEach((c, i) => {
      steps[i].classList.toggle("passed", i < index);
      if (i === index) steps[i].setAttribute("aria-current", "step");
      else steps[i].removeAttribute("aria-current");
    });
    const prefix =
      story.id === "finance"
        ? "Firma · "
        : story.id === "personal"
          ? "Personal · "
          : "";
    $("label").textContent = prefix + (current.label ?? page.dataset.label);
    $("counter").textContent =
      number(index + 1) + " / " + number(chapters.length);
    $("announce").textContent =
      story.label +
      ". Paso " +
      (index + 1) +
      " de " +
      chapters.length +
      ". " +
      title(current);
    $("back").disabled = index === 0;
    $("next-text").textContent = last ? "Volver al inicio" : "Siguiente";
    if (moveFocus) $("next").focus({ preventScroll: true });
    alternate = false;
    $("list").classList.remove("lavender");
    $("style").setAttribute("aria-pressed", "false");
    $("more-demos").open = false;
    missingEmail = false;
    $("try").textContent = "Probar sin correo";
    $("result").textContent = "";
    $("email").textContent = "Vacío";
    loadScene();
    controls();
  }

  function closePreview() {
    if (!unmount) return;
    unmount();
    unmount = undefined;
    $("preview-host").replaceChildren();
    $("preview-host").hidden = true;
    $("scene-heading").hidden = false;
    $("toolbar").hidden = false;
    showList(list);
  }
  function openPreview(update) {
    $("scene-heading").hidden = true;
    $("zoom").hidden = true;
    $("world").hidden = true;
    $("list").hidden = true;
    const host = $("preview-host");
    host.hidden = false;
    unmount = mountPreview(host, {
      variant: example.variant ?? "bakery",
      onChange(value) {
        manual();
        example.variant = value;
        update();
      },
    });
  }
  $("preview-host").addEventListener("focusin", manual);
  $("preview-host").addEventListener("pointerdown", manual);
  function manual() {
    playback.auto = false;
    controls();
  }
  function go(index) {
    manual();
    const fromNext = document.activeElement === $("next");
    playback.go(index);
    display();
    const page = pageFor(chapters[playback.index]);
    if (fromNext && unmount) {
      const host = $("preview-host");
      host.tabIndex = -1;
      host.focus();
    } else if (
      fromNext &&
      page.querySelector("button,summary,input,select,textarea")
    ) {
      page.tabIndex = -1;
      page.focus({ preventScroll: true });
    }
  }
  function restart() {
    playback.restart();
    example = {};
    if (!missing) showList(false);
    display();
  }
  function pause() {
    playback.togglePause();
    controls();
  }
  const commands = {
    back: () => go(playback.index - 1),
    next: () =>
      playback.index === chapters.length - 1
        ? restart()
        : go(playback.index + 1),
    pause,
    restart,
    last: () => go(chapters.length - 1),
    overview: () => {
      if (unmount) return;
      manual();
      if (list && !missing) showList(false);
      overview();
    },
  };
  for (const [id, action] of Object.entries(commands))
    if ($(id)) $(id).onclick = action;
  document.addEventListener("keydown", (event) => {
    const preview = $("preview-host");
    if (
      help.open ||
      chooser.open ||
      (event.target !== preview && preview.contains(event.target)) ||
      event.defaultPrevented
    )
      return;
    const command = shortcut(event);
    if (!command) return;
    event.preventDefault();
    if (!event.repeat) commands[command]();
  });

  $("auto").onclick = () => {
    const index = playback.index;
    playback.toggleAuto();
    if (index !== playback.index) example = {};
    if (index !== playback.index) display();
    else {
      if (playback.auto) loadScene();
      controls();
    }
  };
  $("team-view").onclick = () => {
    manual();
    showList(!list);
  };
  $("pages").addEventListener("focusin", (event) => {
    if (event.target.matches("button,summary,input,select,textarea")) manual();
  });
  function visitStop(stop) {
    playback.paused = true;
    manual();
    scene.stop(stop);
    configure();
  }
  for (const stop of ["outbound", "meeting", "return"]) {
    $(stop).onclick = () => {
      visitStop(stop);
    };
  }
  for (const [key, ratio] of [
    ["less", 0.85],
    ["more", 1.18],
  ]) {
    $(key).onclick = () => {
      manual();
      withView((stage) => stage.magnify(ratio));
      draw(0, true);
    };
  }
  $("style").onclick = () => {
    manual();
    alternate = !alternate;
    $("style").setAttribute("aria-pressed", String(alternate));
    $("list").classList.toggle("lavender", alternate);
    loadScene();
  };
  let missingEmail = false;
  $("try").onclick = () => {
    manual();
    const empty = !missingEmail;
    missingEmail = empty;
    $("email").textContent = empty ? "Vacío" : "sol@example.invalid";
    $("try").textContent = empty ? "Probar con correo" : "Probar sin correo";
    $("result").textContent = empty
      ? "Falta el correo. El nombre se conserva."
      : "Alta válida. Nombre conservado.";
  };
  const format = new Intl.NumberFormat("es-ES", { useGrouping: "always" });
  $("budget").textContent =
    format.format(budget.reserved) +
    " de " +
    format.format(budget.limit) +
    " tokens reservados";
  $("count").textContent =
    frames.at(-1).filter((d) => d.state === "accepted").length +
    " de " +
    frames.at(-1).length;
  $("loading").hidden = true;
  $("poc").hidden = false;
  const requested = globalThis.location?.hash.slice(1);
  selectCase(catalog.find((entry) => entry.id === requested) ?? catalog[0]);
  reduced.addEventListener("change", () => {
    playback.motion(reduced.matches);
    controls();
  });

  // Keep the text guide independent of WebGL and of the 3D module download.
  canvas.addEventListener("webglcontextlost", fallback);
  try {
    if (!canvas.getContext("webgl2", { alpha: true, antialias: true }))
      fallback();
    else {
      const { stage } = await loadStage();
      view = stage(
        canvas,
        $("bubbles"),
        () => {},
        () => {},
      );
      configure();
      new ResizeObserver(() => draw(0, true)).observe(canvas);
    }
  } catch {
    fallback();
  }
  let previous = 0;
  function animate(now) {
    const dt = previous ? Math.min((now - previous) / 1000, 0.2) : 0;
    previous = now;
    if (!document.hidden && !help.open && !chooser.open && !playback.paused) {
      const index = playback.index;
      playback.tick(dt);
      if (index !== playback.index) display();
      else {
        const { upper, phase } = scene;
        scene.step(dt);
        if (phase !== scene.phase) updateTrip();
        if (upper !== scene.upper) configure();
        else draw(dt);
      }
    }
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);
}

export async function openGuide(loadStage = () => import("./stage.mjs")) {
  try {
    const response = await fetch("/story.json");
    if (!response.ok) throw new Error();
    await start(await response.json(), loadStage);
  } catch {
    for (const id of ["keys", "restart", "routes", "poc"]) $(id).hidden = true;
    $("loading").hidden = false;
    $("loading").textContent =
      "No se pudo abrir la guía. Comprueba el servidor local y recarga la página.";
  }
}

if (typeof document !== "undefined") await openGuide();
