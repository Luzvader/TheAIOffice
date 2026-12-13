import { staff, sample } from "./day.mjs";
import {
  meetingFurniture,
  officeLayout,
  roomSummary,
  roomViews,
  seatFor,
} from "./site.mjs";

const icons = { planned: "📋", running: "💻", review: "🔎", accepted: "✅" };

function slot(actor, scene) {
  // Actor 9 visits the floor. Desk 9 is occupied by actor 10.
  if (actor.id > staff.length && actor.desk === undefined) return;
  const desk = actor.desk ?? actor.id;
  return scene.find((agent) => agent.desk === desk);
}

// A visitor without a desk has no task list in this office.
export function deskFor(actor, scene) {
  return slot(actor, scene)?.desk ?? null;
}

// Only a new authorized snapshot moves an agent between work and a meeting.
export function deskPose(actor, scene, site) {
  const agent = slot(actor, scene);
  if (!agent) return null;
  const { desk, state } = agent;
  const emoji = icons[state];
  if (!site) {
    const meeting = state === "planned" || (state === "review" && desk === 5);
    const pose = sample({ id: desk }, meeting ? 34 : 1);
    if ((state === "draft" || state === "accepted") && pose.action === "type")
      pose.action = "idle";
    return { ...pose, emoji };
  }
  const seat = seatFor(site, actor);
  if (!seat) return null;
  const teamRoom =
    state === "planned" && staff.find((p) => p.id === desk)?.room;
  if (teamRoom) {
    const room =
      site.rooms.find((r) => r.id === teamRoom) ??
      site.rooms.find((r) => r.id === "sun");
    const index =
      agent.role === "leader" ? 0 : desk === 3 || desk === 7 ? 1 : 2;
    const chair = meetingFurniture(room).chairs[index];
    return {
      x: room.x + chair.x,
      z: room.z + chair.z,
      angle: chair.angle,
      place: room.id,
      action: "talk",
      sit: 1,
      emoji,
    };
  }
  const { x, z, angle, roomId } = seat;
  const action =
    state === "review" && desk === 5
      ? "check"
      : state === "draft" || state === "accepted"
        ? "idle"
        : "type";
  return { x, z, angle, place: roomId, action, sit: 1, emoji };
}

// Only visual attributes and local seat numbers cross the renderer boundary.
function avatar({ id, desk, look, color, group, role }) {
  return { id, desk, look, color, group, role };
}

// Keep task references, names, credentials and authorizations in the board.
export function floorScene(
  select,
  { doc = document, loadStage = () => import("./stage.mjs") } = {},
) {
  const $ = (selector) => doc.querySelector(selector);
  const win = doc.defaultView;
  const canvas = $("#floor-view");
  const messages = $("#bubbles");
  const camera = $(".camera");
  const pause = $("#pause-motion");
  const room = $("#room-view");
  const reduced = win.matchMedia("(prefers-reduced-motion: reduce)");
  let view,
    views = [],
    active,
    rendered,
    following,
    loading,
    frame,
    last,
    time = 0;
  let failed = false,
    paused = reduced.matches;

  function fallback() {
    failed = true;
    hide();
    messages.replaceChildren();
    $("#no-scene").hidden = false;
    $("#no-scene").textContent =
      "Vista 3D no disponible. Elige un agente de la lista para consultar sus tareas.";
    $("#viewport").classList.add("fallback");
  }
  function focus(id) {
    following = id;
    room.value = "all";
    if (view && active && !failed)
      view.location(
        views[0],
        active.roster.find((p) => (p.desk ?? p.id) === id),
      );
  }
  // A lost rendering context must never clear a valid board or its controls.
  function draw(dt, instant) {
    try {
      view.draw(time, dt, instant);
      return !failed;
    } catch {
      fallback();
      return false;
    }
  }
  function run(now) {
    if (!active || failed) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    if (!paused) {
      time += dt;
      view.invalidate();
    }
    if (draw(dt, paused)) frame = win.requestAnimationFrame(run);
  }
  function controls() {
    pause.textContent = paused ? "Reanudar" : "Pausar";
    pause.title = "Animación de los agentes";
  }
  function paint() {
    if (!active || failed || !view) return;
    const switched =
      active.number !== rendered?.number ||
      active.project !== rendered?.project;
    const rebuilt = active.site !== rendered?.site;
    const recast = active.cast !== rendered?.cast;
    const previousRoom = room.value;
    if (rebuilt) {
      views = roomViews(active.site);
      room.replaceChildren(...views.map((r) => new win.Option(r.label, r.id)));
    }
    if (rebuilt || recast) {
      const { site, cast, roster } = active;
      view.configure({
        site,
        staff: roster,
        // A retired configuration cannot read the next floor's activity.
        sample: (actor) =>
          active?.site === site && active.cast === cast
            ? (active.poses.get(actor.id) ?? null)
            : null,
        cards: () => [],
      });
    }
    if (switched) time = last = 0;
    if (
      switched ||
      active.refocus ||
      ((rebuilt || recast) && following !== null)
    )
      focus(following);
    else if (rebuilt) {
      const target = views.find((r) => r.id === previousRoom) ?? views[0];
      room.value = target.id;
      view.location(target);
    }
    if (
      rebuilt ||
      recast ||
      JSON.stringify(active.scene) !== JSON.stringify(rendered.scene)
    )
      view.invalidate();
    rendered = active;
    canvas.hidden = messages.hidden = camera.hidden = false;
    $("#no-scene").hidden = true;
    if (draw(0, rebuilt || paused) && !frame)
      frame = win.requestAnimationFrame(run);
  }
  async function start() {
    try {
      const { stage } = await loadStage();
      view = stage(
        canvas,
        messages,
        (actor) => {
          if (!active || failed) return;
          const desk = deskFor(actor, active.scene);
          if (desk !== null) select(desk);
        },
        () => {
          if (!active || failed) return;
          following = null;
          select(null, { keepCamera: true });
        },
      );
      paint();
    } catch {
      fallback();
    }
  }
  function update(number, scene, desk, roster, { project, limit }) {
    const site =
      active?.project === project &&
      active.number === number &&
      active.site.limit === limit
        ? active.site
        : officeLayout(project, limit, number);
    const free = site.limit - roster.length;
    $("#space-summary").textContent =
      (free === 1 ? "1 puesto libre" : free + " puestos libres") +
      " · " +
      roomSummary(site);
    if (failed) return;
    const actors = roster.map(avatar);
    active = {
      project,
      number,
      site,
      scene,
      refocus: following !== desk,
      roster: actors,
      cast: JSON.stringify(actors),
      poses: new Map(
        actors.map((actor) => [actor.id, deskPose(actor, scene, site)]),
      ),
    };
    following = desk;
    if (!view) return (loading ??= start());
    try {
      paint();
    } catch {
      fallback();
    }
  }
  function hide() {
    win.cancelAnimationFrame(frame);
    frame = last = time = 0;
    active = following = rendered = null;
    views = [];
    room.replaceChildren();
    canvas.hidden = messages.hidden = camera.hidden = true;
  }
  function clear() {
    hide();
    $("#space-summary").textContent = "";
    for (const bubble of messages.children) {
      bubble.hidden = true;
      bubble.textContent = "";
    }
  }
  canvas.addEventListener("webglcontextlost", fallback);
  room.onchange = () => {
    const target = views.find((r) => r.id === room.value);
    if (!target || failed) return;
    following = null;
    select(null, { keepCamera: true });
    view.location(target);
  };
  $("#zoom-in").onclick = () => view.magnify(1.3);
  $("#zoom-out").onclick = () => view.magnify(1 / 1.3);
  pause.onclick = () => {
    paused = !paused;
    controls();
  };
  reduced.onchange = () => {
    paused = reduced.matches;
    controls();
  };
  controls();
  return { update, focus, clear };
}
