import { measure } from "./score.mjs";
import { render, sampleRate } from "./sounds.mjs";

// A single layer for each kind of activity, regardless of team size.
// Voices require a pair in the same room.
const effects = {
  // Sample, gain, minimum and maximum seconds between gestures.
  talk: ["voice", 0.17, 1.08, 1.95],
  type: ["keys", 0.31, 0.82, 1.9],
  check: ["click", 0.3, 1.4, 3.8],
  coffee: ["pour", 0.27, 3, 4],
  sip: ["cup", 0.17, 4.5, 8],
};

// Keep the two voices slightly apart and the low end in the centre.
const pan = {
  voice: -0.23,
  reply: 0.23,
  keys: -0.13,
  click: -0.12,
  cup: 0.15,
  pour: 0.18,
  hat: 0.18,
  brush: -0.2,
};
export function layers(poses, focus = "all") {
  const mix = {},
    speakers = new Set();
  for (const { action, place } of poses) {
    if (!Object.hasOwn(effects, action)) continue;
    if (action === "talk" && !speakers.has(place)) {
      speakers.add(place);
      continue;
    }
    const gain =
      focus === "all" || focus === "walk" || place === focus ? 1 : 0.22;
    mix[action] = Math.max(mix[action] ?? 0, gain);
  }
  return mix;
}

function channel(ctx) {
  const bus = ctx.createGain(),
    playing = new Set();
  bus.gain.value = 0;
  bus.connect(ctx.destination);
  return {
    volume(value) {
      bus.gain.setTargetAtTime(value, ctx.currentTime, 0.02);
    },
    play(buffer, time, level, rate, position = 0) {
      const source = ctx.createBufferSource(),
        gain = ctx.createGain();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      gain.gain.value = level;
      source.connect(gain);
      if (position && ctx.createStereoPanner) {
        const stereo = ctx.createStereoPanner();
        stereo.pan.value = position;
        gain.connect(stereo);
        stereo.connect(bus);
      } else gain.connect(bus);
      source.onended = () => playing.delete(source);
      playing.add(source);
      source.start(time);
    },
    stop() {
      bus.gain.setTargetAtTime(0, ctx.currentTime, 0.014);
      for (const source of playing) source.stop(ctx.currentTime + 0.08);
    },
  };
}

// Use the audio clock for both layers. The scene can run at different
// speeds or drop animation frames without altering the music's tempo.
export function soundtrack(
  scene,
  onError,
  create = () => new AudioContext(),
  clock = globalThis,
) {
  const instruments = new Map();
  let disposed = false;
  let ctx,
    timer,
    sleep,
    music,
    room,
    style,
    bar = 0,
    next = 0,
    reply = false;
  const due = new Map();

  function sample(name) {
    const data = render(name);
    const buffer = ctx.createBuffer(1, data.length, sampleRate);
    buffer.getChannelData(0).set(data);
    return buffer;
  }
  function schedule() {
    const now = ctx.currentTime;
    if (music && next <= now + 0.45) {
      const { notes, duration } = measure(style, bar++);
      for (const { sound } of notes) {
        if (!instruments.has(sound)) instruments.set(sound, sample(sound));
      }
      next = Math.max(next, ctx.currentTime + 0.04);
      for (const { sound, time, level, rate } of notes) {
        const position =
          sound === "felt" || sound === "rhodes"
            ? Math.log2(rate) * 0.18
            : pan[sound];
        music.play(instruments.get(sound), next + time, level, rate, position);
      }
      next += duration;
    }
    if (!room) return;
    const active = scene();
    for (const action of due.keys()) if (!active[action]) due.delete(action);
    for (const [action, weight] of Object.entries(active)) {
      if (due.get(action) > now) continue;
      const [name, level, min, max] = effects[action];
      const sound = action === "talk" && reply ? "reply" : name;
      if (action === "talk") reply = !reply;
      room.play(
        sample(sound),
        ctx.currentTime + 0.01,
        weight * level,
        0.95 + Math.random() * 0.1,
        pan[sound],
      );
      due.set(action, now + min + Math.random() * (max - min));
    }
  }
  function stop() {
    clock.clearInterval(timer);
    timer = undefined;
    music?.stop();
    room?.stop();
    music = room = undefined;
    due.clear();
  }
  function failed() {
    if (disposed) return;
    stop();
    if (ctx?.state === "running") ctx.suspend().catch(() => {});
    onError();
  }
  function mix({ style: choice, music: level, effects: ambient }) {
    if (disposed) return;
    if (!level && !ambient) {
      if (timer !== undefined) {
        stop();
        sleep = clock.setTimeout(() => ctx.suspend().catch(failed), 100);
      }
      return;
    }
    try {
      clock.clearTimeout(sleep);
      ctx ??= create();
      if (ctx.state !== "running") ctx.resume().catch(failed);
      if (timer === undefined) {
        timer = clock.setInterval(() => {
          try {
            schedule();
          } catch {
            failed();
          }
        }, 165);
      }
      if (!level || choice !== style) {
        music?.stop();
        music = undefined;
      }
      if (level) {
        if (style !== choice) bar = 0;
        if (!music) next = 0;
        style = choice;
        music ??= channel(ctx);
        music.volume(level);
      }
      if (ambient) {
        room ??= channel(ctx);
        room.volume(ambient);
      } else {
        room?.stop();
        room = undefined;
        due.clear();
      }
      schedule();
    } catch {
      failed();
    }
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    clock.clearTimeout(sleep);
    stop();
    instruments.clear();
    ctx?.close().catch(() => {});
  }
  return { mix, dispose };
}
