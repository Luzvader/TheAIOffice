import { layers, soundtrack } from "./audio.mjs";

// The host supplies only current poses and focus, and controls when
// this view is allowed to play. No subscription to project events here.
export function mountAudio(root, scene, onOpen = () => {}) {
  const $ = (id) => root.querySelector("#" + id);
  const panel = $("sound-menu"),
    toggle = $("sound-toggle");
  const styles = [...$("music-style").querySelectorAll("input")];
  const channels = ["effects", "music"];
  const key = "office.audio.v1";
  const controller = new AbortController();
  const { signal } = controller;
  let active = false,
    paused = false;
  // Remember style and levels only. Each page starts silent.
  for (const id of channels) $(id).checked = false;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    for (const id of channels) {
      if (Number.isInteger(saved?.[id]) && saved[id] >= 0 && saved[id] <= 100)
        $(id + "-level").value = saved[id];
    }
    for (const radio of styles)
      if (radio.value === saved?.style) radio.checked = true;
  } catch {
    /* Controls also work with storage disabled. */
  }

  function show(open) {
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      onOpen();
      $("effects").focus({ preventScroll: true });
    }
  }
  function close() {
    show(false);
    toggle.focus();
  }
  toggle.addEventListener("click", () => show(panel.hidden), { signal });
  $("close-sound").addEventListener("click", close, { signal });
  root.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.target.closest("#sound-menu,#sound-toggle")) show(false);
    },
    { signal },
  );
  root.addEventListener(
    "keydown",
    (e) => {
      if (!panel.hidden && e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    },
    { signal, capture: true },
  );
  panel.addEventListener(
    "focusout",
    (e) => {
      if (
        e.relatedTarget &&
        !panel.contains(e.relatedTarget) &&
        e.relatedTarget !== toggle
      )
        show(false);
    },
    { signal },
  );

  const createPlayer = () =>
    soundtrack(
      () => {
        const { poses, focus } = scene();
        return layers(poses, focus);
      },
      () => {
        for (const id of channels) $(id).checked = false;
        indicate(false);
        $("sound-status").textContent =
          "No se pudo iniciar el sonido en este navegador.";
      },
    );
  let player = createPlayer();
  function indicate(playing) {
    toggle.classList.toggle("audible", playing);
    toggle
      .querySelector("use")
      .setAttribute("href", playing ? "#i-speaker" : "#i-muted");
  }
  function sync(save = false) {
    if (signal.aborted) return;
    const preferences = { style: styles.find((r) => r.checked).value };
    const enabled = active && !root.hidden && !document.hidden;
    const levels = {};
    for (const id of channels) {
      const value = Number($(id + "-level").value);
      preferences[id] = value;
      $(id + "-value").textContent = value + " %";
      levels[id] = enabled && $(id).checked ? value / 100 : 0;
    }
    if (paused) levels.effects = 0;
    if (save) {
      try {
        localStorage.setItem(key, JSON.stringify(preferences));
      } catch {
        /* Tab only. */
      }
    }
    $("sound-status").textContent = !active
      ? "Sin conexión. El sonido está en pausa."
      : paused && $("effects").checked
        ? "Reanuda la animación para oír los efectos."
        : "";
    indicate(!!(levels.music || levels.effects));
    player.mix({ ...levels, style: preferences.style });
  }
  function update(state) {
    if (signal.aborted) return;
    if (state.reset) {
      for (const id of channels) $(id).checked = false;
      player.dispose();
      player = createPlayer();
    }
    active = state.active;
    paused = state.paused;
    if (!active) show(false);
    sync();
  }
  function dispose() {
    if (signal.aborted) return;
    controller.abort();
    observer.disconnect();
    player.dispose();
    show(false);
    indicate(false);
  }
  panel.addEventListener("input", () => sync(true), { signal });
  document.addEventListener("visibilitychange", () => sync(), { signal });
  window.addEventListener(
    "pagehide",
    (e) => {
      if (e.persisted) player.mix({ music: 0, effects: 0 });
      else dispose();
    },
    { signal },
  );
  window.addEventListener("pageshow", () => sync(), { signal });
  const observer = new MutationObserver(() => {
    if (!root.isConnected) dispose();
    else sync();
  });
  observer.observe(root, { attributes: true, attributeFilter: ["hidden"] });
  observer.observe(root.parentNode, { childList: true });
  return { update, dispose };
}
