import { rooms, staff, sample } from "./day.mjs";

const $ = (selector) => document.querySelector(selector);
const icons = { planned: "📋", running: "💻", review: "🔎", accepted: "✅" };

function slot(actor, scene) {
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
export function floorScene(select) {
  const canvas = $("#floor-view");
  const messages = $("#bubbles");
  const camera = $(".camera");
  const pause = $("#pause-motion");
  const room = $("#room-view");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let view,
    active,
    rendered,
    following,
    loading,
    frame,
    last,
    time = 0;
  let failed = false,
    paused = reduced.matches;
  for (const r of rooms) room.add(new Option(r.label, r.id));

  function fallback() {
    failed = true;
    cancelAnimationFrame(frame);
    messages.replaceChildren();
    $("#viewport").classList.add("fallback");
    camera.hidden = true;
    $("#no-scene").hidden = false;
    $("#no-scene").textContent =
      "Vista 3D no disponible. Elige un agente de la lista para consultar sus tareas.";
  }
  function focus(id) {
    following = id;
    room.value = "all";
    if (view && !failed)
      view.location(
        rooms[0],
        staff.find((p) => (p.desk ?? p.id) === id),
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
    if (draw(dt, paused)) frame = requestAnimationFrame(run);
  }
  function controls() {
    pause.textContent = paused ? "Reanudar" : "Pausar";
    pause.title = "Animación de los agentes";
  }
  function paint() {
    if (!active || failed || !view) return;
    const switched = active.number !== rendered?.number;
    if (switched) {
      time = last = 0;
      focus(following);
    }
    if (
      switched ||
      JSON.stringify(active.scene) !== JSON.stringify(rendered.scene)
    )
      view.invalidate();
    rendered = active;
    canvas.hidden = camera.hidden = false;
    $("#no-scene").hidden = true;
    if (draw(0, switched || paused) && !frame)
      frame = requestAnimationFrame(run);
  }
  async function start() {
    try {
      const { stage } = await import("./stage.mjs");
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
      view.configure({
        staff,
        sample: (actor) => deskPose(actor, active.scene),
        // Renderers with animated assignments must suppress scripted cards.
        cards: () => [],
        ambientTime: 0,
      });
      paint();
    } catch {
      fallback();
    }
  }
  function update(number, scene, desk) {
    if (failed) return;
    active = { number, scene };
    if (following !== desk) focus(desk);
    if (!view) loading ??= start();
    else paint();
  }
  function clear() {
    cancelAnimationFrame(frame);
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
