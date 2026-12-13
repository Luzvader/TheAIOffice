import * as T from "../../node_modules/three/build/three.module.js";

// Keep the centre of each face flat and round its perimeter, like painted timber.
function bevel(radius) {
  const geo = new T.BoxGeometry(1, 1, 1, 3, 3, 3);
  const { position, normal } = geo.attributes;
  const n = new T.Vector3(),
    v = new T.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    n.copy(v);
    for (const axis of ["x", "y", "z"]) {
      if (Math.abs(v[axis]) < 0.4) n[axis] = 0;
      v[axis] = Math.sign(v[axis]) * (0.5 - radius);
    }
    n.normalize();
    v.addScaledVector(n, radius);
    position.setXYZ(i, v.x, v.y, v.z);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geo;
}
const block = new T.BoxGeometry(),
  slab = bevel(0.018),
  rounded = bevel(0.095),
  soft = bevel(0.26);
const globe = new T.SphereGeometry(0.5, 12, 9);
const tube = new T.CylinderGeometry(0.5, 0.5, 1, 16);
const pot = new T.CylinderGeometry(0.5, 0.375, 1, 16);
const ring = new T.TorusGeometry(0.44, 0.06, 6, 24);
const materials = new Map();
export function group(parent, x = 0, y = 0, z = 0, angle = 0, name = "") {
  const g = new T.Group();
  g.position.set(x, y, z);
  g.rotation.y = angle;
  g.name = name;
  parent.add(g);
  return g;
}
function mesh(parent, geo, color, x, y, z, w, h, d) {
  if (typeof color === "number" && !materials.has(color))
    materials.set(color, new T.MeshLambertMaterial({ color }));
  const m = new T.Mesh(
    geo,
    materials.get(color) ?? new T.MeshLambertMaterial({ color }),
  );
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
}
export function box(parent, color, x, y, z, w, h, d, kind = 0) {
  return mesh(
    parent,
    kind === 3 ? slab : kind === 2 ? soft : kind === 1 ? rounded : block,
    color,
    x,
    y,
    z,
    w,
    h,
    d,
  );
}
export function ball(parent, color, x, y, z, w, h = w, d = w) {
  return mesh(parent, globe, color, x, y, z, w, h, d);
}
export function cylinder(parent, color, x, y, z, w, h, d = w, taper = false) {
  return mesh(parent, taper ? pot : tube, color, x, y, z, w, h, d);
}
export function hoop(parent, color, x, y, z, w, h = w, d = w) {
  return mesh(parent, ring, color, x, y, z, w, h, d);
}

// A soft contact shadow under furniture and characters, including on low-end GPUs.
function contactMaterial() {
  const data = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 4096; i++) {
    const distance =
      Math.hypot((i % 64) - 31.5, Math.floor(i / 64) - 31.5) / 32;
    data.set(
      [
        255,
        255,
        255,
        Math.round(255 * Math.max(0, 1 - distance * distance) ** 3),
      ],
      i * 4,
    );
  }
  const map = new T.DataTexture(data, 64, 64);
  map.magFilter = map.minFilter = T.LinearFilter;
  map.needsUpdate = true;
  return new T.MeshBasicMaterial({
    map,
    color: 0x5d2f19,
    transparent: true,
    opacity: 0.46,
    depthWrite: false,
  });
}
const shadowMaterial = contactMaterial();
const plane = new T.PlaneGeometry(1, 1);
export function shadow(parent, x, z, w, d, y = 0.018) {
  const m = new T.Mesh(plane, shadowMaterial);
  m.position.set(x, y, z);
  m.scale.set(w, d, 1);
  m.rotation.x = -Math.PI / 2;
  parent.add(m);
}

// Batch repeated shapes by geometry. Animated poses update matrices only.
export function batch(root) {
  const groups = new Map();
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    if (!node.isMesh) return;
    const key = node.geometry;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node);
  });
  const result = new T.Group();
  const batches = [];
  for (const [geo, nodes] of groups) {
    const contact = geo === plane;
    const material = contact ? shadowMaterial : new T.MeshLambertMaterial();
    const instances = new T.InstancedMesh(geo, material, nodes.length);
    instances.castShadow = instances.receiveShadow = !contact;
    instances.frustumCulled = false;
    if (!contact)
      nodes.forEach((m, i) => instances.setColorAt(i, m.material.color));
    result.add(instances);
    batches.push({ nodes, instances });
  }
  function update() {
    root.updateMatrixWorld();
    for (const { nodes, instances } of batches) {
      nodes.forEach((m, i) => instances.setMatrixAt(i, m.matrixWorld));
      instances.instanceMatrix.needsUpdate = true;
    }
  }
  update();
  function dispose() {
    for (const { instances } of batches) {
      instances.dispose();
      if (instances.material !== shadowMaterial) instances.material.dispose();
    }
  }
  return { result, update, dispose };
}

export function mug(parent, x, y, z, color = 0xfff1cc) {
  const g = group(parent, x, y, z);
  cylinder(g, color, 0, 0.098, 0, 0.19, 0.196);
  cylinder(g, 0x563127, 0, 0.198, 0, 0.153, 0.008);
  hoop(g, color, 0.096, 0.112, 0, 0.134, 0.139, 0.28);
  return g;
}
