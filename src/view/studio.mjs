import { projectLayout, projectStaff, projectActivity } from "./project.mjs";
import { projectUI } from "./project-ui.mjs";
import {
  rooms as defaults,
  staff as demo,
  day,
  period,
  chapters,
} from "./day.mjs";
import { activity, cast } from "./activity.mjs";
import { runPath, subscribe, watchFloors } from "./link.mjs";
import { settings, floorName } from "./settings.mjs";
import { visit, subCEO } from "./visit.mjs";
import {
  DEFAULT_AGENT_LIMIT,
  MAX_AGENT_LIMIT,
  extraStaff,
} from "./staffing.mjs";
import { hrAppearance, officeLayout, roomViews, seatFor } from "./site.mjs";
import { mountAudio } from "./audio-panel.mjs";

const actions = {
  walk: "En camino",
  stand: "Esperando",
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

// Las claves de cada solicitud siguen en el flujo. Para el reparto se
// elige una gestión abierta y se indica cuántas atiende el residente.
function eventRoster(rows) {
  const pending = rows.filter(
    (p) =>
      p.role === "hr" && !["accepted", "failed", "cancelled"].includes(p.state),
  );
  const attending = pending.sort((a, b) => a.desk - b.desk)[0];
  const people = cast(rows.filter((p) => p.role !== "hr"));
  if (attending) {
    people.push({
      ...attending,
      ...hrAppearance,
      name: "Puesto " + attending.desk,
      title: "RRHH",
      requests: pending.length,
    });
    people.sort((a, b) => a.desk - b.desk);
  }
  return people;
}

// Los números de una ejecución son claves de evento. Solo la copia visual
// necesita plazas consecutivas si algún número no cabe en la planta.
function eventActors(roster, site) {
  const people = roster.slice(0, MAX_AGENT_LIMIT);
  const free = new Set(site.seats.map((s) => s.desk));
  const places = new Map();
  const ceo = people.find((p) => p.id === 1);
  if (ceo) {
    places.set(ceo, 1);
    free.delete(1);
  }
  for (const p of people) {
    if (p.role === "hr") places.set(p, site.hrSeat.desk);
    else if (p !== ceo && free.delete(p.desk)) places.set(p, p.desk);
  }
  return people.map((p) => {
    const desk =
      places.get(p) ?? (free.has(p.id) ? p.id : free.values().next().value);
    free.delete(desk);
    return { ...p, eventDesk: p.desk, desk };
  });
}

// Los perfiles y el estado de cada puesto se consultan solo en Studio.
function avatar({ id, desk, look, color, group, role, room }) {
  const visual = { id, desk, look, color, group, role };
  if (room === "sun" || room === "moon") visual.room = room;
  return visual;
}

export async function studio(project, labels, adapters = {}) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const speeds = [1, 1.5, 2, 0.5];
  let speed = 0,
    paused = reduced.matches;
  const projectMode = location.pathname === "/studio";
  let rooms = defaults,
    plan,
    floorPlan,
    editor;
  let current = rooms[0],
    selected = null;
  let time = chapters[0].time,
    previous = 0,
    frame;
  let view;
  const query = new URLSearchParams(location.hash.slice(1));
  const remote = projectMode || query.has("project") || query.has("run");
  const example =
    location.hash === "#local" &&
    location.protocol === "http:" &&
    location.hostname === "127.0.0.1";
  const scope = remote ? query.get("project") : "example";
  const live = example || remote;
  let connected = !live,
    status = live ? "Conectando" : "Simulación",
    roster = [],
    staff = [],
    avatars = [],
    guests = [],
    main,
    site,
    mainSite,
    actors = [],
    guided;
  const sites = new Map();
  let trip = null,
    visitor,
    floor,
    phase,
    noGPU = false,
    sceneReady = false,
    stopEvents,
    stopFloors;
  let portalActivity = false;
  const tasks = () => live || portalActivity;
  const online = () => (live ? connected : project.online());
  const list = new Map();
  const options = settings({
    scope: remote ? "session/" + scope : scope,
    remote,
    projectMode,
    example,
    change: (manualFloor) => {
      if (manualFloor && trip) {
        guests = [];
        finish();
      } else configure();
    },
    invite,
  });
  const followsFloors = !projectMode && remote && query.get("floors") === "1";
  let authorized = [],
    poses = [];
  const audio = (adapters.mountAudio ?? mountAudio)(
    $("studio"),
    () => ({
      poses,
      focus:
        poses[staff.findIndex((person) => person.id === selected?.id)]?.place ??
        current.id,
    }),
    () => {
      menu(false);
      options.close();
    },
  );
  function silence(reset = false) {
    poses = [];
    audio.update({ active: false, paused, reset });
  }
  function syncAudio() {
    audio.update({
      active:
        online() &&
        sceneReady &&
        !noGPU &&
        !$("studio").hidden &&
        (!followsFloors || authorized.includes(floor)),
      paused,
    });
  }
  // A live view without a floor poll cannot confirm the session on resume.
  if (remote && !followsFloors && location.protocol === "https:") {
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) silence(true);
      else syncAudio();
    });
  }
  function sample(person, t) {
    if (person.id === 9)
      return (
        visitor ?? {
          x: site.seats[0].x,
          z: site.seats[0].z,
          angle: site.seats[0].angle,
          action: "stand",
          place: "ceo",
          sit: 1,
        }
      );
    if (tasks()) return main.pose(person.id);
    if (person.id >= 10) {
      const { x, z, angle, roomId } = seatFor(site, person);
      return { x, z, angle, place: roomId, action: "stand", sit: 1 };
    }
    if (trip && person.id === 1)
      return {
        ...guided(person, 14),
        emoji: visitor?.action === "talk" ? "📋" : null,
      };
    return guided(person, trip ? 53.4 : t);
  }
  function cards() {
    if (visitor?.card && staff.some((p) => p.id === 1))
      return [
        {
          from: 1,
          to: 9,
          progress: visitor.card,
          recipient: visitor,
        },
      ];
    if (floor) return [];
    return tasks() ? main.cards : trip ? [] : undefined;
  }
  function renderDetails() {
    if (!floor)
      for (const p of roster.slice(MAX_AGENT_LIMIT)) {
        const line = list.get("desk-" + p.desk);
        const text = [p.name, p.title, labels[p.state]].join(" · ");
        if (line.textContent !== text) line.textContent = text;
      }
    for (const person of staff) {
      const detail = person.state
        ? labels[person.state]
        : projectMode
          ? "Sin actividad publicada"
          : "";
      const { place, action } = sample(person, time);
      const where = rooms.find((r) => r.id === place)?.label;
      const activity = actions[action] + (where ? " · " + where : "");
      const summary = [person.title, detail, activity]
        .filter(Boolean)
        .join(" · ");
      const item = list.get(person.id);
      if (item.textContent !== summary) item.textContent = summary;
      if (person.id === selected?.id) {
        if ($("activity").textContent !== activity)
          $("activity").textContent = activity;
        $("task").hidden = !detail;
        $("task").textContent = detail;
      }
    }
  }
  function layoutFor(level) {
    const seed = plan?.id ?? (scope || "example");
    const limit = plan
      ? (plan.agentLimit ?? DEFAULT_AGENT_LIMIT)
      : tasks()
        ? Math.min(
            MAX_AGENT_LIMIT,
            Math.max(
              DEFAULT_AGENT_LIMIT,
              level ? 0 : roster.filter((p) => p.role !== "hr").length,
            ),
          )
        : options.staffing(level).agentLimit;
    const cached = sites.get(level);
    if (cached?.seed === seed && cached.site.limit === limit)
      return cached.site;
    const layout = officeLayout(seed, limit, level);
    sites.set(level, { seed, site: layout });
    return layout;
  }
  function visitRoute(level, mode) {
    return (adapters.visit ?? visit)(level, mode, {
      main: layoutFor(0),
      upper: layoutFor(level),
    });
  }
  function configure(rebuild = true) {
    poses = [];
    const previousFloor = floor;
    const ground = layoutFor(0);
    if (trip && ground !== mainSite) {
      trip.route = visitRoute(trip.level, trip.mode);
      visitor = trip.route.at(trip.t);
    }
    floor = visitor?.floor ?? options.active();
    const nextSite = layoutFor(floor);
    if (site !== nextSite) {
      site = nextSite;
      rooms = roomViews(site);
      current = rooms.find((room) => room.id === current.id) ?? rooms[0];
      navigation();
    }
    options.displayFloor(floor, !tasks() && !trip);
    const style = options.style(floor);
    if (!tasks()) guided = (adapters.day ?? day)(style, site);
    if (rebuild || ground !== mainSite) {
      mainSite = ground;
      actors = floorPlan ? roster : eventActors(roster, ground);
      main = floorPlan
        ? projectActivity(ground)
        : (adapters.activity ?? activity)(options.style(0), ground);
      main.update(actors, true, !!trip);
    }
    const lead = { ...subCEO, title: floorName(trip?.level ?? floor) };
    staff = floor
      ? [lead, ...(tasks() ? [] : demo.slice(1))]
      : [...(tasks() ? actors : demo), ...(trip ? [lead] : [])];
    if (!tasks()) staff.push(...extraStaff(8, options.staffing(floor)));
    const visible = staff.map(avatar);
    avatars = visible;
    const people = new Map(staff.map((person) => [person.id, person]));
    try {
      view.configure({
        site,
        staff: visible,
        sample: ({ id }, t) => {
          const person = people.get(id);
          return !noGPU && avatars === visible && person
            ? sample(person, t)
            : null;
        },
        cards: () => (!noGPU && avatars === visible ? cards() : []),
        style: floorPlan ? { ...style, project: floorPlan } : style,
        mode: trip?.mode ?? options.connection(),
        upper: floor > 0,
      });
    } catch {
      fallback();
    }
    const previousPerson = selected;
    const retained =
      previousFloor === floor &&
      !trip &&
      previousPerson &&
      staff.find((person) =>
        previousPerson.eventDesk !== undefined
          ? person.eventDesk === previousPerson.eventDesk &&
            person.role === previousPerson.role
          : person.id === previousPerson.id &&
            person.desk === previousPerson.desk &&
            person.role === previousPerson.role,
      );
    selected = null;
    members();
    select(current, trip && trip.follow ? lead : retained || null, false);
    controls();
  }
  function invite(level) {
    if (
      !options.has(0) ||
      !options.has(level) ||
      !level ||
      !options.connection()
    )
      return;
    if (trip) {
      guests.push(level);
      return;
    }
    options.close();
    const route = visitRoute(level, options.connection());
    trip = {
      level,
      mode: options.connection(),
      route,
      t: paused && reduced.matches ? route.meeting + 2.6 : 0,
      follow: true,
    };
    visitor = route.at(trip.t);
    phase = "";
    $("journey").hidden = false;
    main.update(actors, paused, true);
    configure(false);
    travel(0);
  }
  function finish() {
    visitor = trip = null;
    $("journey").hidden = true;
    $("journey-label").textContent = "";
    main.update(actors, paused);
    configure(false);
    if (guests.length) invite(guests.shift());
  }
  function travel(dt) {
    trip.t += dt;
    if (trip.t >= trip.route.duration) {
      finish();
      return;
    }
    visitor = trip.route.at(trip.t);
    if (visitor.floor !== floor) configure(false);
    const via =
      visitor.via === "lift" ? "Ascensor" : visitor.via ? "Escalera" : "";
    const nextPhase =
      via ||
      (visitor.action === "talk"
        ? "Reparto en Dirección"
        : trip.t < trip.route.meeting
          ? "Hacia Dirección"
          : "De vuelta");
    if (nextPhase !== phase) {
      phase = nextPhase;
      $("journey-label").textContent = "SubCEO " + trip.level + " · " + phase;
    }
  }
  $("link-lost").onclick = () => location.reload();
  $("skip-visit").onclick = () => {
    guests = [];
    finish();
  };
  let next;
  function setNext() {
    const chapter = chapters.find((c) => c.time > time) ?? chapters[0];
    if (next === chapter) return;
    next = chapter;
    label($("next-scene"), "Siguiente escena · " + chapter.title);
  }
  function controls() {
    const stopped = paused || !online();
    $("live").textContent = !online()
      ? live
        ? status
        : "Sin conexión"
      : paused
        ? "En pausa"
        : portalActivity
          ? "Portal"
          : status;
    $("live").classList.toggle("stopped", stopped);
    $("pause").disabled = !online();
    $("next-scene").hidden = tasks() || !!trip;
    $("next-scene").disabled = !online();
    $("to-project").hidden = live;
    $("advance").hidden = !example || !roster.length || !!floor;
    $("link-message").textContent = live ? status : "";
    $("retry").hidden = !live || connected;
    $("link-lost").hidden =
      projectMode || !live || connected || status !== "Sin conexión";
    setNext();
    icon($("pause"), stopped ? "play" : "pause");
    label($("pause"), stopped ? "Reproducir" : "Pausar");
    syncAudio();
    const rate = String(speeds[speed]).replace(".", ",") + "×";
    $("tempo").querySelector("span").textContent = rate;
    label($("tempo"), "Cambiar velocidad · " + rate);
  }
  function menu(open) {
    if (noGPU) return;
    $("team-menu").hidden = !open;
    $("team-toggle").setAttribute("aria-expanded", String(open));
    if (open) {
      renderDetails();
      ($("members").querySelector("button") ?? $("close-team")).focus();
    }
  }
  function select(room, person = null, manual = true) {
    if (trip && manual) trip.follow = person?.id === 9;
    current = room;
    selected = person;
    editor?.details(person);
    menu(false);
    $("following").hidden = !person;
    if (!person) {
      for (const field of ["who", "activity", "task"])
        $(field).textContent = "";
    }
    if (person) {
      $("who").textContent = person.name + " · " + person.title;
      renderDetails();
      if (manual) $("unfollow").focus({ preventScroll: true });
    }
    for (const button of $("rooms").children) {
      const active = !person && button.dataset.room === room.id;
      button.setAttribute("aria-pressed", String(active));
      if (active)
        button.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
    view.location(
      room,
      person ? avatars.find((p) => p.id === person.id) : null,
    );
  }
  function follow({ id }) {
    const person = staff.find((p) => p.id === id);
    if (person) select(current, person);
  }
  function reset() {
    if (noGPU && !selected) return;
    const target = noGPU
      ? $("members").children[staff.indexOf(selected)]
      : $("rooms").firstElementChild;
    select(rooms[0]);
    target.focus({ preventScroll: !noGPU });
  }
  function navigation() {
    $("rooms").replaceChildren();
    for (const room of rooms) {
      const button = document.createElement("button");
      button.dataset.room = room.id;
      button.setAttribute("aria-label", room.label);
      icon(button, room.icon ?? room.id);
      button.append(caption("span", room.label));
      button.onclick = () => select(room);
      $("rooms").append(button);
    }
  }
  function members() {
    list.clear();
    $("members").replaceChildren();
    const hr = staff.find((p) => p.role === "hr");
    $("hr-presence").textContent = hr
      ? "RRHH · En consulta · " +
        (hr.requests === 1 ? "1 solicitud" : hr.requests + " solicitudes")
      : "RRHH · En espera · No ocupa plaza";
    for (const person of staff) {
      const button = document.createElement("button");
      const mark = caption("b", person.name[0]);
      mark.style.backgroundColor =
        "#" + person.color.toString(16).padStart(6, "0") + "52";
      mark.setAttribute("aria-hidden", "true");
      const title = caption("span", person.name);
      const line = caption("small", "");
      list.set(person.id, line);
      title.append(line);
      button.append(mark, title);
      button.onclick = () => follow(person);
      $("members").append(button);
    }
    const extras = floor ? [] : roster.slice(MAX_AGENT_LIMIT);
    $("members-overflow").textContent = extras.length
      ? "La vista 3D muestra los primeros " +
        MAX_AGENT_LIMIT +
        " puestos. El resto figura en esta lista."
      : "";
    for (const p of extras) {
      const line = caption("p", "");
      list.set("desk-" + p.desk, line);
      $("members").append(line);
    }
    $("count").textContent = staff.length + extras.length;
    $("members-empty").hidden = !!(staff.length + extras.length);
    $("members-empty").textContent = connected
      ? "Sin puestos en esta ejecución"
      : status;
    renderDetails();
  }

  function draw(dt, instant) {
    try {
      poses = view.draw(time, dt, instant) ?? poses;
    } catch {
      fallback();
      return;
    }
    if (!sceneReady && !noGPU) {
      sceneReady = true;
      syncAudio();
    }
  }
  let lastDetail = 0;
  function loop(now) {
    if ($("studio").hidden || (projectMode && !connected)) return;
    const dt = previous ? Math.min((now - previous) / 1000, 0.1) : 0;
    previous = now;
    if (!paused && online()) {
      const elapsed = dt * speeds[speed];
      time = (time + elapsed) % period;
      if (tasks()) main.step(elapsed);
      if (trip) travel(elapsed);
      setNext();
      view.invalidate();
    }
    if (now - lastDetail > 150 && (selected || !$("team-menu").hidden)) {
      renderDetails();
      lastDetail = now;
    }
    draw(dt, reduced.matches);
    frame = requestAnimationFrame(loop);
  }
  function portal() {
    cancelAnimationFrame(frame);
    silence();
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
    noGPU = true;
    sceneReady = false;
    silence();
    $("sound-toggle").hidden = true;
    $("studio").classList.add("no-gpu");
    $("team-menu").hidden = false;
    view = { configure() {}, location() {}, draw() {}, invalidate() {} };
    $("loading").hidden = true;
    if (!live) {
      $("back").textContent = "← Oficina";
      $("unavailable").hidden = false;
    }
  }
  $("studio").hidden = false;
  $("project").hidden = true;
  if (projectMode) $("studio").classList.add("in-project", "locked");
  $("to-project").onclick = portal;
  try {
    if (!$("view").getContext("webgl2", { antialias: true, alpha: true }))
      throw new Error("NO_WEBGL");
    const stage = adapters.stage ?? (await import("./stage.mjs")).stage;
    view = stage($("view"), $("speeches"), follow, () => {
      selected = null;
      editor?.details(null);
      if (trip) trip.follow = false;
      $("following").hidden = true;
    });
  } catch {
    fallback();
  }
  if (!projectMode) {
    configure();
    draw(0, true);
  }
  $("view").onclick = (e) => {
    if (
      options.connection() &&
      !trip &&
      view.atConnection?.(e.clientX, e.clientY)
    )
      options.show("floor-panel");
  };
  $("view").addEventListener("webglcontextlost", fallback);
  $("loading").hidden = true;
  $("back").hidden = false;
  function localRoster(rows) {
    const people = eventRoster(rows);
    for (const p of people)
      if (p.role === "hr") p.name = "Clara";
      else if (p.id >= 1 && p.id <= demo.length) p.name = demo[p.id - 1].name;
    return people;
  }
  $("back").onclick = () => {
    const snap = project.snapshot();
    if (snap.some((p) => p.state !== "draft") || portalActivity) {
      portalActivity = snap.some((p) => p.state !== "draft");
      roster = portalActivity ? localRoster(snap) : [];
      configure();
      $("tour").hidden = !portalActivity;
    }
    open();
    $("to-project").focus();
  };
  $("team-toggle").onclick = () => {
    options.close();
    menu($("team-menu").hidden);
  };
  $("close-team").onclick = () => {
    menu(false);
    $("team-toggle").focus();
  };
  $("unfollow").onclick = reset;
  $("studio").addEventListener("pointerdown", (e) => {
    if (!e.target.closest("#team-menu,#team-toggle")) menu(false);
    if (!e.target.closest("#office-menu,#office-toggle,#live,#floor-link"))
      options.close();
  });
  $("studio").addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!$("office-menu").hidden) $("close-office").click();
      else if (!noGPU && !$("team-menu").hidden) $("close-team").click();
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
    select(
      rooms.find((room) => room.id === next.room) ??
        rooms.find((room) => room.id === "sun") ??
        rooms[0],
    );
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
  function update(snapshot) {
    if (!snapshot) {
      connected = false;
      authorized = [];
      silence();
      stopEvents?.();
      stopFloors?.();
      audio.dispose();
      $("sound-toggle").hidden = true;
      $("journey-label").textContent = "";
      $("project-key").value = $("run-key").value = "";
      guests = [];
      trip = visitor = null;
      $("journey").hidden = true;
      options.setLevels([0]);
    }
    connected = !!snapshot;
    status = connected
      ? example
        ? "Motor local"
        : "En directo"
      : "Sin conexión";
    const next = example
      ? localRoster(snapshot ?? [])
      : eventRoster(snapshot ?? []);
    const identity = (p) => [p.id, p.desk, p.role, p.requests];
    const same =
      connected &&
      JSON.stringify(next.map(identity)) ===
        JSON.stringify(roster.map(identity));
    roster = next;
    if (!same) configure();
    else {
      const updates = new Map(roster.map((p) => [p.desk, p]));
      for (const p of actors) {
        const row = updates.get(p.eventDesk);
        p.state = row.state;
        p.version = row.version;
      }
      main.update(actors, paused || noGPU, !!trip);
      renderDetails();
      if (!staff.length) members();
      controls();
      view.invalidate();
    }
    const button = $("advance");
    button.hidden = !example || !roster.length || !!floor;
    if (example && roster.length) {
      const command =
        roster[2].state === "draft"
          ? roster[0].state === "draft"
            ? "meet"
            : "assign"
          : {
              planned: "work",
              running: "review",
              review: "finish",
              accepted: "reset",
            }[roster[2].state];
      button.textContent = {
        meet: "Reunir a Dirección",
        assign: "Repartir tareas",
        work: "Empezar a trabajar",
        review: "Enviar a revisión",
        finish: "Aceptar entrega",
        reset: "Nuevo encargo",
      }[command];
      button.disabled = false;
      button.onclick = async () => {
        button.disabled = true;
        try {
          const result = await fetch("/local/" + command, {
            method: "POST",
            headers: { "X-Office-Example": "1" },
          });
          if (!result.ok) throw new Error();
        } catch {
          button.disabled = false;
          $("link-message").textContent = "No se pudo avanzar el ejemplo.";
          options.show("run-panel");
        }
      };
    }
  }
  if (projectMode) {
    editor = projectUI({
      options,
      inspect: (desk) =>
        select(
          current,
          staff.find((p) => p.desk === desk),
          false,
        ),
      clear() {
        cancelAnimationFrame(frame);
        connected = false;
        silence(true);
        plan = floorPlan = undefined;
        roster = [];
        sites.clear();
        current = defaults[0];
        selected = null;
        configure();
        $("view").hidden = true;
        $("speeches").hidden = true;
      },
      apply(next, snapshot) {
        const first = !connected;
        const changed = JSON.stringify(plan) !== JSON.stringify(next);
        const people = projectStaff(next, snapshot);
        connected = true;
        status = location.protocol === "https:" ? "En directo" : "Ejemplo";
        if (changed) {
          plan = next;
          floorPlan = projectLayout(plan);
          roster = people;
          configure();
        } else {
          for (const actor of roster) {
            const row = people.find((p) => p.desk === actor.desk);
            actor.state = row.state;
            actor.version = row.version;
          }
          main.update(roster, paused || noGPU);
          editor?.details(selected);
          renderDetails();
          view.invalidate();
        }
        if (first) {
          $("view").hidden = false;
          $("speeches").hidden = false;
          draw(0, true);
          open();
        }
      },
    });
  } else if (live) {
    window.addEventListener("offline", () => update(null));
    try {
      if (remote && location.protocol !== "https:")
        throw new Error("HTTPS_REQUIRED");
      const path = example ? "/local/events" : runPath(scope, query.get("run"));
      stopEvents = subscribe(path, (snapshot) => {
        update(snapshot);
        if (connected && followsFloors && !stopFloors) startWatching();
      });
      function startWatching() {
        stopFloors = watchFloors(scope, (board) => {
          if (!board) {
            $("floor-message").textContent = "Plantas no disponibles.";
            update(null);
            return;
          }
          if (board.suspended) {
            authorized = [];
            silence();
            return;
          }
          const { levels, visits } = board;
          const cancelTrip =
            trip && (!levels.includes(0) || !levels.includes(trip.level));
          const revoked =
            cancelTrip || (options.has(floor) && !levels.includes(floor));
          // The fallback floor is only a display choice. Wait for a fresh
          // confirmation before playing there after a revocation.
          authorized = revoked ? [] : levels;
          if (revoked) silence();
          guests = guests.filter((n) => levels.includes(n));
          if (cancelTrip) {
            guests = [];
            finish();
          }
          options.setLevels(levels);
          if (connected) for (const level of visits) invite(level);
          syncAudio();
        });
      }
    } catch {
      update(null);
    }
  }
  window.addEventListener("hashchange", () => location.reload());
  window.addEventListener("pagehide", (e) => {
    if (live && !projectMode) update(null);
    if (!e.persisted) audio.dispose();
  });
  window.addEventListener("pageshow", (e) => {
    if (live && e.persisted) location.reload();
  });
  if (!projectMode && !$("studio").hidden) open();
}
