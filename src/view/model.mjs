import { furnishSite } from "./site-model.mjs";
import { hrAppearance, meetingFurniture, loungeFurniture } from "./site.mjs";
import { createPerson } from "./people.mjs";
import { furnish } from "./project-model.mjs";
import { Group } from "../../node_modules/three/build/three.module.js";
import { group, ball, box, cylinder, hoop, shadow, mug } from "./shapes.mjs";
import { design, layout } from "./layout.mjs";
import { rise, stairX, liftX } from "./visit.mjs";
import { counterInset, dispenserX, handoffs, sample, staff } from "./day.mjs";

const wood = 0xb36a40,
  oak = 0xe6a967,
  dark = 0x79402c,
  bark = 0x542e2b,
  ivory = 0xffefcf,
  iron = 0x373341;
const linen = 0xe7d9bd;
const cream = 0xffdda1,
  blue = 0x6097ab,
  orange = 0xd76743,
  gold = 0xf9af42;
const pi = Math.PI;
const books = [
  0xad5344, 0xe9a544, 0xf6da95, 0x538583, 0x506178, 0x9eab80, 0xe78962,
];
const leaves = [0x347459, 0x81a440, 0x579149, 0x96b744, 0x448453];
const sides = [-1, 1];
function plant(parent, x, y, z, size = 1, color = ivory) {
  const g = group(parent, x, y, z, x * 2, "plant");
  g.scale.setScalar(size);
  shadow(g, 0, 0, 1.3, 1.3, 0.011);
  cylinder(g, color, 0, 0.235, 0, 0.555, 0.47, 0.555, true);
  cylinder(g, color, 0, 0.447, 0, 0.592, 0.092);
  cylinder(g, dark, 0, 0.495, 0, 0.492, 0.02);
  for (let i = 0; i < 11; i++) {
    const sprig = group(g, 0, 0.46, 0, i * 2.39);
    const height = i < 5 ? 0.442 : i < 9 ? 0.741 : 0.953;
    const r = i < 5 ? 0.346 : i < 9 ? 0.26 : 0.117;
    cylinder(
      sprig,
      leaves[0],
      r * 0.49,
      height * 0.45,
      0,
      0.025,
      height + 0.052,
    ).rotation.z = -Math.atan2(r, height);
    const leaf = ball(sprig, leaves[i % 5], r, height, 0, 0.275, 0.66, 0.189);
    leaf.rotation.z = -(i < 5 ? 1.1 : i < 9 ? 0.72 : 0.29);
  }
  return g;
}

function cabinet(parent, x, z, width, angle = 0) {
  const g = group(parent, x, 0, z, angle, "cabinet");
  shadow(g, 0, 0, width * 1.7, 1.7);
  box(g, wood, 0, 0.49, 0, width, 0.9, 0.7, 1);
  box(g, oak, 0, 0.977, 0, width + 0.087, 0.105, 0.795, 1);
  const n = Math.ceil(width / 1.14);
  for (let i = 0; i < n; i++) {
    const dx = ((i + 0.5) * width) / n - width / 2;
    for (const dy of [0.286, 0.699]) {
      box(g, cream, dx, dy, 0.36, width / n - 0.05, 0.379, 0.065, 1);
      box(g, dark, dx, dy + 0.079, 0.412, 0.197, 0.046, 0.057, 1);
    }
  }
  return g;
}

function shelf(parent, x, z, w, angle = 0) {
  const g = group(parent, x, 0, z, angle, "bookshelf");
  shadow(g, 0, 0, w * 1.7, 1.55);
  box(g, dark, 0, 1.245, -0.263, w, 2.414, 0.102);
  for (const s of sides)
    box(g, wood, s * (w / 2 - 0.053), 1.25, 0, 0.116, 2.5, 0.57);
  for (let i = 0; i <= 4; i++) {
    const y = 0.126 + i * 0.583;
    box(g, oak, 0, y, 0, w, 0.091, 0.613, 1);
    if (i === 4) break;
    const count = Math.floor((w - 0.22) / 0.154);
    for (let b = 0; b < count; b++) {
      const left = -w / 2 + 0.198 + b * 0.154;
      if (i === 0 || (i === 2 && b < 4)) {
        if (b % 4 === 0) {
          box(
            g,
            i === 0 ? 0xc89160 : ivory,
            left + 0.23,
            y + 0.255,
            0,
            0.57,
            0.41,
            0.511,
            1,
          );
          box(g, dark, left + 0.23, y + 0.291, 0.263, 0.173, 0.07, 0.012);
        }
        continue;
      }
      const h = 0.31 + Math.sin((b + 1) * (i + 1) * 3.31) * 0.091 + 0.066;
      box(
        g,
        books[(i * 4 + b * 3) % 7],
        left,
        y + 0.046 + h / 2,
        0.063,
        0.133,
        h,
        0.36,
      );
      box(g, cream, left, y + 0.097, 0.247, 0.097, 0.027, 0.014);
    }
  }
  plant(g, -w * 0.22, 2.508, 0, 0.448, orange);
  for (let i = 0; i < 3; i++)
    box(
      g,
      books[i + 2],
      w * 0.22,
      2.55 + i * 0.082,
      0,
      0.48,
      0.074,
      0.346,
    ).rotation.y = 0.15 * i;
}

function lamp(parent, x, y, z, size = 1) {
  const g = group(parent, x, y, z);
  g.name = "lamp";
  g.scale.setScalar(size);
  shadow(g, 0, 0, 1, 1);
  cylinder(g, dark, 0, 0.062, 0, 0.433, 0.11);
  cylinder(g, wood, 0, 0.841, 0, 0.052, 1.594);
  ball(g, 0xffd457, 0, 1.532, 0, 0.361);
  cylinder(g, 0xffcd6c, 0, 1.77, 0, 0.871, 0.529, 0.871, true).rotation.x = pi;
  cylinder(g, ivory, 0, 1.523, 0, 0.88, 0.06);
  ball(g, dark, 0, 2.047, 0, 0.101);
}

function rug(parent, x, z, w, d, color, border) {
  const g = group(parent, x, 0, z);
  g.name = "rug";
  box(g, border, 0, 0.024, 0, w, 0.035, d, 1);
  box(g, color, 0, 0.044, 0, w - 0.166, 0.015, d - 0.166, 1);
  for (const s of sides) {
    box(g, border, 0, 0.054, s * (d / 2 - 0.206), w - 0.47, 0.009, 0.038);
    for (let i = 0; i < 18; i++)
      box(
        g,
        ivory,
        s * (w / 2 + 0.038),
        0.019,
        (d * (i - 8.5)) / 20,
        0.119,
        0.021,
        0.054,
      );
    for (let k = -3; k <= 3; k++)
      box(
        g,
        border,
        k * w * 0.119,
        0.054,
        s * (d / 2 - 0.35),
        0.098,
        0.009,
        0.098,
      ).rotation.y = pi / 4;
  }
}

function windowBay(parent, x, z, width, angle = 0) {
  const g = group(parent, x, 0, z, angle, "window");
  box(g, 0xabe0e4, 0, 1.99, 0.047, width, 2.389, 0.075);
  ball(g, 0xfff0a3, -width * 0.241, 2.494, 0.09, 0.665, 0.665, 0.041);
  for (let i = 0; i < 3; i++)
    ball(
      g,
      0xfff8de,
      width * 0.18 + i * 0.289,
      2.554 + (i % 2) * 0.116,
      0.097,
      0.641,
      0.227,
      0.04,
    );
  for (let i = 0; i < 7; i++) {
    const px = (width * (i - 3)) / 7.88;
    ball(
      g,
      i % 2 ? 0x88bf9b : 0x6ba486,
      px,
      1.251,
      0.112 + i * 0.006,
      width * 0.229,
      1.11 + 0.47 * Math.cos(i * 3),
      0.076,
    );
    for (let j = 0; j < 2; j++)
      ball(
        g,
        j === 0 ? 0x548567 : 0x679456,
        px + j * 0.276 - 0.117,
        1.038,
        0.174 + j * 0.03,
        0.5,
        0.716 + 0.388 * Math.cos(i * 4 + j),
        0.067,
      );
  }
  for (const s of sides) {
    box(g, wood, (s * width) / 2, 1.93, 0.16, 0.135, 2.585, 0.278);
    box(g, ivory, s * (width / 2 - 0.098), 1.99, 0.221, 0.067, 2.424, 0.134);
    box(g, ivory, (s * width) / 6, 1.99, 0.247, 0.076, 2.424, 0.127);
  }
  box(g, ivory, 0, 2.387, 0.243, width, 0.077, 0.139);
  box(g, wood, 0, 3.215, 0.13, width + 0.16, 0.135, 0.26, 1);
  box(g, oak, 0, 0.799, 0.224, width + 0.357, 0.152, 0.513, 1);
  for (let i = 0; i < 3; i++)
    box(
      g,
      0xe9b572,
      0,
      3.091 - i * 0.083,
      0.331,
      width,
      0.048,
      0.155,
    ).rotation.x = 0.31;
  plant(g, width * 0.346, 0.896, 0.334, 0.403);
}

function artwork(parent, x, y, z, w, angle = 0) {
  const g = group(parent, x, y, z, angle);
  g.name = "art";
  g.scale.setScalar(w / 2);
  box(g, dark, 0, 0, 0, 2, 1.395, 0.102, 1);
  box(g, ivory, 0, 0, 0.061, 1.877, 1.274, 0.025);
  box(g, 0xffca88, 0, 0, 0.081, 1.669, 1.08, 0.023);
  ball(g, 0xf37444, 0.314, 0.215, 0.101, 0.455, 0.455, 0.02);
  for (let i = 0; i < 3; i++) {
    ball(
      g,
      [0xaf634a, 0x558575, 0x355d59][i],
      (i - 1) * 0.443,
      -0.224 - i * 0.068,
      0.119 + i * 0.026,
      0.75,
      0.622 - i * 0.147,
      0.021,
    );
  }
  box(g, 0x355d59, 0, -0.483, 0.189, 1.672, 0.113, 0.013);
}

function board(parent, x, z, hue) {
  const g = group(parent, x, 2.074, z);
  box(g, wood, 0, 0, 0, 2.644, 1.559, 0.132, 1);
  box(g, ivory, 0, 0, 0.079, 2.517, 1.417, 0.056, 1);
  box(g, hue, -0.441, 0.462, 0.119, 1.171, 0.087, 0.018);
  for (let i = 0; i < 3; i++) {
    box(
      g,
      books[i + 1],
      -0.852 + i * 0.478,
      0.095,
      0.123,
      0.36,
      0.298,
      0.035,
    ).rotation.z = 0.082 * (i - 1);
    for (let j = 0; j < 2; j++)
      box(
        g,
        bark,
        -0.852 + i * 0.478,
        -0.211 - j * 0.143,
        0.12,
        0.303,
        0.028,
        0.018,
      );
    box(
      g,
      hue,
      0.483 + i * 0.2,
      -0.345 + i * 0.121,
      0.123,
      0.138,
      0.31 + i * 0.241,
      0.038,
    );
  }
  box(g, oak, 0, -0.758, 0.126, 2.65, 0.08, 0.189);
  return g;
}

function emblem(parent, index, x) {
  const g = group(parent, x, 0.511, -1.384);
  const color = [0x953e2b, 0x276653, 0x364871, 0x674983][index];
  box(g, color, 0, 0, 0, 1.139, 0.736, 0.141, 2);
  if (index === 0) {
    for (let i = -1; i <= 1; i++) {
      const px = i * 0.213;
      box(g, gold, px, -0.014, 0.092, 0.183, 0.246, 0.044, 1).rotation.z =
        -i * 0.341;
      ball(g, cream, px * 1.25, 0.148, 0.094, 0.084);
    }
    box(g, cream, 0, -0.153, 0.111, 0.544, 0.066, 0.054);
  } else if (index === 1) {
    ball(g, gold, 0, 0, 0.099, 0.302, 0.302, 0.069);
    for (let i = 0; i < 8; i++) {
      const a = (i * pi) / 4;
      box(
        g,
        cream,
        Math.sin(a) * 0.231,
        Math.cos(a) * 0.231,
        0.112,
        0.046,
        0.091,
        0.037,
      ).rotation.z = -a;
    }
  } else if (index === 3) {
    g.name = "hr-sign";
    for (const s of sides) {
      const tint = s < 0 ? ivory : gold;
      ball(g, tint, s * 0.194, 0.12, 0.102, 0.208, 0.208, 0.066);
      box(g, tint, s * 0.194, -0.116, 0.102, 0.32, 0.213, 0.063, 2);
    }
  } else {
    ball(g, ivory, -0.056, 0, 0.104, 0.482, 0.482, 0.067);
    ball(g, color, 0.013, 0.067, 0.143, 0.399, 0.399, 0.052);
    for (const s of sides)
      box(g, gold, 0.292, s * 0.126, 0.136, 0.096, 0.096, 0.04).rotation.z =
        0.785;
  }
}

function parquet(world, halfWidth, rows, pitch) {
  const timber = [0xefbc83, 0xedb77b, 0xe6ab70, 0xf1bc81, 0xf1c38f, 0xeab277];
  for (let row = 0; row < rows; row++) {
    const z = (row + 0.5 - rows / 2) * pitch;
    let left = -halfWidth;
    for (let j = 0; left < halfWidth - 0.013; j++) {
      const length = Math.min(
        halfWidth - left,
        j === 0 ? 0.85 + ((row * 1.61) % 3.27) : 3.88,
      );
      const x = left + length / 2;
      box(
        world,
        timber[(j * 7 + row * 5 + Math.floor(row / 4)) % 6],
        x,
        -0.029,
        z,
        length - 0.013,
        0.058,
        pitch - 0.014,
      );
      if (length > 2) {
        box(
          world,
          0xe3aa74,
          x + 0.414,
          0.001,
          z + 0.151,
          length * 0.562,
          0.002,
          0.013,
        );
        box(
          world,
          0xf5c794,
          x - 0.615,
          0.001,
          z - 0.128,
          length * 0.34,
          0.002,
          0.015,
        );
      }
      left += length;
    }
  }
}

function walls(world, style) {
  box(world, dark, 0, -0.424, 0, 23.18, 0.613, 13.33, 3);
  box(world, wood, 0, -0.247, 0, 23.34, 0.426, 13.47, 3);
  box(world, oak, 0, -0.083, 0, 23.42, 0.141, 13.524, 3);
  parquet(world, 11.49, 28, 0.466);
  for (const s of sides) {
    box(world, oak, 0, 0.055, s * 6.555, 23.1, 0.145, 0.131, 1);
    box(world, oak, s * 11.512, 0.055, 0, 0.141, 0.145, 13.1, 1);
  }
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 7.6;
    box(
      world,
      [0xe49d73, 0xffdfaa, style.wall][i],
      x,
      1.78,
      -6.43,
      7.605,
      3.56,
      0.212,
    );
    box(world, wood, x, 0.376, -6.268, 7.6, 0.752, 0.144);
    box(world, oak, x, 0.736, -6.181, 7.6, 0.11, 0.21);
    for (const s of sides) {
      const vx = x + s * 2.618;
      box(
        world,
        [0xebaf7b, 0xffdfa8, 0x9fcabd][i],
        vx,
        0.469,
        -1.6,
        2.359,
        0.938,
        0.168,
      );
      box(world, wood, vx, 0.969, -1.6, 2.41, 0.138, 0.244, 1);
      for (let j = 0; j < 11; j++)
        box(world, oak, vx + (j - 5) * 0.215, 0.438, -1.49, 0.082, 0.86, 0.06);
      box(world, wood, x + s * 1.455, 0.506, -1.6, 0.131, 1.067, 0.259, 1);
    }
  }
  for (let i = 0; i < 3; i++) emblem(world, i, (i - 1) * 7.6 + 2.617);
  box(world, wood, 0, 3.569, -6.43, 23.176, 0.175, 0.369, 1);
  box(world, oak, 0, 3.661, -6.43, 23.195, 0.046, 0.387, 1);
  for (const x of [-11.4, -3.8, 3.8, 11.4]) {
    const tall = x === -11.4;
    const end = tall ? 5.39 : -3.86;
    const d = end + 6.394;
    const wall = group(world, x, 0, -6.394);
    box(wall, 0xffe1b5, 0, 1.767, d / 2, 0.194, 3.536, d);
    box(wall, wood, 0, 3.572, d / 2, 0.299, 0.172, d, 1);
    box(wall, wood, 0, 0.149, d / 2, 0.264, 0.296, d);
    const height = tall ? 3.58 : 1.291;
    const length = tall ? 1.06 : 2.33;
    box(wall, 0xffd6a4, 0, height * 0.5, d + length / 2, 0.177, height, length);
    box(wall, wood, 0, height, d + length / 2, 0.26, 0.119, length);
    for (const dz of [0, d, d + length])
      box(
        wall,
        wood,
        0,
        (dz > d ? height : 3.59) / 2,
        dz,
        0.277,
        dz > d ? height + 0.15 : 3.59,
        0.257,
        1,
      );
  }
  windowBay(world, -11.29, -3.75, 3.921, pi / 2);
  windowBay(world, -11.29, 1.328, 4.7, pi / 2);
  artwork(world, -11.26, 2.038, 5.088, 1.95, pi / 2);
  for (const x of [0, 7.6]) windowBay(world, x - 1.446, -6.309, 3.964);
  windowBay(world, -7.6, -6.309, 3.61);
}

function chair(parent, x, z, angle, color, compact = false) {
  const g = group(parent, x, 0, z, angle, "chair");
  shadow(g, 0, 0, 1.66, 1.42, 0.067);
  cylinder(g, iron, 0, 0.252, 0, 0.124, 0.373);
  if (compact) cylinder(g, iron, 0, 0.108, 0, 0.69, 0.085);
  else
    for (let i = 0; i < 5; i++) {
      const leg = group(g, 0, 0.122, 0, i * pi * 0.4);
      box(leg, iron, 0, 0, 0.165, 0.062, 0.054, 0.36, 1);
      ball(leg, iron, 0, -0.045, 0.33, 0.111);
    }
  box(g, color, 0, 0.413, 0, 0.848, 0.163, 0.769, 2);
  box(g, color, 0, 0.765, -0.36, 0.851, 0.827, 0.19, 2).rotation.x = -0.102;
  for (const s of sides)
    box(g, color, s * 0.379, 0.583, 0.007, 0.114, 0.34, 0.613, 2);
}

function display(g, variant) {
  box(g, 0x54607b, -0.453, 0.649, 0.068, 0.168, 0.653, 0.012);
  for (let i = 0; i < 3; i++)
    ball(g, books[i], -0.522 + i * 0.062, 0.935, 0.084, 0.034);
  const palette = [0xffc265, 0x80e0dd, 0xf78580, 0xe9dcba];
  if (variant % 3 === 0) {
    for (let i = 0; i < 6; i++)
      box(
        g,
        palette[i % 4],
        -0.247 + i * 0.14,
        0.491 + 0.13 * Math.cos(i * 2),
        0.075,
        0.079,
        0.304 + 0.26 * Math.cos(i * 2),
        0.014,
      );
  } else if (variant % 3 === 1) {
    for (let i = 0; i < 7; i++) {
      const len = 0.21 + 0.326 * Math.abs(Math.cos(i * 11));
      box(
        g,
        palette[i % 4],
        -0.287 + len / 2 + 0.088 * (i % 3),
        0.883 - i * 0.079,
        0.082,
        len,
        0.037,
        0.014,
      );
    }
  } else {
    box(g, 0xffcf95, -0.041, 0.662, 0.085, 0.486, 0.487, 0.014);
    ball(g, orange, -0.02, 0.706, 0.109, 0.254, 0.254, 0.014);
    for (let i = 0; i < 3; i++)
      box(g, palette[i], 0.373, 0.838 - i * 0.17, 0.084, 0.205, 0.117, 0.014);
  }
}

function screen(parent, x, y, z, yaw, variant, compact = false) {
  const g = group(parent, x, y, z, yaw, "monitor");
  box(g, iron, 0, 0.033, 0, 0.54, 0.066, 0.329, 1);
  box(g, iron, 0, 0.241, 0, 0.114, 0.461, 0.089, 1);
  box(g, iron, 0, 0.631, 0, 1.247, 0.799, 0.101, 1);
  box(g, 0x263645, 0, 0.65, 0.056, 1.148, 0.658, 0.014);
  ball(g, ivory, 0, 0.62, -0.064, 0.125, 0.129, 0.035);
  if (variant === null) {
    // A sleeping display and an empty outline remain legible without colour.
    hoop(g, linen, 0, 0.65, 0.082, 0.32, 0.32, 0.12).name = "vacant";
  } else {
    display(g, variant);
    ball(g, 0x82e0aa, 0.538, 0.282, 0.063, 0.029);
  }
  const keyboard = group(g, 0, 0.024, 0.493, 0, "keyboard");
  box(keyboard, iron, 0, 0, 0, 0.766, 0.046, 0.304, 1);
  if (compact) {
    for (let i = -1; i <= 1; i++)
      box(keyboard, 0xd7e3de, 0, 0.033, 0.085 * i, 0.68, 0.034, 0.055);
  } else
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < 3; j++)
        box(
          keyboard,
          0xd7e3de,
          (i - 4) * 0.078,
          0.033,
          (j - 1) * 0.085,
          0.067,
          0.034,
          0.064,
          1,
        );
  ball(g, ivory, 0.559, 0.034, 0.463, 0.137, 0.084, 0.224);
}
function notes(g, x, y, z, color) {
  const pad = group(g, x, y, z, 0.265);
  box(pad, color, 0, 0.039, 0, 0.399, 0.078, 0.515, 1);
  box(pad, ivory, 0, 0.052, 0, 0.382, 0.054, 0.488);
  box(pad, color, 0, 0.086, 0, 0.4, 0.022, 0.517);
  box(pad, ivory, 0, 0.099, -0.121, 0.262, 0.011, 0.078);
}

function bouquet(g, x, z) {
  const vase = group(g, x, 0.913, z, 0, "bouquet");
  cylinder(vase, blue, 0, 0.14, 0, 0.26, 0.29, 0.26, true);
  for (let i = 0; i < 5; i++) {
    const stem = group(vase, 0, 0.17, 0, i * 1.257);
    cylinder(stem, 0x467543, 0.075, 0.22, 0, 0.024, 0.48).rotation.z = -0.31;
    ball(stem, i % 2 ? gold : 0xec7259, 0.15, 0.46, 0, 0.166);
  }
}

function stations(world, style) {
  const { tables, seats } = layout(style);
  for (const { x, z, w, d, team, shape, leader } of tables) {
    const g = group(world, x, 0, z, 0, team);
    const top = shape === "circle" ? cylinder : box;
    shadow(g, 0, 0, w + 1.6, d + 1.4);
    top(g, wood, 0, 0.733, 0, w - 0.1, 0.09, d - 0.1);
    top(g, style.wood, 0, 0.83, 0, w, 0.144, d).name = team + "-top";
    for (const a of sides)
      for (const b of sides) {
        const inset = shape === "circle" ? 0.28 : 0.39;
        box(g, dark, w * a * inset, 0.37, d * b * inset, 0.14, 0.74, 0.14, 1);
      }
    for (const id of [leader, leader + 1, leader + 2]) {
      const [sx, sz, angle] = seats.get(id);
      const seat = group(world, sx, 0, sz, angle + pi);
      chair(world, sx, sz, angle, style[team + "Chair"]);
      box(
        seat,
        [0x548776, 0x628499, 0xc96a4a][id % 3],
        0,
        0.913,
        -0.946,
        1.42,
        0.02,
        0.854,
        1,
      );
      screen(seat, 0, 0.93, -1.17, 0, id);
      mug(seat, -0.83, 0.907, -0.87, books[id % 7]);
    }
    plant(g, -0.293, 0.905, 0.57, 0.53, ivory);
    notes(g, 0.32, 0.903, 0.875, blue);
    lamp(g, 0.11, 0.903, 0.295, 0.52);
    if (style.bouquet) bouquet(g, -0.25, 1.05);
  }
  plant(world, -10.751, 0, 5.864, 1.157, orange);
  cabinet(world, -10.73, 3.643, 1.159, pi / 2);
  plant(world, -10.719, 1.031, 3.596, 0.586);
  cabinet(world, 3.697, 4.582, 3.273, pi / 2);
  plant(world, 3.689, 1.047, 5.698, 0.714, orange);
  plant(world, 3.667, 1.047, 3.428, 0.643);
  for (let i = 0; i < 5; i++)
    box(world, books[i], 3.7, 1.343, 4.17 + i * 0.166, 0.454, 0.62, 0.158, 1);
  plant(world, -10.342, 0, -0.677, 1.05);
}

function director(world, occupied = true) {
  const x = -7.6;
  shelf(world, -10.166, -5.991, 1.54);
  shelf(world, -4.99, -5.991, 1.548);
  rug(world, x, -3.77, 5.95, 4.23, 0xb85a43, 0xf2bc73);
  chair(world, x, -4.95, 0, occupied ? 0x803e32 : linen);
  for (const s of sides)
    chair(world, x + s * 1.25, -2.62, pi + s * 0.42, 0x427467);
  const desk = group(world, x, 0, -3.914);
  shadow(desk, 0, 0, 5.39, 2.91, 0.068);
  box(desk, dark, 0, 0.438, 0, 3.466, 0.829, 0.859, 1);
  box(desk, wood, 0, 0.876, 0, 3.836, 0.145, 1.178, 1);
  for (let i = -9; i <= 9; i++)
    box(desk, wood, i * 0.176, 0.435, 0.444, 0.087, 0.695, 0.037);
  box(desk, 0x487169, 0, 0.958, -0.084, 1.83, 0.031, 0.804, 1);
  screen(desk, -0.817, 0.981, 0.066, pi - 0.641, occupied ? 2 : null);
  notes(desk, 0.556, 0.986, 0.063, orange);
  lamp(desk, -1.6, 0.952, 0.082, 0.571);
  mug(desk, 1.227, 0.961, -0.211);
  plant(desk, 1.529, 0.96, 0.216, 0.411);
  plant(world, -10.626, 0, -2.39, 1.052);
  lamp(world, -4.53, 0, -3.46, 1.115);
}

function hrOffice(room, { w, aisle }, attending) {
  const edge = w / 2 - 0.84;
  const plum = 0x77568e;
  rug(room, 0, -3.84, Math.min(w - 1.6, 7.4), 4.12, 0xa48ab2, 0xf5c990);
  chair(room, 0, -4.95, 0, plum);
  for (const s of sides) chair(room, s * 1.14, -2.61, pi + s * 0.35, 0x457775);
  const table = group(room, 0, 0, -3.91, 0, "hr-desk");
  shadow(table, 0, 0, 4.87, 2.13, 0.08);
  for (const s of sides) {
    box(table, wood, s * 1.41, 0.44, 0, 0.65, 0.82, 0.98, 1);
    for (let i = 0; i < 3; i++) {
      box(table, oak, s * 1.41, 0.2 + i * 0.25, 0.49, 0.58, 0.22, 0.062, 1);
      box(table, dark, s * 1.41, 0.2 + i * 0.25, 0.54, 0.2, 0.052, 0.054, 1);
    }
  }
  box(table, oak, 0, 0.88, 0, 3.98, 0.16, 1.26, 2);
  box(table, plum, 0, 0.974, 0, 2.42, 0.026, 0.88, 1);
  // Portátil con indicador de actividad y carpeta de candidaturas.
  box(table, iron, -0.24, 1, 0, 0.99, 0.038, 0.61, 1);
  const laptop = group(table, -0.24, 1, 0.29);
  laptop.rotation.x = 0.16;
  box(laptop, 0x3c4656, 0, 0.303, 0, 0.99, 0.602, 0.065, 1);
  ball(laptop, attending ? 0x80e4ad : ivory, 0, 0.3, 0.046, 0.122, 0.122, 0.03);
  notes(table, 0.73, 0.995, 0.095, attending ? orange : 0x528d84);
  mug(table, 1.28, 0.963, -0.14);
  plant(table, 1.64, 0.964, 0.23, 0.39, ivory);
  lamp(table, -1.56, 0.96, 0, 0.6);
  if (aisle === 0) shelf(room, -edge + 0.38, -5.95, 1.46);
  else {
    cabinet(room, -edge, -4.93, 2.05, pi / 2);
    notes(room, -edge, 1.04, -4.43, plum);
    plant(room, -edge, 1.04, -5.19, 0.58);
  }
  cabinet(room, edge - 0.42, -5.78, 2.13);
  plant(room, edge, 1.04, -5.73, 0.69, ivory);
  for (let i = 0; i < 5; i++)
    box(
      room,
      books[i],
      edge - 1.11 + i * 0.145,
      1.32,
      -5.73,
      0.135,
      0.6,
      0.48,
      1,
    );
  plant(room, -edge, 0, -2.5, 1.24, orange);
  lamp(room, edge, 0, -3.22, 1.04);
  if (w > 10.9) {
    cabinet(room, edge - 1.91, -3.91, 2.1, -pi / 2);
    plant(room, edge - 1.91, 1.04, -4.53, 0.6);
    notes(room, edge - 1.91, 1.04, -3.52, blue);
    plant(room, -edge + 1.79, 0, -4.76, 1.31, ivory);
  }
}

function conferenceTable(g, length, moon, chairs) {
  const top = moon ? 0xffdda3 : 0xf4bf7f;
  const color = moon ? 0x537899 : 0x548677;
  for (const { x, z, angle } of chairs) chair(g, x, z - 4, angle, color, true);
  const table = group(g, 0, 0, -3.85);
  shadow(table, 0, 0, length + 1.15, 2.88, 0.07);
  for (const s of sides) {
    const x = s * (length / 2 - 0.8);
    box(table, dark, x, 0.42, 0, 0.27, 0.76, 1.14, 1);
    box(table, wood, x, 0.09, 0, 0.48, 0.15, 1.47, 1);
  }
  box(table, wood, 0, 0.783, 0, length - 0.1, 0.133, 1.63, 1).name =
    "meeting-table";
  box(table, top, 0, 0.855, 0, length, 0.108, 1.72, 1);
  box(table, 0xad6f43, 0, 0.912, 0, length - 1.42, 0.012, 0.106, 1);
  for (const s of sides) {
    const x = s * (length / 2 - 0.87);
    notes(table, x, 0.92, 0.35, s > 0 ? orange : blue);
    mug(table, x - s * 0.62, 0.92, -0.41);
    if (length > 6.5) notes(table, x * 0.63, 0.92, -0.34, 0x53817f);
    if (length > 8) plant(table, x * 0.47, 0.92, 0.08, 0.44, ivory);
  }
  if (length <= 8) plant(table, -0.69, 0.92, 0.08, 0.42, orange);
}

function meeting(world, center, moon, room) {
  const g = group(world, center, 0, 0);
  const color = moon ? 0x537899 : 0x548677;
  const { length, chairs } = meetingFurniture(room ?? { w: 7.6 });
  const wide = chairs.length > 3;
  rug(
    g,
    0,
    -3.89,
    room ? room.w - 1.6 : 5.71,
    4.018,
    moon ? 0x80aaa9 : 0xe19a50,
    moon ? 0xcbd6b8 : 0xffdd94,
  );
  if (wide) conferenceTable(g, length, moon, chairs);
  else {
    for (const seat of chairs) chair(g, seat.x, seat.z - 4, seat.angle, color);
    shadow(g, 0, -3.86, 5.025, 3.125, 0.069);
    for (const s of sides) {
      cylinder(g, dark, s * 0.844, 0.422, -3.855, 0.277, 0.774);
      cylinder(g, wood, s * 0.844, 0.109, -3.855, 0.692, 0.108);
    }
    cylinder(g, wood, 0, 0.783, -3.85, 3.316, 0.133, 1.802).name =
      "meeting-table";
    cylinder(
      g,
      moon ? 0xffdda3 : 0xf4bf7f,
      0,
      0.855,
      -3.85,
      3.414,
      0.108,
      1.877,
    );
    for (const s of sides) {
      notes(g, s * 1.058, 0.917, -3.788, s > 0 ? orange : blue);
      mug(g, s * 0.924, 0.918, -4.329);
    }
    plant(g, 0, 0.927, -3.58, 0.396, orange);
  }
  box(g, iron, 0, 0.953, -4.344, 0.81, 0.048, 0.484, 1);
  box(g, 0x5c6472, 0, 1.222, -4.084, 0.829, 0.545, 0.052, 1).rotation.x = 0.17;
  ball(g, ivory, 0, 1.207, -4.034, 0.095, 0.095, 0.029);
  const internal = room?.aisle > 0;
  if (moon) {
    const chart = group(g, 2.067, internal ? 1.45 : 2.05, -6.198);
    if (internal) chart.scale.setScalar(0.49);
    box(chart, dark, 0, 0, 0, 2.557, 1.624, 0.169, 1);
    box(chart, 0x344962, 0, 0, 0.097, 2.396, 1.465, 0.092, 1);
    for (let i = 0; i < 6; i++)
      box(
        chart,
        i === 5 ? gold : 0x9bbdb4,
        (i - 2.5) * 0.331,
        -0.378 + 0.069 * i,
        0.16,
        0.205,
        0.384 + i * 0.151,
        0.034,
      );
    for (let i = 0; i < 3; i++)
      box(
        chart,
        ivory,
        -0.726,
        0.463 - i * 0.127,
        0.163,
        0.542 - i * 0.112,
        0.047,
        0.03,
      );
  } else {
    const panel = board(g, 2.105, -6.192, color);
    if (internal) {
      panel.scale.setScalar(0.49);
      panel.position.y = 1.45;
    }
  }
  if (wide) {
    const side = room.w / 2 - 0.65;
    cabinet(g, side, -4.78, 2.1, -pi / 2);
    plant(g, side, 1.031, -5.27, 0.56);
    notes(g, side, 1.031, -4.43, blue);
    plant(g, side, 0, -2.61, 1.1, moon ? orange : ivory);
    lamp(g, -side, 0, -4.36, 1.04);
    plant(g, -side, 0, -2.58, 1.14, ivory);
    if (!internal) shelf(g, -side, -5.65, 1.12, pi / 2);
  } else {
    cabinet(g, 2.265, -5.784, 2.246);
    plant(g, 3.007, 1.031, -5.779, 0.553);
    plant(g, 3.083, 0, -2.593, 1.069, moon ? orange : ivory);
    lamp(g, -3.19, 0, -5.84, 0.76);
  }
  plant(
    g,
    -2.74,
    0.994,
    room ? room.door - room.aisle - 0.09 : -1.604,
    0.541,
    orange,
  );
}

function readingCorners(world, style, room) {
  const { extra } = loungeFurniture(room);
  for (const { x, z, angle } of extra) {
    const seat = group(world, 7.6 + x, 0, 3.65 + z, angle, "lounge-seat");
    const accent = x < 0 ? style.sofa : 0x478478;
    shadow(seat, 0, 0, 2.01, 1.96, 0.061);
    cylinder(seat, dark, 0, 0.18, 0, 0.95, 0.28);
    box(seat, accent, 0, 0.415, 0, 1.24, 0.48, 1.1, 2);
    box(seat, accent, 0, 0.89, -0.43, 1.26, 0.83, 0.28, 2).rotation.x = -0.16;
    box(
      seat,
      x < 0 ? 0xffbe53 : 0xadd7b6,
      0,
      0.83,
      -0.22,
      0.62,
      0.46,
      0.21,
      2,
    ).rotation.x = -0.18;
    for (const s of sides)
      box(seat, accent, 0.55 * s, 0.68, 0, 0.24, 0.41, 1.15, 2);
  }
  if (extra.length === 4)
    for (const s of sides) {
      const x = 7.6 + s * (room.w / 2 - 1.48);
      rug(world, x, 3.65, 2.52, 4.52, 0x699588, 0xc0e1c0);
      cylinder(world, wood, x, 0.32, 3.65, 0.48, 0.64);
      cylinder(world, oak, x, 0.65, 3.65, 1.15, 0.13);
      mug(world, x - 0.15, 0.72, 3.79);
      plant(world, x + 0.18, 0.72, 3.45, 0.4, ivory);
    }
}

function cafe(world, style, inset = 0, room) {
  if (room) readingCorners(world, style, room);
  rug(world, 7.854, 4.106, 6.195, 4.413, 0xe69768, 0xffd697);
  const couch = group(world, 6.074, 0, 2.25, 0, "sofa");
  shadow(couch, 0, 0, 4.301, 2.381, 0.067);
  box(couch, 0xa44b34, 0, 0.29, 0, 3.141, 0.387, 1.294, 2);
  box(couch, style.sofa, 0, 0.79, -0.528, 3.267, 1.142, 0.399, 2);
  for (let i = -1; i <= 1; i++) {
    box(couch, style.sofa, i * 0.913, 0.488, 0.118, 0.913, 0.234, 0.964, 2);
    box(
      couch,
      style.sofa,
      i * 0.925,
      0.956,
      -0.324,
      0.92,
      0.748,
      0.267,
      2,
    ).rotation.x = -0.142;
  }
  for (const s of sides) {
    box(couch, style.sofa, s * 1.495, 0.63, 0.043, 0.346, 0.701, 1.286, 2);
    const pillow = box(
      couch,
      s > 0 ? gold : ivory,
      1.018 * s,
      0.87,
      -0.015,
      0.681,
      0.613,
      0.259,
      2,
    );
    pillow.rotation.set(-0.313, s * -0.315, 0.188 * s);
  }
  const chair = group(world, 10.184, 0, 4.556, -1.924);
  shadow(chair, 0, 0, 2.812, 2.353, 0.066);
  box(chair, 0xc77a2e, 0, 0.344, 0, 1.5, 0.51, 1.301, 2);
  box(chair, 0xffbe53, 0, 0.577, 0.086, 1.351, 0.296, 1.126, 2);
  box(chair, gold, 0, 0.943, -0.558, 1.513, 1.091, 0.411, 2);
  for (const s of sides)
    box(chair, gold, 0.749 * s, 0.671, 0.023, 0.257, 0.591, 1.373, 2);
  box(chair, ivory, 0, 0.969, -0.24, 0.767, 0.555, 0.244, 2).rotation.x = -0.4;
  shadow(world, 8.1, 5.48, 2, 2, 0.073);
  cylinder(world, 0x4c8276, 8.1, 0.29, 5.48, 1.123, 0.463);
  cylinder(world, 0x7ab3a0, 8.1, 0.549, 5.48, 1.146, 0.149);
  shadow(world, 6.25, 4.472, 3.284, 2.846, 0.071);
  cylinder(world, wood, 6.25, 0.331, 4.472, 0.505, 0.492);
  cylinder(world, oak, 6.25, 0.624, 4.472, 1.998, 0.149, 1.488);
  plant(world, 6.074, 0.704, 4.288, 0.467);
  notes(world, 6.719, 0.704, 4.498, blue);
  mug(world, 5.793, 0.713, 4.743, orange);
  lamp(world, 4.379, 0, 1.788, 1.156);
  plant(world, 10.751, 0, 5.995, 1.043);
  plant(world, 5.014, 0, 5.947, 0.816, orange);
  const counter = cabinet(world, 9.743, 0.821 + inset, 3.035);
  const coffee = group(counter, dispenserX - 9.743, 1.038, 0, 0, "coffee");
  box(coffee, iron, 0, 0.423, 0, 0.984, 0.83, 0.654, 1);
  box(coffee, 0xbc4f34, 0, 0.749, 0.145, 1.044, 0.474, 0.707, 1);
  box(coffee, ivory, 0, 0.753, 0.505, 0.849, 0.245, 0.052, 1);
  for (const s of sides) ball(coffee, iron, s * 0.302, 0.757, 0.548, 0.125);
  box(coffee, 0x5b9c84, 0, 0.754, 0.537, 0.218, 0.14, 0.026);
  cylinder(coffee, iron, 0, 0.491, 0.425, 0.145, 0.078);
  box(coffee, iron, 0, 0.066, 0.345, 0.998, 0.138, 0.427, 1);

  for (let i = 0; i < 3; i++)
    mug(counter, 0.65 + i * 0.237, 1.046, 0, books[i + 2]);
  plant(counter, -1.012, 1.049, 0, 0.597);
}

// An illustrated job slip passes across the table during a briefing.
function assignment(parent, { from, to, at }) {
  const start = sample(staff[from - 1], at);
  const end = to === 9 ? start : sample(staff[to - 1], at);
  const card = group(parent, 0, 0, 0, 0, "task-" + to);
  box(card, staff[from - 1].color, 0, 0, 0, 0.512, 0.614, 0.069, 1);
  box(card, ivory, 0, -0.013, 0.044, 0.427, 0.515, 0.021);
  box(card, gold, 0, 0.237, 0.073, 0.237, 0.116, 0.048, 1);
  for (let i = 0; i < 3; i++) {
    box(card, wood, 0.052, 0.082 - i * 0.11, 0.068, 0.207, 0.037, 0.018);
    box(card, 0x458363, -0.111, 0.082 - i * 0.11, 0.068, 0.066, 0.059, 0.018);
  }
  return (time, cards, poses) => {
    const active = cards?.find((c) => c.to === to);
    const sender =
        active?.sender ?? (poses ? poses.get(active?.from ?? from) : start),
      recipient = active?.recipient ?? (poses ? poses.get(to) : end);
    if (!sender || !recipient) {
      card.scale.setScalar(0.001);
      return;
    }
    const progress = cards
      ? (active?.progress ?? 0)
      : Math.min(1, Math.max(0, (time - at) / 1.4));
    const arc = Math.sin(progress * pi);
    const k = 0.168 + 0.664 * progress;
    card.position.set(
      sender.x + (recipient.x - sender.x) * k,
      1.128 + (from === 1 ? 1.31 : 0.72) * arc,
      sender.z + (recipient.z - sender.z) * k,
    );
    card.rotation.set(-0.37, 0.32, k - 0.5);
    card.scale.setScalar(Math.min(1.15, 0.001 + arc * 2.15));
  };
}

function connection(world, motion, mode, upper) {
  const right = mode === "both" ? 17.43 : 15.05;
  const width = right - 11.5;
  const center = 11.5 + width / 2;
  box(world, wood, center, -0.36, -0.23, width, 0.63, 2.1, 3);
  box(world, oak, center, -0.057, -0.23, width, 0.104, 2.1);
  if (mode !== "lift") {
    const stairs = group(world, stairX, upper ? -rise : 0, 0, 0, "stairs");
    const steps = 14;
    for (let i = 1; i <= steps; i++) {
      const y = (i * rise) / steps;
      const z = -0.42 - ((i - 0.5) * 3.68) / steps;
      box(stairs, wood, 0, y - 0.139, z, 1.71, 0.23, 0.27);
      box(stairs, oak, 0, y - 0.038, z, 1.82, 0.076, 0.29, 1);
      if (i % 2 === 0)
        for (const side of sides)
          cylinder(stairs, dark, side * 0.857, y + 0.374, z, 0.066, 0.855);
    }
    for (const side of sides) {
      box(
        stairs,
        dark,
        side * 0.857,
        rise / 2 + 0.92,
        -2.26,
        0.11,
        0.12,
        4.6,
        1,
      ).rotation.x = Math.atan(rise / 3.68);
      box(
        stairs,
        dark,
        side * 0.75,
        rise / 2 - 0.23,
        -2.26,
        0.137,
        0.2,
        4.72,
        1,
      ).rotation.x = Math.atan(rise / 3.68);
    }
    box(stairs, wood, -0.6, rise - 0.11, -4.76, 3.2, 0.22, 1.33);
    box(stairs, dark, -0.6, rise + 0.41, -5.37, 3.21, 0.83, 0.116);
    if (upper) {
      box(world, oak, 12.12, -0.1, -2.7, 1.32, 0.2, 3.06);
      box(world, dark, 11.56, 0.36, -3.18, 0.084, 0.72, 4.26);
    } else
      for (const side of sides)
        box(
          stairs,
          wood,
          side * 0.73,
          rise / 2 - 0.11,
          -4.81,
          0.16,
          rise,
          0.16,
        );
  }
  if (mode === "stairs") return () => {};
  const x = liftX(mode);
  const lift = group(world, x, 0, -1.46, 0, "lift");
  box(lift, wood, 0, -0.3, -1.29, 2.79, 0.61, 2.77);
  box(lift, iron, 0, 1.558, -2.22, 2.79, 3.16, 0.22);
  box(lift, 0x4c8276, 0, 1.6, -2.08, 2.48, 2.88, 0.18);
  box(lift, wood, 0, 3.17, -1, 2.88, 0.2, 2.62, 1);
  box(lift, ivory, 0, 2.9, 0, 2.79, 0.48, 0.32, 1);
  box(lift, iron, 0, 2.91, 0.191, 0.97, 0.308, 0.04, 1);
  const doors = sides.map((s) => {
    box(lift, ivory, 1.17 * s, 1.37, -0.98, 0.49, 2.74, 2.33);
    box(lift, wood, 1.17 * s, 1.36, 0.174, 0.47, 2.72, 0.13);
    box(
      lift,
      s === 1 ? gold : ivory,
      s * 0.128,
      2.91,
      0.228,
      0.255,
      0.073,
      0.052,
    ).rotation.z = s * 0.62;
    const panel = group(motion, x + s * 0.47, 0, -1.46, 0, "lift-door");
    box(panel, 0x6a9490, 0, 1.33, 0, 0.928, 2.66, 0.111, 1);
    box(panel, 0x91bbb0, 0, 1.62, 0.052, 0.824, 1.876, 0.04, 1);
    box(panel, gold, -s * 0.386, 1.392, 0.083, 0.05, 2.433, 0.034);
    return panel;
  });
  box(lift, iron, 1.165, 1.28, 0.262, 0.256, 0.532, 0.083, 1);
  for (const s of sides)
    ball(lift, s > 0 ? gold : ivory, 1.165, 1.28 + s * 0.114, 0.308, 0.107);
  return (open) =>
    doors.forEach(
      (door, i) => (door.position.x = x + sides[i] * (0.47 + 0.93 * open)),
    );
}

function bench(wing, style, x, z, w, color, team, columns) {
  const table = group(wing, x, 0, z, 0, "bench");
  const mat = group(table, 0, 0, 0, 0, "rug");
  box(mat, ivory, 0, 0.015, 0, w + 0.45, 0.03, 4.76, 1);
  box(mat, color, 0, 0.035, 0, w + 0.31, 0.016, 4.62, 1);
  shadow(table, 0, 0, w + 0.6, 3.8, 0.05);
  // Facing pairs share a top. A central beam joins the smaller round or
  // square tables, even when the last row has one fewer person.
  if (team && style[team] !== "rectangle") {
    const top = style[team] === "circle" ? cylinder : box;
    box(table, wood, 0, 0.76, 0, w - 0.28, 0.15, 0.47, 1);
    for (const dx of columns) {
      cylinder(table, dark, dx, 0.4, 0, 0.24, 0.79);
      cylinder(table, wood, dx, 0.102, 0, 0.88, 0.117);
      top(table, wood, dx, 0.744, 0, 2.01, 0.091, 2.01);
      top(table, style.wood, dx, 0.83, 0, 2.1, 0.144, 2.1).name = team + "-top";
    }
  } else {
    for (const s of sides) {
      box(table, dark, s * (w / 2 - 0.17), 0.43, 0, 0.13, 0.83, 1.98, 1);
      box(table, color, s * (w / 2 - 0.17), 0.3, 0, 0.17, 0.12, 2.01);
    }
    box(table, wood, 0, 0.75, 0, w - 0.1, 0.1, 2.31);
    const top = box(table, style.wood, 0, 0.83, 0, w, 0.144, 2.4, 1);
    if (team) top.name = team + "-top";
  }
  box(table, color, 0, 1.04, 0, w - 0.15, 0.28, 0.08, 1);
  box(table, ivory, 0, 1.19, 0, w - 0.13, 0.035, 0.1);
  const pot = group(table, w / 2 - 0.22, 0.905, 0.28, 0, "plant");
  cylinder(pot, ivory, 0, 0.13, 0, 0.29, 0.26, 0.29, true);
  for (const s of sides)
    ball(
      pot,
      s === 1 ? 0x84a555 : 0x478367,
      s * 0.07,
      0.35,
      0,
      0.15,
      0.35,
      0.16,
    ).rotation.z = -s * 0.63;
  return table;
}

function annex(world, style, { start, end, width, benches, seats }) {
  const wing = group(world, 0, 0, 0, 0, "annex");
  const edge = style.project ? start : 6.762;
  const length = end - edge;
  const floor = group(wing, 0, 0, edge, 0, "floor");
  box(floor, dark, 0, -0.41, length / 2, width - 0.18, 0.61, length);
  box(floor, wood, 0, -0.19, length / 2, width, 0.3, length);
  const boards = Math.ceil(length / 0.48);
  for (let i = 0; i < boards; i++) {
    box(
      floor,
      [0xeeb87d, 0xf1c38f, 0xe9b178, 0xf0bd86][i % 4],
      0,
      -0.029,
      ((i + 0.5) * length) / boards,
      width,
      0.058,
      length / boards - 0.012,
    );
  }
  for (const s of sides) {
    box(
      floor,
      oak,
      s * (width / 2 - 0.065),
      0.05,
      length / 2,
      0.13,
      0.14,
      length,
    );
  }
  box(floor, oak, 0, 0.05, length - 0.065, width, 0.14, 0.13);
  // A low landing straddles the original trim without removing it.
  const height = style.project ? 0.24 : 0.16;
  const front = style.project?.rooms
    .filter((r) => r.z > r.door)
    .sort((a, b) => a.x - b.x);
  const x = Math.max(
    1.3 - width / 2,
    Math.min(width / 2 - 1.3, front?.[1]?.x ?? 0),
  );
  box(wing, style.wood, x, height / 2, 6.65, 2.1, height, 0.76, 1).name =
    "landing";
  for (const side of sides)
    box(wing, oak, x, height / 4, 6.65 + side * 0.55, 2.1, height / 2, 0.34, 1);

  for (const { x, z, width: w, color } of benches) {
    bench(wing, style, x, z, w, color);
  }
  for (const [id, { x, z, angle, color }] of seats)
    station(wing, { x, z, angle }, id, color, true);
}

function station(
  wing,
  { x, z, angle },
  id,
  color = linen,
  compact = false,
  tray = false,
) {
  chair(wing, x, z, angle, color, compact);
  const desk = group(wing, x, 0, z, angle + pi);
  if (tray) box(desk, wood, 0, 0.847, -1.01, 1.98, 0.098, 1.05, 1);
  box(desk, color, 0, 0.913, -0.99, 1.5, 0.02, 0.87, 1);
  screen(desk, 0, 0.93, -1.23, 0, id, compact);
  if (id !== null) mug(desk, -0.87, 0.905, -0.87, ivory);
}

export function buildOffice(
  style = design(),
  mode = null,
  upper = false,
  layout,
) {
  const world = new Group();
  const { site, staff: people = [] } = layout ?? {};
  const kit = {
    chair,
    rug,
    screen,
    plant,
    windowBay,
    artwork,
    cabinet,
    lamp,
    shelf,
    notes,
    cafe: (group, style, room) =>
      cafe(group, style, site ? counterInset : 0, room),
    parquet,
    emblem,
    director,
    hrOffice,
    meeting,
    bench,
    station,
    bouquet,
  };
  if (site) furnishSite(world, style, site, people, upper, kit, mode);
  else if (style.project) furnish(world, style, kit);
  else {
    walls(world, style);
    director(world);
    for (const center of [0, 7.6]) meeting(world, center, center > 0);
    stations(world, style);
    cafe(world, style);
  }
  if (!site && layout?.seats.size) annex(world, style, layout);
  const hidden = [];
  world.traverse((node) => {
    if (Object.hasOwn(style, node.name) && style[node.name] === false)
      hidden.push(node);
  });
  for (const node of hidden) node.removeFromParent();
  const motion = new Group();
  // En espera se dibuja a Clara fuera de la plantilla y de sus animaciones
  // de trabajo. Al llamarla la sustituye el único avatar activo del despacho.
  const standby =
    site && !people.some((p) => p.role === "hr")
      ? createPerson(hrAppearance)
      : null;
  if (standby) {
    standby.root.name = "hr-resident";
    motion.add(standby.root);
  }
  const idle = standby && { ...site.hrSeat, action: "stand", sit: 1 };
  const offset = site ? site.right - 11.5 : 0;
  const slide = mode
    ? connection(group(world, offset), group(motion, offset), mode, upper)
    : () => {};
  if (!site && style.project)
    return {
      world,
      motion,
      animate(t, brewing, cards, doors = 0) {
        slide(doors);
      },
    };
  const transfers = [...handoffs, { from: 1, to: 9, at: 0 }].map((task) =>
    assignment(motion, task),
  );
  const bar = group(
    motion,
    site ? site.rooms.find((r) => r.id === "break").x - 7.6 : 0,
    0,
    site ? counterInset : 0,
  );
  const steam = Array.from({ length: 5 }, () =>
    ball(bar, ivory, 0, 0, 0, 0.01),
  );
  const serving = mug(bar, dispenserX, 1.177, 1.256);
  const stream = cylinder(
    bar,
    0x793f2a,
    dispenserX,
    1.428,
    1.252,
    0.033,
    0.206,
  );

  stream.name = "pour";
  const clock = group(
    motion,
    site ? site.left + 0.46 : -11.014,
    2.059,
    -1.307,
    pi / 2,
    "clock",
  );
  cylinder(clock, dark, 0, 0, 0, 0.947, 0.137).rotation.x = pi / 2;
  cylinder(clock, ivory, 0, 0, 0.084, 0.822, 0.048).rotation.x = pi / 2;
  const minute = group(clock, 0, 0, 0.142);
  box(minute, dark, 0, 0.154, 0, 0.04, 0.329, 0.031);
  box(clock, dark, 0.094, 0.046, 0.139, 0.244, 0.06, 0.029).rotation.z = 0.489;

  function animate(t, brewing, cards, doors = 0, poses) {
    standby?.pose(idle, t);
    slide(doors);
    for (const [i, transfer] of transfers.entries())
      transfer(t, i === handoffs.length ? (cards ?? []) : cards, poses);
    minute.rotation.z = -t * 0.111;
    serving.scale.setScalar(brewing ? 1 : 0.001);
    stream.scale.y = brewing ? 0.14 : 0.001;
    steam.forEach((p, i) => {
      const u = (i / 5 + t * 0.653) % 1;
      p.position.set(
        dispenserX + 0.108 * Math.sin(6 * u + t),
        1.935 + 0.699 * u,
        0.774 + 0.098 * Math.cos(t + 7 * u),
      );
      p.scale.setScalar((brewing ? 0.149 : 0.08) * Math.sin(u * pi) + 0.001);
    });
  }
  return { world, motion, animate };
}
