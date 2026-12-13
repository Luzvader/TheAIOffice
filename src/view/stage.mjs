import * as T from "../../node_modules/three/build/three.module.js";
import { staff, rooms, sample } from "./day.mjs";
import { createPerson } from "./people.mjs";
import { batch, hoop } from "./shapes.mjs";
import { buildOffice } from "./model.mjs";

const clamp = T.MathUtils.clamp;
const closeup = { id: "follow", width: 7 };

export function cameraFrame(width, height, room, zoom) {
  const mobile = width <= 810 && height > 550;
  const usable = height - (mobile ? 214 : height <= 550 ? 102 : 153);
  const all = room.id === "all";
  const span = all ? 27.7 : room.width;
  const portrait = height > width * 1.17;
  const tall = all ? (portrait ? 20 : 14.6) : room.id === "desks" ? 9.6 : 7.6;
  const scale = Math.min(width / span, Math.max(180, usable) / tall) * zoom;
  return {
    scale,
    top: mobile ? 47 : 6,
    yaw: portrait ? 0.727 : 0.317,
    elevation: portrait ? 0.729 : 0.568,
  };
}

export function stage(
  canvas,
  speeches,
  choose,
  resetSelection,
  renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
  }),
) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene();
  scene.add(new T.HemisphereLight(0xfff5ec, 0xffdecc, 1.61));
  const sun = new T.DirectionalLight(0xfff4e2, 1.99);
  sun.position.set(-7, 14, 5);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -14,
    right: 14,
    top: 14,
    bottom: -14,
    near: 0.5,
    far: 42,
  });
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.018;
  sun.shadow.bias = -0.00015;
  sun.shadow.radius = 4;
  scene.add(sun);
  const fill = new T.DirectionalLight(0xffeddb, 0.87);
  fill.position.set(6, 5, -5);
  scene.add(fill);
  const { world, motion, animate } = buildOffice();
  const puppets = staff.map((person) => {
    const puppet = createPerson(person);
    const bubble = speeches.ownerDocument.createElement("span");
    speeches.append(bubble);
    motion.add(puppet.root);
    return { ...puppet, bubble };
  });
  const marker = hoop(motion, 0xffbc41, 0, 0.104, 0, 1.45, 1.45, 0.64);
  marker.rotation.x = -Math.PI / 2;
  const actors = batch(motion);
  const decor = batch(world).result;
  scene.add(decor, actors.result);
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const target = new T.WebGLRenderTarget(1, 1, {
    samples: 4,
    depthTexture: new T.DepthTexture(1, 1),
    colorSpace: T.SRGBColorSpace,
  });
  // Render the fixed portion once per camera position. Writing its original
  // depth lets the animated geometry pass in front of and behind furniture.
  const backdrop = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.ShaderMaterial({
      uniforms: {
        wallpaper: { value: target.texture },
        depth: { value: target.depthTexture },
      },
      vertexShader: `varying vec2 coord;
    void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `uniform sampler2D wallpaper;
    uniform sampler2D depth;
    varying vec2 coord;
    void main(){
      gl_FragDepth=texture2D(depth,coord).r;
      gl_FragColor=texture2D(wallpaper,coord);
      #include <colorspace_fragment>
    }`,
    }),
  );
  backdrop.frustumCulled = false;
  backdrop.renderOrder = -1;
  scene.add(backdrop);
  let cached = false;
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  const looking = new T.Vector3();
  const point = new T.Vector3();
  let room = rooms[0],
    follow = null,
    zoom = 1,
    panX = 0,
    panZ = 0;
  let width = 0,
    height = 0,
    scale = 0;
  let targetX = 0,
    targetZ = 0;
  let dirty = true;
  let sin, cos, elevation;
  function location(next, person) {
    cached = false;
    room = next;
    follow = person;
    zoom = 1;
    panX = panZ = 0;
    dirty = true;
  }
  function magnify(ratio) {
    // Bound the physical scale, also when dragging away from a close-up.
    const maxScale = cameraFrame(width, height, closeup, 4.2).scale;
    const base = cameraFrame(width, height, follow ? closeup : room, 1).scale;
    zoom = clamp(zoom * ratio, 0.7, maxScale / base);
    dirty = true;
  }
  let poseAt = sample,
    ambientTime;
  function draw(t, dt, instant) {
    const rw = canvas.clientWidth,
      rh = canvas.clientHeight;
    if (!rw || !rh) return;
    const resized = rw !== width || rh !== height;
    if (resized) {
      width = rw;
      height = rh;
      // Bound the colour, depth and multisample buffers on Retina displays.
      renderer.setDrawingBufferSize(
        width,
        height,
        Math.min(
          globalThis.devicePixelRatio ?? 1,
          2,
          Math.sqrt(2600000 / (width * height)),
        ),
      );
    }
    if (!resized && !dirty) return;
    const frames = staff.map((person) => poseAt(person, t));
    const selected = follow && frames[follow.id - 1];
    const focus = selected ? closeup : room;
    const frame = cameraFrame(width, height, focus, zoom);
    const k = instant || resized ? 1 : 1 - Math.exp(-8 * dt);
    const x = (selected?.x ?? room.x) + panX,
      z = (selected?.z ?? room.z) + panZ;
    const unsettled =
      Math.abs(scale - frame.scale) +
        Math.abs(targetX - x) +
        Math.abs(targetZ - z) >
      0.002;
    cos = Math.cos(frame.yaw);
    sin = Math.sin(frame.yaw);
    elevation = frame.elevation;
    canvas.classList.toggle(
      "closeup",
      !!selected || room.id !== "all" || zoom > 1.05 || !!panX || !!panZ,
    );
    scale += (frame.scale - scale) * k;
    targetX += (x - targetX) * k;
    targetZ += (z - targetZ) * k;
    dirty = unsettled && k !== 1;
    camera.left = -width / (2 * scale);
    camera.right = -camera.left;
    camera.top = (height / 2 - frame.top) / scale;
    camera.bottom = camera.top - height / scale;
    camera.updateProjectionMatrix();
    looking.set(
      targetX,
      selected ? 1.18 : room.id === "all" ? 1.43 : 1.28,
      targetZ,
    );
    camera.position
      .set(sin, Math.tan(elevation), cos)
      .multiplyScalar(36)
      .add(looking);
    camera.lookAt(looking);
    camera.updateMatrixWorld();

    const placed = [];
    for (const [index, pose] of frames.entries()) {
      const puppet = puppets[index];
      puppet.pose(pose, t);
      point.set(pose.x, 2.22 - pose.sit * 0.136, pose.z).project(camera);
      const px = ((point.x + 1) * width) / 2,
        py = ((1 - point.y) * height) / 2;
      puppet.px = px;
      puppet.py = py + 1.01 * scale;
      const bubble = puppet.bubble;
      const visible =
        pose.emoji &&
        px > 16 &&
        px < width - 16 &&
        py > 38 &&
        py < height &&
        !placed.some(
          ([x, y]) => Math.abs(x - px) < 47 && Math.abs(y - py) < 47,
        );
      if (visible) {
        placed.push([px, py]);
        if (bubble.textContent !== pose.emoji) bubble.textContent = pose.emoji;
        bubble.style.transform = "translate(" + px + "px," + py + "px)";
      }
      bubble.hidden = !visible;
    }
    marker.position.set(selected?.x ?? 0, 0.104, selected?.z ?? 0);
    marker.scale.setScalar(selected ? 1.44 : 0.0001);
    animate(
      ambientTime ?? t,
      frames.some((p) => p.action === "coffee"),
    );
    actors.update();
    if (resized || unsettled) cached = false;
    if (!cached && !dirty) {
      target.setSize(canvas.width, canvas.height);
      renderer.setRenderTarget(target);
      backdrop.visible = actors.result.visible = false;
      decor.visible = true;
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      cached = true;
    }
    backdrop.visible = cached;
    decor.visible = !cached;
    actors.result.visible = true;
    renderer.render(scene, camera);
  }
  function hit(x, y) {
    const { left = 0, top = 0 } = canvas.getBoundingClientRect?.() ?? {};
    x -= left;
    y -= top;
    let best = Math.max(15, scale * 0.76),
      person = null;
    puppets.forEach(({ px, py }, i) => {
      const dist = Math.hypot(px - x, (py - y) * 0.65);
      if (dist < best) {
        best = dist;
        person = staff[i];
      }
    });
    return person;
  }
  const pointers = new Map();
  let moved = false;
  const distance = () => {
    const [a, b] = [...pointers.values()];
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  };
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = pointers.size > 1;
  };
  canvas.onpointermove = (e) => {
    const x = e.clientX,
      y = e.clientY;
    const prev = pointers.get(e.pointerId);
    if (!prev) {
      canvas.style.cursor = hit(x, y) ? "pointer" : "grab";
      return;
    }
    if (pointers.size === 2) {
      const before = distance();
      pointers.set(e.pointerId, { x, y });
      magnify(distance() / before);
      return;
    }
    if (!moved && Math.hypot(x - prev.x, y - prev.y) < 5) return;
    moved = true;
    if (follow) {
      panX = targetX - room.x;
      panZ = targetZ - room.z;
      zoom = scale / cameraFrame(width, height, room, 1).scale;
      cached = false;
      follow = null;
      resetSelection();
    }
    const dx = (x - prev.x) / scale,
      dz = (y - prev.y) / scale / Math.sin(elevation);
    panX = clamp(panX - dx * cos - dz * sin, -11 - room.x, 11 - room.x);
    panZ = clamp(panZ + dx * sin - dz * cos, -6 - room.z, 6 - room.z);
    pointers.set(e.pointerId, { x, y });
    dirty = true;
  };
  canvas.onpointerup = (e) => {
    pointers.delete(e.pointerId);
    if (!moved) {
      const person = hit(e.clientX, e.clientY);
      if (person) choose(person);
    }
  };
  canvas.onpointercancel = (e) => pointers.delete(e.pointerId);
  canvas.onwheel = (e) => {
    e.preventDefault();
    magnify(Math.exp(-clamp(e.deltaY, -150, 150) * 0.0028));
  };
  return {
    location,
    magnify,
    draw,
    configure(options = {}) {
      poseAt = options.sample ?? sample;
      ambientTime = options.ambientTime;
      dirty = true;
    },
    invalidate() {
      dirty = true;
    },
  };
}
