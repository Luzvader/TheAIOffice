// Short mono samples, generated locally. A new performance of each
// office sound is made on demand. Pitched instruments are reusable.
export const sampleRate = 24000;
const tau = 2 * Math.PI;
const { sin, exp } = Math;
const random = (a, b) => a + Math.random() * (b - a);
const noise = () => random(-1, 1);
const buffer = (seconds) => new Float32Array(Math.round(seconds * sampleRate));

function add(data, start, length, wave) {
  const first = Math.round(start * sampleRate);
  const size = Math.min(data.length - first, Math.round(length * sampleRate));
  for (let i = 0; i < size; i++) {
    const t = i / sampleRate;
    data[first + i] += wave(t) * Math.min(1, t * 900, (size - i - 1) / 240);
  }
}

// A gentle double string and a short hammer transient for felt piano.
// The electric keys have a fading tine and a slow drift in pitch.
function keys(name) {
  const bass = name === "bass";
  const data = buffer(bass ? 1.65 : 3.4);
  const hz = bass ? 65.4064 : 261.6256;
  add(data, 0, 3.4, (t) => {
    const p = t * tau * hz;
    if (bass) {
      const pluck = p + 0.12 * (1 - exp(-t * 80));
      return (
        (1 - exp(-120 * t)) *
        exp(-2.8 * t) *
        (0.64 * sin(pluck) +
          0.31 * sin(2 * pluck) +
          0.18 * exp(-5 * t) * sin(3 * pluck) +
          0.09 * exp(-18 * t) * noise())
      );
    }
    const attack = (1 - exp(-90 * t)) * exp(-1.35 * t);
    if (name === "rhodes") {
      const wobble = p + 0.24 * sin(tau * 0.68 * t);
      return (
        attack *
        (0.66 * sin(wobble + 0.48 * exp(-3 * t) * sin(2.003 * p)) +
          0.12 * sin(2 * wobble))
      );
    }
    return (
      attack *
      (0.33 * sin(p) +
        0.28 * sin(p * 1.0018) +
        0.24 * exp(-1.2 * t) * sin(2.001 * p) +
        0.13 * exp(-2 * t) * sin(3.005 * p) +
        0.09 * exp(-4 * t) * sin(4.012 * p) +
        0.04 * exp(-50 * t) * noise())
    );
  });
  // Diffuse, very quiet early reflections.
  if (!bass)
    for (const delay of [1289, 2027, 3457]) {
      for (let i = delay; i < data.length; i++)
        data[i] += 0.12 * data[i - delay];
    }
  return data;
}

function drums(name) {
  const data = buffer(name === "brush" ? 1.26 : 0.55);
  let low = 0;
  add(data, 0, 1.26, (t) => {
    low += 0.36 * (noise() - low);
    if (name === "kick")
      return 0.88 * exp(-8 * t) * sin(tau * 52 * t + 12 * (1 - exp(-40 * t)));
    if (name === "snare")
      return (
        0.65 * low * exp(-13 * t) + 0.25 * sin(tau * 178 * t) * exp(-23 * t)
      );
    if (name === "hat") return 0.62 * noise() * exp(-34 * t);
    return low * (0.45 + 0.31 * sin(9 * t)) * sin((Math.PI * t) / 1.26);
  });
  return data;
}

// Wordless syllables. Vary vowel resonances and intonation without speech input.
function murmur(reply) {
  const data = buffer(1.05);
  const pitch = reply ? random(180, 212) : random(127, 155);
  const contour = reply ? [1, 1.09, 0.94] : [0.95, 1.08, 1.03, 0.9];
  let at = 0;
  for (const inflection of contour) {
    const hz = pitch * inflection,
      length = random(0.13, 0.215);
    const vowel = random(2.1, 4.4);
    add(data, at, length, (t) => {
      const k = t / length;
      const p = tau * hz * t * (1.025 - 0.032 * k);
      return (
        sin(Math.PI * k) ** 1.5 *
        (0.21 * sin(p) +
          0.25 * sin(2 * p) +
          0.23 * sin(Math.round(vowel) * p) +
          0.09 * sin(Math.round(vowel + 4) * p) +
          0.032 * noise())
      );
    });
    at += length + random(0.01, 0.055);
  }
  return data;
}

function typing(click) {
  const data = buffer(click ? 0.25 : 0.85);
  const count = click ? 1 : Math.floor(random(3, 7));
  let at = 0;
  for (let i = 0; i < count; i++) {
    const hz = click ? 1250 : random(285, 500);
    const strength = random(0.62, 1);
    for (const release of [false, true]) {
      const start = at + (release ? random(0.043, 0.068) : 0);
      let low = 0;
      add(data, start, 0.072, (t) => {
        low += 0.52 * (noise() - low);
        const p = tau * hz * t * (release ? 1.55 : 1);
        return (
          (release ? 0.45 : 1) *
          strength *
          exp(-75 * t) *
          (0.85 * low + 0.4 * sin(p) + 0.18 * sin(2.8 * p))
        );
      });
    }
    at += random(0.082, 0.144);
  }
  return data;
}

function coffee(pour) {
  const data = buffer(pour ? 1.7 : 0.64);
  if (pour) {
    let low = 0;
    add(data, 0, 1.45, (t) => {
      low += 0.18 * (noise() - low);
      return (
        (low * 0.52 + 0.085 * sin(t * tau * 96)) * sin((Math.PI * t) / 1.45)
      );
    });
    for (let i = 0; i < 34; i++) {
      const hz = random(380, 1550);
      add(
        data,
        random(0.12, 1.56),
        0.105,
        (t) => 0.13 * exp(-45 * t) * sin(tau * t * (hz + t * 3600)),
      );
    }
  } else {
    const hz = random(970, 1220);
    add(data, 0, 0.6, (t) => {
      const p = tau * hz * t;
      return (
        0.44 * exp(-65 * t) * sin(tau * 282 * t) +
        0.22 * exp(-10 * t) * sin(p) +
        0.115 * exp(-17 * t) * sin(2.56 * p)
      );
    });
    add(data, 0.085, 0.44, (t) => 0.085 * exp(-14 * t) * sin(tau * hz * t));
  }
  return data;
}

export function render(name) {
  let data;
  if (["felt", "rhodes", "bass"].includes(name)) data = keys(name);
  else if (["voice", "reply"].includes(name)) data = murmur(name === "reply");
  else if (["keys", "click"].includes(name)) data = typing(name === "click");
  else if (["pour", "cup"].includes(name)) data = coffee(name === "pour");
  else data = drums(name);
  for (let i = 0; i < data.length; i++) {
    data[i] = Math.tanh(data[i]) * Math.min(1, (data.length - 1 - i) / 480);
  }
  return data;
}
