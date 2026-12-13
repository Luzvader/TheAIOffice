import { Group } from "../../node_modules/three/build/three.module.js";
import { group, ball, box, cylinder, hoop, shadow, mug } from "./shapes.mjs";

const complexions = [
  0xf6ad82, 0xffc399, 0xe39a6f, 0xa86346, 0xffc694, 0xbf7651, 0xf2ae82,
  0xffbd8b,
];
const hairColors = [
  0x4c2832, 0xa44925, 0x38222a, 0x32232b, 0x89402b, 0x412e30, 0x85352a,
  0xe49437,
];
const ink = 0x342338;
const ivory = 0xfff3d9;

function portrait(head, id, skin, hair, hr) {
  const glasses = [4, 5, 8].includes(id);
  const long = [1, 3, 7].includes(id);
  const eyes = [];
  box(head, skin, 0, 0, 0, 0.79, 0.69, 0.69, 2);
  box(
    head,
    hair,
    0,
    long ? -0.01 : 0.085,
    -0.136,
    0.865,
    long ? 0.92 : 0.65,
    0.58,
    2,
  );
  box(head, hair, 0, 0.279, -0.016, 0.9, 0.345, 0.81, 2);
  for (const s of [-1, 1]) {
    ball(head, skin, 0.39 * s, -0.035, 0.035, 0.126, 0.18, 0.115);
    const eye = ball(head, ink, s * 0.155, -0.028, 0.349, 0.067, 0.117, 0.037);
    eyes.push(eye);
    ball(head, 0xe98872, s * 0.236, -0.126, 0.336, 0.1, 0.043, 0.025);
    if (glasses) hoop(head, ink, 0.155 * s, -0.028, 0.37, 0.277, 0.247, 0.25);
    if (long) ball(head, hair, s * 0.374, 0.027, 0.154, 0.118, 0.479, 0.302);
    if (id === 1) ball(head, 0xffbf47, s * 0.421, -0.135, 0.071, 0.085);
  }
  if (glasses) box(head, ink, 0, -0.015, 0.38, 0.07, 0.031, 0.023);
  ball(head, 0x763d36, 0, -0.163, 0.347, 0.091, 0.032, 0.024);
  if (id === 4 || id === 6) {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ball(
        head,
        hair,
        0.319 * Math.cos(a),
        0.325 + 0.032 * (i % 2),
        0.262 * Math.sin(a),
        0.342,
        0.355,
        0.343,
      );
    }
  } else {
    ball(head, hair, -0.133, 0.246, 0.314, 0.624, 0.244, 0.203).rotation.z =
      0.34;
    ball(head, hair, 0.253, 0.254, 0.305, 0.332, 0.266, 0.176).rotation.z =
      -0.42;
  }
  if (id === 2) {
    box(head, hair, 0, -0.228, 0.22, 0.71, 0.227, 0.28, 2);
    ball(head, skin, 0, -0.162, 0.359, 0.29, 0.097, 0.03);
    ball(head, ink, 0, -0.165, 0.377, 0.094, 0.035, 0.018);
  }
  if (hr) {
    // Melena recogida a un lado y pasadores dorados para distinguir el
    // puesto de RRHH de Auditoría incluso en los planos más alejados.
    ball(head, hair, -0.33, -0.15, -0.27, 0.53, 0.84, 0.54);
    for (const s of [-1, 1]) {
      box(
        head,
        0xffcb61,
        s * 0.34,
        0.19,
        0.382,
        0.046,
        0.19,
        0.042,
        1,
      ).rotation.z = s * 0.55;
      ball(head, 0xffcb61, s * 0.43, -0.134, 0.052, 0.084);
    }
  } else if (id === 5 || id === 7) {
    ball(head, hair, 0, 0.484, -0.167, 0.526, 0.45, 0.46);
    cylinder(head, 0xe6a13d, 0, 0.38, -0.16, 0.47, 0.074);
  }
  if (id === 3)
    for (let i = 0; i < 2; i++)
      box(
        head,
        0xffc441,
        -0.306 + i * 0.081,
        0.182,
        0.399,
        0.04,
        0.143,
        0.024,
        1,
      ).rotation.z = 0.46;
  if (id === 8 || id === 6) {
    hoop(head, ink, 0, 0.163, -0.028, 0.911, 0.739, 0.76);
    for (const s of [-1, 1]) {
      ball(head, ink, s * 0.434, 0.011, -0.02, 0.185, 0.326, 0.3);
      ball(
        head,
        id === 6 ? 0x62adae : 0xf6c059,
        s * 0.49,
        0.011,
        -0.02,
        0.096,
        0.226,
        0.223,
      );
    }
  }
  return eyes;
}

export function createPerson({ id: slot, look: id = slot, color, role }) {
  const root = new Group();
  const body = group(root);
  const skin = complexions[id - 1];
  shadow(root, 0, 0, 1.56, 1.25, 0.076);
  const head = group(body, 0, 1.44, 0.029);
  const hr = role === "hr";
  const eyes = portrait(head, id, skin, hr ? 0x37283f : hairColors[id - 1], hr);
  box(body, color, 0, 0.846, 0, 0.58, 0.626, 0.434, 2);
  cylinder(body, ivory, 0, 1.102, 0, 0.399, 0.097, 0.35);
  box(body, ink, 0, 0.584, 0, 0.535, 0.21, 0.405, 2);
  if (id === 1 || id === 6) {
    box(body, ivory, 0, 0.965, 0.214, 0.198, 0.324, 0.023, 1);
    box(body, 0xf5a442, 0, 0.974, 0.24, 0.055, 0.258, 0.025, 1);
  } else {
    box(body, ivory, 0.13, 0.95, 0.222, 0.134, 0.093, 0.027, 1);
  }
  const arms = [],
    legs = [];
  for (const s of [-1, 1]) {
    const arm = group(body, s * 0.307, 1.023, 0);
    arms.push(arm);
    box(arm, color, 0, -0.157, 0, 0.208, 0.349, 0.239, 2);
    ball(arm, skin, 0, -0.364, 0.02, 0.193, 0.206, 0.191);
    const thigh = group(body, s * 0.139, 0.537, 0);
    const shin = group(thigh, 0, -0.226, 0);
    legs.push({ thigh, shin });
    box(thigh, ink, 0, -0.112, 0, 0.239, 0.278, 0.268, 2);
    box(shin, ink, 0, -0.09, 0, 0.228, 0.245, 0.238, 2);
    box(shin, ivory, 0, -0.22, 0.042, 0.244, 0.16, 0.361, 2);
    box(shin, 0x905637, 0, -0.273, 0.041, 0.245, 0.062, 0.36, 1);
  }
  const cup = mug(body, 0, 0, 0);

  function pose({ x, z, y = 0, inside, action, angle, sit, carry }, t) {
    const step = t * 11.6 + id;
    const breath = Math.sin(t * 2.7 + id);
    const stride = action === "walk" ? Math.sin(step) : 0;
    const typing = action === "type";
    const talk = action === "talk";
    const drinking = action === "sip";
    const sip = drinking ? Math.max(0, Math.sin(t * 1.72 + id)) : 0;
    root.position.set(x, y, z);
    root.scale.setScalar(inside ? 0.0001 : 1);
    root.rotation.y = angle;
    body.position.y =
      0.075 * Math.abs(stride) -
      sit * (drinking ? -0.115 : 0.023) +
      0.012 * breath;
    head.rotation.set(
      0.03 * breath +
        (typing ? 0.108 : talk ? 0.084 * Math.sin(t * 6) : -0.025) -
        sip * 0.14,
      0.16 * Math.sin(t * 1.55 + id) + (typing && id !== 1 ? 0.16 : 0),
      stride * 0.057,
    );
    for (const eye of eyes)
      eye.scale.y = (t + id * 0.75) % 4.4 < 0.132 ? 0.018 : 0.117;
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      const { thigh, shin } = legs[i];
      thigh.rotation.x = -1.42 * sit + s * stride * 0.61;
      shin.rotation.x = 1.38 * sit + Math.max(0, -s * stride) * 0.482;
      const arm = arms[i];
      arm.scale.y = typing || action === "coffee" ? 1.43 : 1;
      arm.rotation.z = s * 0.117;
      arm.rotation.x = -s * stride * 0.68 - 0.15;
      if (typing) arm.rotation.x = -1.526 + 0.082 * Math.sin(t * 13 + i * 3.1);
      if (action === "coffee" && i === 0)
        arm.rotation.x = -2.133 + Math.sin(t * 5) * 0.24;
      if (talk && i === 1) arm.rotation.x = -1.55 + 0.58 * Math.sin(t * 4 + id);
      if (carry && i === 0) arm.rotation.x = -1.18 - sip * 0.907;
    }
    cup.position.set(-0.247 + sip * 0.064, 0.771 + 0.277 * sip, 0.404);
    cup.rotation.x = -0.37 * sip;
    cup.scale.setScalar(carry ? 1.12 : 0.0001);
  }
  return { root, pose };
}
