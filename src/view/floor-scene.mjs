import { rooms, staff, sample } from "./day.mjs";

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

// Use fixed desk and meeting poses. Only an authorized snapshot can move
// an agent to a different phase, even when animations are running.
export function deskPose(actor, scene) {
  const agent = slot(actor, scene);
  if (!agent) return null;
  const { desk, state } = agent;
  const meeting = state === "planned" || (state === "review" && desk === 5);
  const pose = sample({ id: desk }, meeting ? 34 : 1);
  if ((state === "draft" || state === "accepted") && pose.action === "type")
    pose.action = "idle";
  pose.emoji = icons[state];
  return pose;
}

// Keep task references, names, credentials and authorizations in the board.
export function floorScene(
  select,
  {
    doc = document,
    loadStage = () => import("./stage.mjs"),
    loadExpansion = () => import("./expansion.mjs"),
  } = {},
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
    expansion,
    loadingWing,
    active,
    rendered,
    following,
    loading,
    frame,
    last,
    time = 0;
  let failed = false,
    paused = reduced.matches;
  for (const r of rooms) room.add(new win.Option(r.label, r.id));

  function hideScene(unavailable = false) {
    win.cancelAnimationFrame(frame);
    frame = 0;
    rendered = null;
    canvas.hidden = messages.hidden = camera.hidden = true;
    $("#no-scene").hidden = false;
    $("#no-scene").textContent = unavailable
      ? "Vista 3D no disponible. Elige un agente de la lista para consultar sus tareas."
      : "Preparando la oficina 3D…";
    if (unavailable) $("#viewport").classList.add("fallback");
  }
  function fallback() {
    failed = true;
    messages.replaceChildren();
    hideScene(true);
  }
  function focus(id) {
    following = id;
    room.value = "all";
    if (view && !failed)
      view.location(
        rooms[0],
        active?.roster.find((p) => (p.desk ?? p.id) === id),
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
    const switched = active.number !== rendered?.number;
    const recast = active.cast !== rendered?.cast;
    if (recast) {
      const { roster } = active;
      const layout =
        roster.length > staff.length ? expansion.wingLayout(roster) : null;
      view.configure({
        staff: roster,
        sample: (actor) =>
          actor.id >= 10
            ? expansion.wingPose(layout, actor)
            : deskPose(actor, active.scene),
        cards: () => [],
      });
    }
    if (switched) time = last = 0;
    if (switched || (recast && following !== null) || active.refocus)
      focus(following);
    if (
      switched ||
      JSON.stringify(active.scene) !== JSON.stringify(rendered.scene)
    )
      view.invalidate();
    rendered = active;
    $("#viewport").classList.remove("fallback");
    canvas.hidden = messages.hidden = camera.hidden = false;
    $("#no-scene").hidden = true;
    if (draw(0, switched || paused) && !frame)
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
          following = null;
          select(null, { keepCamera: true });
        },
      );
      return present();
    } catch {
      fallback();
    }
  }
  const expanded = () => active?.roster.length > staff.length;
  async function loadWing() {
    try {
      expansion = await loadExpansion();
      if (expanded()) present();
    } catch {
      if (expanded()) hideScene(true);
    } finally {
      loadingWing = undefined;
    }
  }
  function update(number, scene, desk, roster = staff) {
    if (failed) return;
    active = {
      number,
      scene,
      refocus: following !== desk,
      roster,
      cast: JSON.stringify(roster),
    };
    following = desk;
    return present();
  }
  function present() {
    if (!active || failed) return;
    if (!view) return (loading ??= start());
    if (expanded() && !expansion) {
      hideScene();
      return (loadingWing ??= loadWing());
    }
    try {
      paint();
    } catch {
      fallback();
    }
  }
  function clear() {
    win.cancelAnimationFrame(frame);
    frame = last = time = 0;
    active = following = rendered = null;
    canvas.hidden = camera.hidden = true;
    for (const bubble of messages.children) {
      bubble.hidden = true;
      bubble.textContent = "";
    }
  }
  canvas.addEventListener("webglcontextlost", fallback);
  room.onchange = () => {
    const target = rooms.find((r) => r.id === room.value);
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
