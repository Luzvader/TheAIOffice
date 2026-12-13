import { mountAudio } from "./audio-panel.mjs";
import { rooms, staff, sample, period, chapters } from "./day.mjs";

const actions = {
  walk: "En camino",
  type: "Trabajando",
  coffee: "Preparando café",
  sip: "Tomando un café",
  check: "Comprobando el trabajo",
  talk: "En reunión",
};
const $ = (id) => document.getElementById(id);
function icon(button, id) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "#i-" + id);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  button.replaceChildren(svg);
}
function label(button, text) {
  button.title = text;
  button.setAttribute("aria-label", text);
}
function caption(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

export async function studio(project, labels) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const speeds = [1, 1.5, 2, 0.5];
  let speed = 0,
    paused = reduced.matches;
  let current = rooms[0],
    selected = null;
  let time = chapters[0].time,
    previous = 0,
    frame;
  let view;
  const list = [];
  function renderDetails() {
    const states = project.snapshot();
    for (const person of staff) {
      const status = states.find((s) => s.desk === person.id);
      const detail = status ? "Portal · " + labels[status.state] : "";
      const { place, action } = sample(person, time);
      const where = rooms.find((r) => r.id === place)?.label;
      const activity = actions[action] + (where ? " · " + where : "");
      const summary = person.title + " · " + (detail || activity);
      const item = list[person.id - 1];
      if (item.textContent !== summary) item.textContent = summary;
      if (person === selected) {
        if ($("activity").textContent !== activity)
          $("activity").textContent = activity;
        $("task").hidden = !detail;
        if ($("task").textContent !== detail) $("task").textContent = detail;
      }
    }
  }
  const audio = mountAudio(
    $("studio"),
    () => ({
      poses: staff.map((person) => sample(person, time)),
      focus: selected ? sample(selected, time).place : current.id,
    }),
    () => menu(false),
  );
  let next;
  function setNext() {
    const chapter = chapters.find((c) => c.time > time) ?? chapters[0];
    if (next === chapter) return;
    next = chapter;
    label($("next-scene"), "Siguiente escena · " + chapter.title);
  }
  function controls() {
    const stopped = paused || !project.online();
    $("live").textContent = project.online()
      ? paused
        ? "En pausa"
        : "Simulación"
      : "Sin conexión";
    $("live").classList.toggle("stopped", stopped);
    $("pause").disabled = $("next-scene").disabled = !project.online();
    setNext();
    icon($("pause"), stopped ? "play" : "pause");
    label($("pause"), stopped ? "Reproducir" : "Pausar");
    audio.update({ active: project.online(), paused });
    const rate = String(speeds[speed]).replace(".", ",") + "×";
    $("tempo").querySelector("span").textContent = rate;
    label($("tempo"), "Cambiar velocidad · " + rate);
  }
  function menu(open) {
    $("team-menu").hidden = !open;
    $("team-toggle").setAttribute("aria-expanded", String(open));
    if (open) {
      renderDetails();
      $("members").firstElementChild.focus();
    }
  }
  function select(room, person = null) {
    current = room;
    selected = person;
    menu(false);
    $("following").hidden = !person;
    if (person) {
      $("who").textContent = person.name + " · " + person.title;
      renderDetails();
      $("unfollow").focus({ preventScroll: true });
    }
    for (const button of $("rooms").children)
      button.setAttribute(
        "aria-pressed",
        String(!person && button.dataset.room === room.id),
      );
    view.location(room, person);
  }
  function follow(person) {
    select(current, person);
  }
  function reset() {
    select(rooms[0]);
    $("rooms").firstElementChild.focus({ preventScroll: true });
  }
  for (const room of rooms) {
    const button = document.createElement("button");
    button.dataset.room = room.id;
    button.setAttribute("aria-label", room.label);
    icon(button, room.id);
    button.append(caption("span", room.label));
    button.onclick = () => select(room);
    $("rooms").append(button);
  }
  for (const person of staff) {
    const button = document.createElement("button");
    const mark = caption("b", person.name[0]);
    mark.style.backgroundColor =
      "#" + person.color.toString(16).padStart(6, "0") + "52";
    mark.setAttribute("aria-hidden", "true");
    const title = caption("span", person.name);
    const line = caption("small", "");
    list.push(line);
    title.append(line);
    button.append(mark, title);
    button.onclick = () => follow(person);
    $("members").append(button);
  }
  $("count").textContent = staff.length;

  let lastDetail = 0;
  function loop(now) {
    if ($("studio").hidden) return;
    const dt = previous ? Math.min((now - previous) / 1000, 0.1) : 0;
    previous = now;
    if (!paused && project.online()) {
      time = (time + dt * speeds[speed]) % period;
      setNext();
      view.invalidate();
    }
    if (now - lastDetail > 150 && (selected || !$("team-menu").hidden)) {
      renderDetails();
      lastDetail = now;
    }
    view.draw(time, dt, reduced.matches);
    frame = requestAnimationFrame(loop);
  }
  function portal() {
    cancelAnimationFrame(frame);
    audio.update({ active: false });
    $("studio").hidden = true;
    $("project").hidden = false;
    $("back").focus();
  }
  function open() {
    $("studio").hidden = false;
    $("project").hidden = true;
    controls();
    previous = 0;
    view.invalidate();
    frame = requestAnimationFrame(loop);
  }
  function fallback() {
    portal();
    $("back").hidden = true;
    $("unavailable").hidden = false;
  }
  $("studio").hidden = false;
  $("project").hidden = true;
  $("to-project").onclick = portal;
  try {
    const { stage } = await import("./stage.mjs");
    view = stage($("view"), $("speeches"), follow, () => {
      selected = null;
      $("following").hidden = true;
    });
    select(current);
    view.draw(time, 0, true);
  } catch {
    fallback();
    return;
  }
  $("view").addEventListener("webglcontextlost", fallback);
  $("loading").hidden = true;
  $("back").hidden = false;
  $("back").onclick = () => {
    open();
    $("to-project").focus();
  };
  $("team-toggle").onclick = () => menu($("team-menu").hidden);
  $("close-team").onclick = () => {
    menu(false);
    $("team-toggle").focus();
  };
  $("unfollow").onclick = reset;
  $("studio").addEventListener("pointerdown", (e) => {
    if (!e.target.closest("#team-menu,#team-toggle")) menu(false);
  });
  $("studio").addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("team-menu").hidden) $("close-team").click();
      else reset();
    }
  });
  $("pause").onclick = () => {
    paused = !paused;
    controls();
  };
  reduced.onchange = () => {
    paused = reduced.matches;
    controls();
  };
  $("tempo").onclick = () => {
    speed = (speed + 1) % speeds.length;
    controls();
  };
  $("next-scene").onclick = () => {
    time = next.time;
    select(rooms.find((room) => room.id === next.room));
    setNext();
  };
  $("reset").onclick = () => select(current);
  $("plus").onclick = () => view.magnify(1.3);
  $("minus").onclick = () => view.magnify(1 / 1.3);
  $("expand").hidden = !document.fullscreenEnabled;
  $("expand").onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      $("expand").hidden = true;
      $("to-project").focus();
    }
  };
  document.addEventListener("fullscreenchange", () => {
    const full = document.fullscreenElement;
    icon($("expand"), full ? "shrink" : "expand");
    label(
      $("expand"),
      full ? "Salir de pantalla completa" : "Pantalla completa",
    );
  });
  if (!$("studio").hidden) open();
}
