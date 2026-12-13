import { briefFor, planProject } from "./poc-briefs.mjs";
import { mountDelivery, siteDocument } from "./poc-deliveries.mjs";
import { mountProject, projectTeam } from "./poc-run.mjs";
import { isDraftLink, receiveDraft, sendDraft } from "./poc-handoff.mjs";
import { chapters as development, player, shot, shortcut } from "./tour.mjs";
import { cases } from "./poc-cases.mjs";
import { renderExample, teamFor } from "./poc-lab.mjs";
import { mountPreview } from "./poc-web.mjs";
import { rooms } from "./day.mjs";
import { hrAppearance, roomViews, seatFor } from "./site.mjs";
import { officeMap } from "./poc-map.mjs";
import { demoStaffing, officeLevel } from "./poc-staff.mjs";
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
async function start(data, loadStage, mode) {
  const { frames, budget } = data;
  let interactive = mode === "project";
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
  const project = mountProject({
    document,
    briefFor,
    planProject,
    showScene: showProjectScene,
    showPreview: showDelivery,
    siteDocument,
    sendDraft,
    syncMotion: motionControls,
    reduced: () => reduced.matches,
  });
  function selectCase(next, draft) {
    const paused = playback?.paused ?? reduced.matches;
    closePreview();
    story = next;
    $("loading").hidden = true;
    $("poc").hidden = false;
    if (globalThis.location?.hash !== "#" + story.id)
      globalThis.history?.replaceState(null, "", "#" + story.id);
    $("assistant-link").href = "/asistente#" + story.id;
    for (const id of ["assistant-link", "keys", "restart"])
      $(id).hidden = false;
    chapters = story.steps.map((c) =>
      c.id === "floors" ? { ...c, seconds: 26 } : c,
    );
    playback = player(reduced.matches, chapters);
    playback.paused = paused || reduced.matches;
    example = {};
    $("project-panel").hidden = !interactive;
    $("guide-panel").hidden = interactive;
    $("poc").dataset.mode = interactive ? "project" : "guide";
    $("case-label").textContent =
      (interactive ? "Proyecto · " : "Guía · ") + story.label;
    const finance = ["finance", "personal"].includes(story.id);
    if (finance) $("choose-funds").setAttribute("aria-current", "true");
    else $("choose-funds").removeAttribute("aria-current");
    for (const entry of catalog) {
      const item = $("choose-" + entry.id);
      if (entry === story) item.setAttribute("aria-current", "true");
      else item.removeAttribute("aria-current");
    }
    if (interactive) {
      project.select(story, draft);
      return;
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
  $("guide-mode").onclick = () => {
    interactive = false;
    project.hide();
    selectCase(story);
    $("project-mode").focus({ preventScroll: true });
  };
  $("project-mode").onclick = () => {
    interactive = true;
    selectCase(story);
    $(project.run ? "run-title" : "project-title").focus({
      preventScroll: true,
    });
  };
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

  // A visit from the template picker is independent of the project clock.
  // Store the current scene so returning never advances a decision or a trip.
  let inspected,
    hrFocused = false;
  function contactCard(focused) {
    hrFocused = focused;
    $("hr-card").hidden = !view || list || !hrFocused;
  }
  function focusRoom(room) {
    if (!view || unmount) return;
    if (list) showList(false);
    if (room.id === "all") return overview();
    contactCard(room.id === "hr");
    $("room").textContent = room.label;
    withView((stage) => stage.location(room));
    draw(0, true);
  }
  const focusHR = () => focusRoom(activeSite.rooms.find((r) => r.id === "hr"));
  const staffing = demoStaffing(document, {
    manual,
    refresh: () => configure(true),
    visit: visitOffice,
    focusHR,
    in3D: () => Boolean(view),
  });
  const map = officeMap(document, {
    manual,
    in3D: () => Boolean(view),
    edit: () => $("staff-open").onclick(),
    focus: focusRoom,
  });
  function visitOffice(floor) {
    const original = inspected ?? { team, scene };
    if (officeLevel(story, original.team, original.scene) === floor) {
      ({ team, scene } = original);
      inspected = undefined;
    } else {
      inspected = original;
      team = projectTeam(story, floor === -1 ? {} : { floor });
      scene = shot(frames, { frame: 0, room: "all" }, 0, true, false, team);
    }
    configure(true);
  }
  $("staff-back").onclick = () => {
    if (!inspected) return;
    ({ team, scene } = inspected);
    inspected = undefined;
    configure();
    $("staff-open").focus({ preventScroll: true });
  };
  function followAgent(person) {
    if (!view || unmount || staffing.open || map.open) return;
    manual();
    if (person.role === "hr") return focusHR();
    contactCard(false);
    if (list) showList(false);
    $("room").textContent = person.name + " · " + person.title;
    withView((stage) => stage.location(rooms[0], person));
    draw(0, true);
  }

  // Rebuild geometry only if the set of actors or furniture changes.
  let built,
    activeSite,
    members = [];
  function configure(all = false) {
    $("staff-back").hidden = !inspected;
    const wasUpper = scene.upper;
    let places = staffing.select(story, team, scene, interactive);
    scene.locate(places.main, places.upper);
    if (scene.mode && !interactive)
      chapters[playback.index].seconds = Math.max(
        26,
        playback.elapsed + scene.remaining + 0.5,
      );
    if (wasUpper !== scene.upper)
      places = staffing.select(story, team, scene, interactive);
    const { site, extras, attending } = places;
    activeSite = site;
    map.update(places);
    $("scene").dataset.expanded = String(site.limit > 5);
    members = [...scene.staff, ...extras];
    const key = JSON.stringify([
      team.id,
      story.id,
      officeLevel(story, team, scene),
      site.limit,
      scene.mode,
      scene.upper,
      alternate,
      attending,
      extras.map((p) => p.team),
    ]);
    if (view && key !== built) {
      const options = {
        site,
        staff: attending
          ? [
              ...members,
              {
                ...hrAppearance,
                desk: site.hrSeat.desk,
                name: "Clara",
                title: "RRHH",
              },
            ]
          : members,
        // Deja el desplazamiento del documento y los gestos de zoom al navegador.
        selectOnly: true,
        onResident: () => followAgent(hrAppearance),
        mode: scene.mode,
        upper: scene.upper,
        style: scene.style,
        sample: (person) => {
          if (person.role === "hr")
            return {
              ...site.hrSeat,
              place: "hr",
              action: "type",
              sit: 1,
              y: 0,
            };
          if (person.id < 10) return scene.sample(person);
          const seat = seatFor(site, person);
          return {
            ...seat,
            place: seat.roomId,
            y: 0,
            action: "sip",
            sit: 1,
            carry: true,
          };
        },
        cards: () => scene.cards(),
      };
      withView((stage) => stage.configure(options));
      built = key;
    }
    renderRoster();
    updateTrip();
    overview(all);
  }
  function renderRoster() {
    $("people").replaceChildren(
      ...members.map((person) => {
        const row = document.createElement("li");
        const badge = document.createElement("b");
        badge.textContent = person.name[0];
        badge.setAttribute("aria-hidden", "true");
        const name = document.createElement(view ? "button" : "span");
        if (view) {
          name.className = "roster-agent";
          name.title = "Ver en la oficina";
          name.onclick = () => {
            followAgent(person);
            $("team-view").focus({ preventScroll: true });
          };
        }
        const visitor = person.id === subCEO.id;
        name.textContent = visitor ? "Sub-CEO de " + team.floor : person.title;
        if (interactive) {
          const active = !inspected && person.id === project.run?.current.actor;
          row.dataset.speaker = String(active);
          name.textContent = person.name + " · " + person.title;
        }
        const status = document.createElement("strong");
        status.textContent = visitor
          ? scene.upper
            ? "En planta"
            : "De visita"
          : person.id >= 10
            ? "Disponible"
            : labels[person.state];
        row.append(badge, name, status);
        return row;
      }),
    );
  }

  function updateTrip() {
    $("trip-status").textContent = scene.phase;
    if (story.id === "consulting" && scene.mode)
      $("visit-state").textContent = scene.phase + " · " + team.floor;
  }
  function overview(all = true) {
    const focus = interactive && !inspected && project.run?.current;
    const follow = all
      ? undefined
      : scene.mode
        ? subCEO
        : focus && focus.frame !== 5
          ? scene.people.find((p) => p.id === focus.actor)
          : undefined;
    const views = roomViews(activeSite);
    const room =
      (all ? null : views.find((r) => r.id === scene.room.id)) ?? views[0];
    contactCard(room.id === "hr" && !follow);
    $("room").textContent = scene.upper
      ? "Planta de " + team.floor
      : story.id === "consulting" && scene.mode
        ? "Sede central"
        : follow
          ? interactive
            ? (team.location ?? follow.name)
            : "Visita a Dirección"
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
    contactCard(hrFocused);
    $("world").hidden = list;
    $("zoom").hidden = !view || list;
    $("team-view").setAttribute("aria-pressed", String(list));
    $("list").hidden = !list;
    if (!list) draw(0, true);
  }

  function fallback() {
    view = null;
    $("staff-hr-view").hidden = true;
    map.fallback();
    missing = true;
    renderRoster();
    $("team-view").hidden = true;
    $("fallback").hidden = false;
    showList(true);
    if (unmount) $("list").hidden = true;
  }

  function showProjectScene(run) {
    inspected = undefined;
    closePreview();
    alternate = false;
    $("list").classList.remove("lavender");
    playback = run ?? player(reduced.matches);
    const step = run?.current ?? { frame: 0, room: "all" };
    team = projectTeam(story, step);
    const sequence = frames.slice();
    if (run) sequence[step.frame] = run.snapshot(data);
    scene = shot(
      sequence,
      step,
      playback.elapsed,
      playback.paused,
      false,
      team,
    );
    configure();
    controls();
  }
  function showDelivery(preview) {
    closePreview();
    if (!preview) return;
    contactCard(false);
    $("scene-heading").hidden = true;
    $("toolbar").hidden = true;
    $("world").hidden = $("list").hidden = true;
    $("delivery-view").hidden = false;
    unmount = mountDelivery($("delivery-host"), preview);
  }
  function loadScene() {
    inspected = undefined;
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

  function motionControls() {
    $("pause-text").textContent = playback.paused ? "Reanudar" : "Pausar";
    $("play-icon").setAttribute(
      "href",
      playback.paused ? "#i-play" : "#i-pause",
    );
  }
  function controls() {
    motionControls();
    if (interactive) project.controls();
    else $("auto").setAttribute("aria-checked", String(playback.auto));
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
    $("delivery-view").hidden = true;
    $("delivery-host").replaceChildren();
    $("preview-host").replaceChildren();
    $("preview-host").hidden = true;
    $("scene-heading").hidden = false;
    $("map-open").hidden = false;
    $("toolbar").hidden = false;
    showList(list);
  }
  function openPreview(update) {
    contactCard(false);
    $("scene-heading").hidden = true;
    $("map-open").hidden = true;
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
    if (interactive && project.run) project.run.manual();
    else playback.auto = false;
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
  function dispatch(command) {
    if (!playback) return;
    if (!interactive || !project.command(command)) commands[command]();
    if (interactive) controls();
  }
  for (const id of Object.keys(commands))
    if ($(id)) $(id).onclick = () => dispatch(id);
  document.addEventListener("keydown", (event) => {
    const preview = $("preview-host");
    if (
      !playback ||
      help.open ||
      chooser.open ||
      staffing.open ||
      map.open ||
      $("run-record").open ||
      event.isComposing ||
      $("delivery-host").contains(event.target) ||
      (event.target !== preview && preview.contains(event.target)) ||
      event.defaultPrevented
    )
      return;
    const command = shortcut(event);
    if (!command) return;
    event.preventDefault();
    if (!event.repeat) dispatch(command);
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
  // Se puede elegir un caso mientras llega el borrador de otra pestaña.
  $("routes").hidden = false;
  const receiving = interactive && isDraftLink();
  if (receiving) {
    // Acknowledge only after the actual input accepts the text. A manual
    // case change during the handshake always wins over an incoming draft.
    await receiveDraft("office", ({ caseId, prompt }) => {
      const target = catalog.find((entry) => entry.id === caseId);
      if (story || !target || globalThis.location?.hash) return false;
      selectCase(target, prompt);
      return $("project-prompt").value === prompt.replace(/\r\n?/g, "\n");
    }).catch(() => null);
  }
  if (!story) {
    const requested = globalThis.location?.hash.slice(1);
    selectCase(catalog.find((entry) => entry.id === requested) ?? catalog[0]);
    if (receiving)
      $("transfer-status").textContent =
        "No se pudo recuperar el prompt. Abre otra vez el proyecto desde el asistente.";
  }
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
      view = stage(canvas, $("bubbles"), followAgent, () => overview());
      configure();
      $("zoom").hidden = !view || list || !!unmount;
      new ResizeObserver(() => draw(0, true)).observe(canvas);
    }
  } catch {
    fallback();
  }
  let previous = 0;
  function animate(now) {
    const dt = previous ? Math.min((now - previous) / 1000, 0.2) : 0;
    previous = now;
    if (
      !document.hidden &&
      !help.open &&
      !chooser.open &&
      !staffing.open &&
      !map.open &&
      !$("run-record").open &&
      !playback.paused
    ) {
      const index = playback.index;
      playback.tick(dt);
      if (interactive && playback.auto) project.updateTime();
      if (index !== playback.index) {
        if (interactive) project.render();
        else display();
      } else {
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

export async function openGuide(
  loadStage = () => import("./stage.mjs"),
  mode = "guide",
) {
  try {
    const response = await fetch("/story.json");
    if (!response.ok) throw new Error();
    await start(await response.json(), loadStage, mode);
  } catch {
    if (isDraftLink())
      window.history.replaceState(null, "", window.location.pathname);
    for (const id of ["keys", "restart", "routes", "poc"]) $(id).hidden = true;
    $("assistant-link").href = "/asistente";
    $("assistant-link").hidden = false;
    $("loading").hidden = false;
    $("loading").textContent =
      "No se pudo abrir la guía. Comprueba el servidor local y recarga la página.";
  }
}

if (typeof document !== "undefined") await openGuide(undefined, "project");
