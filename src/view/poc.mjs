import { chapters, player, shot, shortcut } from "./tour.mjs";
import { rooms } from "./day.mjs";
import { subCEO } from "./visit.mjs";

const $ = (id) => document.getElementById(id);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const playback = player(reduced.matches);
const labels = {
  draft: "Borrador",
  planned: "Planificada",
  running: "En curso",
  review: "En revisión",
  accepted: "Aceptada",
};
const number = (n) => String(n).padStart(2, "0");
const help = $("help");
$("keys").onclick = () => help.showModal();
$("close").onclick = () => help.close();

async function start({ frames, budget }) {
  const canvas = $("office");
  let scene,
    view,
    alternate = false,
    list = false,
    missing = false;
  const title = (chapter) => $(chapter.id).querySelector("h1").textContent;
  const steps = chapters.map((chapter, index) => {
    const button = document.createElement("button");
    button.title = index + 1 + ". " + title(chapter);
    button.setAttribute("aria-label", button.title);
    button.onclick = () => go(index);
    $("progress").append(button);
    return button;
  });

  // Rebuild geometry only if the set of actors or furniture changes.
  let built;
  function configure() {
    const key = [scene.mode, scene.upper, alternate].join("/");
    if (view && key !== built) {
      view.configure({
        staff: scene.staff,
        mode: scene.mode,
        upper: scene.upper,
        style: scene.style,
        sample: (person) => scene.sample(person),
        cards: () => scene.cards(),
      });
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
        name.textContent = visitor ? "Sub-CEO de Diseño" : person.title;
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

    $("trip-status").textContent = scene.phase;
    overview(false);
  }

  function overview(all = true) {
    const follow = !all && scene.mode ? subCEO : undefined;
    const room = all ? rooms[0] : scene.room;
    $("room").textContent = scene.upper
      ? "Planta de Diseño"
      : follow
        ? "Visita a Dirección"
        : room.id === "all"
          ? "Planta principal"
          : room.label;
    view?.location(room, follow);
    draw(0, true);
  }

  function draw(dt, instant = false) {
    if (!view || list) return;
    view.invalidate();
    view.draw(playback.elapsed, dt, instant);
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
  }

  function loadScene() {
    scene = shot(
      frames,
      chapters[playback.index],
      playback.elapsed,
      playback.paused,
      alternate,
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
    const page = $(current.id);
    const last = index === chapters.length - 1;
    const moveFocus =
      $("pages").contains(document.activeElement) ||
      (index === 0 && document.activeElement === $("back"));
    chapters.forEach((c, i) => {
      $(c.id).hidden = i !== index;
      steps[i].classList.toggle("passed", i < index);
      if (i === index) steps[i].setAttribute("aria-current", "step");
      else steps[i].removeAttribute("aria-current");
    });
    $("label").textContent = page.dataset.label;
    $("counter").textContent =
      number(index + 1) + " / " + number(chapters.length);
    $("announce").textContent =
      "Paso " + (index + 1) + " de " + chapters.length + ". " + title(current);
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

  function manual() {
    playback.auto = false;
    controls();
  }
  function go(index) {
    manual();
    const fromNext = document.activeElement === $("next");
    playback.go(index);
    display();
    const page = $(chapters[playback.index].id);
    if (fromNext && page.querySelector("button,summary")) {
      page.tabIndex = -1;
      page.focus({ preventScroll: true });
    }
  }
  function restart() {
    playback.restart();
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
      manual();
      if (list && !missing) showList(false);
      overview();
    },
  };
  for (const [id, action] of Object.entries(commands))
    if ($(id)) $(id).onclick = action;
  document.addEventListener("keydown", (event) => {
    if (help.open || event.defaultPrevented) return;
    const command = shortcut(event);
    if (!command) return;
    event.preventDefault();
    if (!event.repeat) commands[command]();
  });

  $("auto").onclick = () => {
    const index = playback.index;
    playback.toggleAuto();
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
    if (event.target.matches("button,summary")) manual();
  });
  for (const stop of ["outbound", "meeting", "return"]) {
    $(stop).onclick = () => {
      playback.paused = true;
      manual();
      scene.stop(stop);
      configure();
    };
  }
  for (const [key, ratio] of [
    ["less", 0.85],
    ["more", 1.18],
  ]) {
    $(key).onclick = () => {
      manual();
      view?.magnify(ratio);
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
  display();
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
      const { stage } = await import("./stage.mjs");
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
    if (!document.hidden && !help.open && !playback.paused) {
      const index = playback.index;
      playback.tick(dt);
      if (index !== playback.index) display();
      else {
        const { upper, phase } = scene;
        scene.step(dt);
        if (phase !== scene.phase) $("trip-status").textContent = scene.phase;
        if (upper !== scene.upper) configure();
        else draw(dt);
      }
    }
    requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);
}

try {
  const response = await fetch("/story.json");
  if (!response.ok) throw new Error();
  await start(await response.json());
} catch {
  $("poc").hidden = true;
  $("loading").hidden = false;
  $("loading").textContent =
    "No se pudo abrir la guía. Comprueba el servidor local y recarga la página.";
}
