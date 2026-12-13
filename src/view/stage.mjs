import * as T from "../../node_modules/three/build/three.module.js";
import { staff as demo, rooms, sample as guided } from "./day.mjs";
import { createPerson } from "./people.mjs";
import { batch, hoop } from "./shapes.mjs";
import { buildOffice } from "./model.mjs";
import { wingLayout, wingPose } from "./expansion.mjs";
import { boss } from "./visit.mjs";
import { seatFor } from "./site.mjs";

const clamp = T.MathUtils.clamp;
const closeup = { id: "follow", width: 7 };

export function cameraFrame(width, height, room, zoom) {
  const mobile = width <= 810 && height > 550;
  const usable = height - (mobile ? 214 : height <= 550 ? 102 : 153);
  const all = room.id === "all";
  let span = all ? (room.extended ? 34.4 : 27.7) : room.width;
  const portrait = height > width * 1.17;
  let tall = all
    ? portrait
      ? room.extended
        ? 24
        : 20
      : room.extended
        ? 16.8
        : 14.6
    : room.id === "desks"
      ? 9.6
      : 7.6;
  const yaw = portrait ? 0.727 : 0.317;
  const elevation = portrait ? 0.729 : 0.568;
  if (room.bounds) {
    // Orthographic extent of the entire floor, including the upper landing.
    const { w, d, h } = room.bounds;
    span = (w * Math.cos(yaw) + d * Math.sin(yaw)) * 1.05;
    tall =
      ((w * Math.sin(yaw) + d * Math.cos(yaw)) * Math.sin(elevation) +
        h * Math.cos(elevation)) *
      1.05;
  }
  const scale =
    Math.min(width / span, Math.max(room.bounds ? 1 : 180, usable) / tall) *
    zoom;
  return { scale, top: mobile ? 47 : 6, yaw, elevation };
}

function siteSample(site, staff, upper, sample) {
  const poses = new Map();
  for (const person of staff) {
    const seat = seatFor(site, person, upper);
    if (!seat && (person.id !== 9 || person.desk != null))
      throw new RangeError("AGENT_LIMIT");
    if (sample) continue;
    const { x, z, angle, roomId } = seat ?? site.seats[0];
    poses.set(
      person.id,
      seat
        ? { x, z, angle, place: roomId, action: "type", sit: 1 }
        : {
            x: x + 1.25,
            z: z + 2.33,
            angle: Math.PI + 0.42,
            place: "ceo",
            action: "stand",
            sit: 1,
          },
    );
  }
  return sample ?? ((person) => poses.get(person.id));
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
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.018;
  sun.shadow.bias = -0.00015;
  sun.shadow.radius = 4;
  scene.add(sun, sun.target);
  const fill = new T.DirectionalLight(0xffeddb, 0.87);
  fill.position.set(6, 5, -5);
  scene.add(fill);
  let staff, sample, cards, actors, decor, marker, animate, mode;
  let puppets = [];
  let bounds, site, onResident, selectOnly;
  function general(room) {
    if (site && room.id !== "all") {
      const zone = site.rooms.find((r) => r.id === room.id);
      if (zone)
        return {
          ...zone,
          bounds: { w: zone.w + 0.6, d: zone.d + 0.62, h: 5.1 },
        };
      room = rooms[0];
    }
    return bounds && room.id === "all"
      ? { ...room, x: bounds.x, z: bounds.z, bounds }
      : mode && room.id === "all"
        ? { ...room, extended: true, x: mode === "both" ? 2.9 : 1.75 }
        : room;
  }
  function configure(options = {}) {
    const roster = options.staff ?? (options.site ? [] : demo);
    const plan = options.site;
    const wing = plan ? null : wingLayout(roster);
    // A client-supplied sample already follows the actual floor routes.
    // Static previews place only the people supplied by that client.
    const clientSample = plan
      ? siteSample(plan, roster, options.upper, options.sample)
      : options.sample;
    for (const puppet of puppets) puppet.bubble.remove();
    for (const layer of [actors, decor]) {
      if (!layer) continue;
      scene.remove(layer.result);
      layer.dispose();
    }
    staff = roster;
    site = plan;
    selectOnly = options.selectOnly === true;
    onResident =
      site && !staff.some((p) => p.role === "hr")
        ? options.onResident
        : undefined;
    sample =
      clientSample ??
      ((person, t) => {
        if (person.id >= 10) return wingPose(wing, person);
        if (person.id === 9) {
          // A static preview has no trip supplied by the live controller.
          const [x, z] = boss;
          return {
            x,
            z: options.upper ? z : z + 2.55,
            angle: options.upper ? 0 : Math.PI,
            action: "stand",
            place: "ceo",
            sit: options.upper ? 1 : 0,
          };
        }
        return guided(person, t);
      });
    cards = options.cards ?? (site && !options.sample ? () => [] : undefined);
    mode = options.mode;
    bounds = null;
    if (site) {
      const margin = mode === "both" ? 6.08 : mode ? 3.8 : 0.22;
      const left = site.left - 0.22,
        right = site.right + margin;
      bounds = {
        left,
        right,
        front: site.front,
        back: site.back,
        x: (left + right) / 2,
        z: (site.front + site.back) / 2,
        w: right - left,
        d: site.depth + 0.36,
        h: mode ? 9.4 : 5.2,
      };
    } else if (wing.seats.size) {
      const left = Math.min(-12, -wing.width / 2);
      const right = Math.max(
        mode === "both" ? 17.5 : mode ? 15.2 : 12,
        wing.width / 2,
      );
      const back = -7;
      bounds = {
        left,
        right,
        front: wing.end,
        x: (left + right) / 2,
        z: (back + wing.end) / 2,
        w: right - left,
        d: wing.end - back,
        h: mode ? 9.4 : 5.2,
      };
    }
    const radius = bounds
      ? Math.hypot(bounds.w, bounds.d, bounds.h) / 2 + 1
      : 14;
    sun.target.position.set(bounds?.x ?? 0, bounds ? 1.43 : 0, bounds?.z ?? 0);
    sun.position
      .set(-7, 14, 5)
      .multiplyScalar(bounds ? radius / 14 + 1 : 1)
      .add(sun.target.position);
    Object.assign(sun.shadow.camera, {
      left: -radius,
      right: radius,
      top: radius,
      bottom: -radius,
      near: 0.5,
      far: radius * 3,
    });
    sun.shadow.camera.updateProjectionMatrix();
    camera.far = bounds ? 180 : 100;
    const office = buildOffice(
      options.style,
      mode,
      options.upper,
      site ? { site, staff } : wing,
    );
    const { motion, world } = office;
    animate = office.animate;
    puppets = staff.map((person) => {
      const puppet = createPerson(person);
      const bubble = speeches.ownerDocument.createElement("span");
      bubble.hidden = true;
      speeches.append(bubble);
      motion.add(puppet.root);
      return { ...puppet, bubble };
    });
    marker = hoop(motion, 0xffbc41, 0, 0.104, 0, 1.45, 1.45, 0.64);
    marker.rotation.x = -Math.PI / 2;
    actors = batch(motion);
    decor = batch(world);
    scene.add(decor.result, actors.result);
    renderer.shadowMap.needsUpdate = true;
    if (follow && !staff.some((p) => p.id === follow.id)) follow = null;
    cached = false;
    dirty = true;
  }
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
    const base = cameraFrame(
      width,
      height,
      follow ? closeup : general(room),
      1,
    ).scale;
    zoom = clamp(zoom * ratio, 0.7, maxScale / base);
    dirty = true;
  }
  function draw(t, dt, instant) {
    const rw = canvas.clientWidth,
      rh = canvas.clientHeight;
    if (!rw || !rh) return;
    if (!actors) configure();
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
    const frames = staff.map((person) => sample(person, t));
    const selected =
      follow && frames[staff.findIndex((p) => p.id === follow.id)];
    const focus = selected ? closeup : general(room);
    const frame = cameraFrame(width, height, focus, zoom);
    const k = instant || resized ? 1 : 1 - Math.exp(-8 * dt);
    const x = (selected?.x ?? focus.x) + panX,
      z = (selected?.z ?? focus.z) + panZ;
    const unsettled =
      Math.abs(scale - frame.scale) +
        Math.abs(targetX - x) +
        Math.abs(targetZ - z) >
      0.002;
    // Face the landing as the visitor approaches, so the taller lift
    // cannot block the stairs, including on narrow screens.
    if (selected && follow.id === 9) {
      const approach = clamp(
        (selected.x - (site?.right ?? 11.5) + 5.5) / 6,
        0,
        1,
      );
      frame.yaw += (0.048 - frame.yaw) * approach;
      frame.elevation += (0.71 - frame.elevation) * approach;
    }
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
      selected
        ? 1.18 + (selected.inside ? 0 : (selected.y ?? 0))
        : room.id === "all"
          ? 1.43
          : 1.28,
      targetZ,
    );
    camera.position
      .set(sin, Math.tan(elevation), cos)
      .multiplyScalar(bounds ? 72 : 36)
      .add(looking);
    camera.lookAt(looking);
    camera.updateMatrixWorld();

    const placed = [];
    for (const [index, pose] of frames.entries()) {
      const puppet = puppets[index];
      puppet.pose(pose, t);
      point
        .set(pose.x, 2.22 + (pose.y ?? 0) - pose.sit * 0.136, pose.z)
        .project(camera);
      const px = ((point.x + 1) * width) / 2,
        py = ((1 - point.y) * height) / 2;
      puppet.px = pose.inside ? Infinity : px;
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
    marker.position.set(
      selected?.x ?? 0,
      0.104 + (selected?.y ?? 0),
      selected?.z ?? 0,
    );
    marker.scale.setScalar(selected && !selected.inside ? 1.44 : 0.0001);
    animate(
      t,
      frames.some((p) => p.action === "coffee"),
      cards?.(),
      frames.find((p) => p.doors)?.doors,
      site
        ? new Map(staff.map((person, i) => [person.id, frames[i]]))
        : undefined,
    );
    actors.update();
    if (resized || unsettled) cached = false;
    if (!cached && !dirty) {
      target.setSize(canvas.width, canvas.height);
      renderer.setRenderTarget(target);
      backdrop.visible = actors.result.visible = false;
      decor.result.visible = true;
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      cached = true;
    }
    backdrop.visible = cached;
    decor.result.visible = !cached;
    actors.result.visible = true;
    renderer.render(scene, camera);
    return frames;
  }
  function localPoint(clientX, clientY) {
    const rect = canvas.getBoundingClientRect?.();
    return {
      x: ((clientX - (rect?.left ?? 0)) * width) / (rect?.width || width),
      y: ((clientY - (rect?.top ?? 0)) * height) / (rect?.height || height),
    };
  }
  function hit(clientX, clientY) {
    const { x, y } = localPoint(clientX, clientY);
    // On a large floor, a full touch target can span several desks.
    const minRadius = site ? Math.min(15, scale) : 15;
    let best = Math.max(minRadius, scale * 0.76),
      person = null;
    puppets.forEach(({ px, py }, i) => {
      const dist = Math.hypot(px - x, (py - y) * 0.65);
      if (dist < best) {
        best = dist;
        person = staff[i];
      }
    });
    // La persona en espera permite abrir su despacho, sin entrar en el
    // reparto de puestos ni generar actividad por una simple selección.
    if (onResident) {
      point.set(site.hrSeat.x, 1.12, site.hrSeat.z).project(camera);
      const px = ((point.x + 1) * width) / 2,
        py = ((1 - point.y) * height) / 2;
      if (Math.hypot(px - x, (py - y) * 0.65) < best) return site.hrSeat;
    }
    return person;
  }
  const pointers = new Map();
  let moved = false;
  const dragged = (from, x, y) => Math.hypot(x - from.x, y - from.y) >= 5;
  const distance = () => {
    const [a, b] = [...pointers.values()];
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  };
  canvas.onpointerdown = (e) => {
    if (selectOnly && (e.button ?? 0) !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = pointers.size > 1;
  };
  canvas.onpointermove = (e) => {
    const x = e.clientX,
      y = e.clientY;
    const prev = pointers.get(e.pointerId);
    if (!prev) {
      canvas.style.cursor = hit(x, y)
        ? "pointer"
        : selectOnly
          ? "auto"
          : "grab";
      return;
    }
    if (selectOnly) {
      if (dragged(prev, x, y)) moved = true;
      return;
    }
    if (pointers.size === 2) {
      const before = distance();
      pointers.set(e.pointerId, { x, y });
      magnify(distance() / before);
      return;
    }
    if (!moved && !dragged(prev, x, y)) return;
    moved = true;
    if (follow) {
      panX = targetX - general(room).x;
      panZ = targetZ - general(room).z;
      zoom = scale / cameraFrame(width, height, general(room), 1).scale;
      cached = false;
      follow = null;
      resetSelection();
    }
    const dx = (x - prev.x) / scale,
      dz = (y - prev.y) / scale / Math.sin(elevation);
    panX = clamp(
      panX - dx * cos - dz * sin,
      (bounds?.left ?? -11) - general(room).x,
      (bounds?.right ?? (mode ? 17 : 11)) - general(room).x,
    );
    panZ = clamp(
      panZ + dx * sin - dz * cos,
      (bounds?.back ?? -6) - general(room).z,
      (bounds?.front ?? 6) - general(room).z,
    );
    pointers.set(e.pointerId, { x, y });
    dirty = true;
  };
  canvas.onpointerup = (e) => {
    const from = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (!from || moved || dragged(from, e.clientX, e.clientY)) return;
    const person = hit(e.clientX, e.clientY);
    if (person && person === site?.hrSeat) onResident();
    else if (person) choose(person);
  };
  canvas.onpointercancel = (e) => pointers.delete(e.pointerId);
  canvas.onwheel = (e) => {
    if (selectOnly) return;
    e.preventDefault();
    magnify(Math.exp(-clamp(e.deltaY, -150, 150) * 0.0028));
  };
  return {
    configure,
    atConnection(clientX, clientY) {
      if (!mode || moved || !width || !height) return false;
      const { x, y } = localPoint(clientX, clientY);
      const ray = new T.Raycaster();
      ray.setFromCamera(
        { x: (2 * x) / width - 1, y: 1 - (2 * y) / height },
        camera,
      );
      const first = ray.intersectObjects(decor.result.children)[0];
      return first?.point.x > (site?.right ?? 11.5) + 0.05 && first.point.z < 1;
    },
    location,
    magnify,
    draw,
    invalidate() {
      dirty = true;
    },
  };
}
