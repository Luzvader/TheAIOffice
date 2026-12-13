// Each line is a bar: bass, four-note piano voicing and two answers
// for the melody. Pitches are MIDI numbers; rests are written as zero.
const pieces = {
  standard: {
    bpm: 66,
    bars: [
      [38, [54, 57, 61, 64], [69, 73, 76], [78, 76, 73]],
      [35, [54, 57, 62, 66], [73, 71, 0], [71, 69, 66]],
      [43, [55, 59, 62, 66], [69, 71, 74], [71, 74, 78]],
      [40, [55, 59, 62, 66], [71, 0, 66], [76, 0, 74]],
      [42, [54, 57, 61, 64], [68, 69, 73], [73, 76, 81]],
      [35, [54, 57, 62, 66], [74, 73, 71], [78, 74, 71]],
      [43, [55, 59, 62, 69], [66, 69, 71], [74, 71, 69]],
      [33, [52, 57, 61, 67], [69, 0, 64], [71, 69, 0]],
    ],
  },
  lofi: {
    bpm: 74,
    bars: [
      [41, [57, 60, 64, 67], [72, 69, 0], [76, 72, 69]],
      [40, [55, 59, 62, 67], [67, 71, 74], [71, 67, 0]],
      [38, [53, 57, 60, 64], [72, 69, 65], [69, 72, 76]],
      [43, [53, 57, 59, 64], [67, 0, 0], [74, 71, 0]],
      [36, [52, 55, 59, 62], [64, 67, 71], [72, 76, 79]],
      [33, [52, 55, 60, 64], [72, 0, 67], [76, 72, 0]],
      [38, [53, 57, 60, 64], [65, 69, 72], [69, 65, 64]],
      [43, [53, 57, 59, 62], [71, 69, 0], [62, 67, 0]],
    ],
  },
  jazz: {
    bpm: 88,
    bars: [
      [36, [51, 58, 62, 67], [67, 70, 74], [75, 74, 70]],
      [41, [51, 57, 62, 67], [72, 69, 67], [69, 72, 74]],
      [34, [53, 57, 62, 65], [65, 67, 69], [77, 74, 72]],
      [43, [53, 59, 62, 64], [71, 0, 74], [71, 67, 0]],
      [36, [51, 55, 58, 62], [75, 74, 70], [67, 70, 72]],
      [41, [51, 57, 60, 62], [69, 67, 65], [69, 72, 75]],
      [34, [50, 55, 60, 65], [62, 65, 70], [74, 72, 70]],
      [43, [53, 59, 62, 68], [68, 67, 0], [71, 74, 0]],
    ],
  },
};

export function measure(style, index) {
  const { bpm, bars } = pieces[style];
  const beat = 60 / bpm;
  const [root, chord, theme, answer] = bars[index % bars.length];
  const phrase = Math.floor(index / bars.length) % 4;
  const notes = [];
  function hit(sound, at, level, pitch = 60) {
    const base = sound === "bass" ? 36 : 60;
    notes.push({
      sound,
      time: at * beat,
      level,
      rate: 2 ** ((pitch - base) / 12),
    });
  }
  const jazz = style === "jazz",
    lofi = style === "lofi";
  const piano = lofi ? "rhodes" : "felt";
  const swing = jazz ? 2 / 3 : lofi ? 0.57 : 0.5;
  hit("bass", 0, jazz ? 0.24 : 0.17, root);
  if (jazz) {
    const next = bars[(index + 1) % bars.length][0];
    hit("bass", 2, 0.19, root + 7);
    if (index % 2) hit("bass", 3, 0.14, next - 1);
    hit("brush", 0, 0.12);
    hit("brush", 2, 0.1);
    for (const t of [1, 1 + swing, 3, 3 + swing])
      hit("hat", t, t % 1 ? 0.032 : 0.07);
  } else if (lofi) {
    for (const t of index % 2 ? [0, 1 + swing, 2 + swing] : [0, 2 + swing])
      hit("kick", t, 0.21);
    for (const t of [1.035, 3.035]) hit("snare", t, 0.13);
    for (let i = 0; i < 4; i++) {
      hit("hat", i, 0.046);
      hit("hat", i + swing, 0.026);
    }
    hit("bass", 2 + swing, 0.13, root + 7);
  }
  if (jazz || lofi) {
    const comp = (t, level) =>
      chord.forEach((note, i) => hit(piano, t + i * 0.012, level, note));
    comp(jazz && index % 2 ? swing : 0.025, 0.105);
    if (index % 2 === 0 || phrase === 2) comp(2 + swing, 0.068);
  } else {
    // Let each soft hammer stroke ring into the next.
    const order = phrase < 2 ? [0, 1, 3, 2, 1] : [0, 2, 1, 3, 2];
    order.forEach((key, i) =>
      hit(piano, [0, 0.5, 1, 2, 2.5][i], i === 0 ? 0.15 : 0.12, chord[key]),
    );
  }
  const times = jazz
    ? [swing, 1 + swing, 3]
    : lofi
      ? [swing, 1 + swing, 3.03]
      : [0.04, 1.5, 3];
  const melody = phrase % 2 ? answer : theme;
  melody.forEach((pitch, i) => {
    if (!pitch || (phrase === 2 && index % 2 && i !== 1)) return;
    hit(piano, times[i], [0.2, 0.16, 0.13][i], pitch);
  });
  return { duration: 4 * beat, notes };
}
