import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createOfficePlan } from "../src/floor-plan.ts";
import { buildOffice } from "../src/view/model.mjs";
import { design } from "../src/view/layout.mjs";
import { officeLayout, roomViews, seatFor } from "../src/view/site.mjs";
const seed = randomUUID();
const make = (options = {}) => createOfficePlan("norte", "web", seed, options);

test("el género es opcional, se puede quitar y no altera geometría ni identidad", () => {
  const initial = make();
  const custom = make({ agents: [{ desk: 1, gender: "nonbinary" }] });
  assert.deepEqual(custom.agents[0], {
    ...initial.agents[0],
    gender: "nonbinary",
  });
  assert.deepEqual(custom.rooms, initial.rooms);
  assert.deepEqual(make({ agents: [{ desk: 1, gender: null }] }), initial);
  assert.throws(() => make({ agents: [{ desk: 4, gender: "admin" }] }));
});

test("el TXT se lee localmente en UTF-8 estricto, con límites y sin duplicados", async () => {
  const { readNames } = await import("../src/view/editor.mjs");
  const file = (data) => new File([data], "ejemplo.txt");
  assert.deepEqual(
    await readNames(
      file(
        "\ufeff  Mari\u0301a  \n\nMARÍA\r\n Al\u0000ba \r\u202eAna\t León\n",
      ),
    ),
    ["María", "Alba", "Ana León"],
  );
  for (const invalid of [
    file(new Uint8Array([0xff])),
    file("  \n"),
    file("z".repeat(19)),
    new File(["Ana"], "a.pdf"),
  ])
    await assert.rejects(readNames(invalid));
  let read = false;
  await assert.rejects(
    readNames({
      name: "x.txt",
      size: 65537,
      arrayBuffer: () => {
        read = true;
      },
    }),
  );
  assert.equal(read, false);
});

test("el sorteo exclusivo se agota y el combinado no repite nombres ya asignados", async () => {
  const { drawNames, changeSet } = await import("../src/view/editor.mjs");
  assert.throws(() => drawNames(["Sol", "SOL"], [], 2, true), /amplía/i);
  assert.throws(() => drawNames(["Sol"], ["sol"], 1, true), /amplía/i);
  assert.deepEqual(drawNames(["Mar", "Sol"], ["mar"], 1, true), ["Sol"]);
  const combined = drawNames(["Paz"], ["Vera"], 5, false, () => 0);
  assert.equal(new Set(combined).size, 5);
  assert.equal(combined[0], "Paz");
  assert.ok(!combined.includes("Vera"));
  const original = make(),
    draft = structuredClone(original);
  draft.agents[2].name = "Nora";
  draft.agents[2].gender = "woman";
  draft.agents[2].look = (original.agents[2].look + 1) % 8;
  draft.agents[2].notes = "solo local";
  draft.file = ["No enviar"];
  assert.deepEqual(changeSet(original, draft), {
    agents: [
      { desk: 3, name: "Nora", gender: "woman", look: draft.agents[2].look },
    ],
  });
  draft.agents[0].name = "nora";
  assert.throws(() => changeSet(original, draft));
});

test("la maqueta comparte distribución, puestos y estados del plano, incluso sin tareas", async () => {
  const { projectLayout, projectStaff, projectActivity } = await import(
    "../src/view/project.mjs"
  );
  for (let i = 0; i < 8; i++) {
    const plan = createOfficePlan("norte", "web", randomUUID());
    const floor = projectLayout(plan);
    assert.equal(floor.rooms.length, 7);
    const staff = projectStaff(plan, []);
    const site = officeLayout(plan.id, plan.agentLimit);
    const poses = projectActivity(site);
    poses.update(staff, true);
    for (const a of plan.agents) {
      const actor = staff.find((p) => p.desk === a.desk);
      assert.equal(actor.look, a.look + 1);
      assert.equal(actor.name, a.name);
      assert.equal(actor.id, a.desk);
      const pose = poses.pose(actor.id);
      const seat = seatFor(site, actor);
      assert.equal(pose.x, seat.x);
      assert.equal(pose.z, seat.z);
      assert.equal(pose.angle, seat.angle);
      assert.equal(pose.place, seat.roomId);
    }
    const rows = staff
      .map(({ desk, role }) => ({ desk, role, state: "running", version: 2 }))
      .reverse();
    const active = projectStaff(plan, rows);
    assert.equal(active[0].state, "running");
    poses.update(active);
    poses.step(0.1);
    assert.equal(poses.pose(1).action, "type");
    rows[0].role = "ceo";
    assert.throws(() => projectStaff(plan, rows));
  }
});

test("la conexión valida la sesión, corta la fuente y descarta respuestas tardías", async () => {
  const { connectProject } = await import("../src/view/studio-link.mjs");
  const plan = make(),
    run = randomUUID();
  let csrf = "a".repeat(43),
    source,
    tick;
  const calls = [],
    updates = [];
  const transport = {
    request: async (path, options) => {
      calls.push([path, options]);
      return Response.json(
        path === "/session"
          ? { csrf }
          : path.endsWith("access")
            ? { canEdit: true }
            : path.endsWith("/tasks")
              ? {
                  tasks: [
                    {
                      officeId: plan.id,
                      correlationId: run,
                      state: "review",
                      summary: "Alta",
                      evidence: [],
                    },
                  ],
                }
              : plan,
      );
    },
    schedule: (fn) => {
      tick = fn;
    },
    Source: class {
      constructor(path) {
        this.path = path;
        source = this;
      }
      close() {
        this.closed = true;
      }
    },
  };
  const link = connectProject("web", (data) => updates.push(data), transport);
  await link.ready;
  assert.equal(source.path, "/projects/web/runs/" + run + "/events");
  const data = JSON.stringify(
    plan.agents.map(({ desk, role }) => ({
      desk,
      role,
      state: "review",
      version: 3,
    })),
  );
  source.onmessage({ data });
  assert.equal(updates.at(-1).snapshot[0].state, "review");
  assert.equal(updates.at(-1).plan.id, plan.id);
  const draft = structuredClone(plan);
  draft.agents[0].name = "Claudia";
  await link.save(draft);
  const [, post] = calls.find(([, options]) => options.method === "POST");
  assert.equal(post.headers["X-Office-CSRF"], csrf);
  assert.deepEqual(JSON.parse(post.body), {
    agents: [{ desk: 1, name: "Claudia" }],
  });
  csrf = "b".repeat(43);
  await tick();
  assert.equal(updates.at(-1), null);
  assert.ok(source.closed);
  source.onmessage({ data });
  assert.equal(updates.at(-1), null);
  assert.throws(() => connectProject("../web", () => {}, transport));
});

test("solo el inventario exacto de módulos de vista está disponible para el servidor", async () => {
  const { studioAsset } = await import("../examples/studio-assets.mjs");
  for (const path of [
    "/studio",
    "/office.mjs",
    "/project.mjs",
    "/studio-link.mjs",
    "/editor.mjs",
    "/node_modules/three/build/three.module.js",
  ]) {
    const url = studioAsset(path);
    assert.equal(url.protocol, "file:");
    assert.ok(readFileSync(url).length);
  }
  for (const path of [
    "/",
    "/studio/",
    "/studio?x",
    "/src/product.ts",
    "/../office.mjs",
    "/node_modules/three/package.json",
    "/index.html",
    "/office-run.mjs",
  ])
    assert.equal(studioAsset(path), undefined);
});

function mockPage(t, location, hidden, reduced = false) {
  const plan = make();
  class Element {
    value = "";
    textContent = "";
    hidden = true;
    classList = { add() {}, remove() {}, toggle() {} };
    children = [];
    dataset = {};
    style = {};
    addEventListener() {}
    getContext() {
      return {};
    }
    append(...items) {
      this.children.push(...items);
    }
    add(item) {
      this.children.push(item);
    }
    setAttribute() {}
    querySelector(selector) {
      const field = /^\[data-staffing="(\w+)"\]$/.exec(selector)?.[1];
      if (field) return controls(this)[field] ?? null;
      return new Element();
    }

    focus() {}
    replaceChildren(...children) {
      this.value = children[0]?.value ?? "";
      this.textContent = "";
      this.children = children;
    }
    showModal() {
      this.open = true;
    }
    close() {
      this.open = false;
    }
  }
  const nodes = new Map();
  const get = (id) => {
    if (!nodes.has(id)) nodes.set(id, new Element());
    return nodes.get(id);
  };
  let frame,
    stream,
    saved = plan,
    logout,
    post,
    offline = false;
  const csrf = "c".repeat(43);
  const globals = {
    window: new EventTarget(),
    EventSource: class {
      constructor() {
        stream = this;
      }
      close() {}
    },
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame: (next) => {
      frame = next;
    },
    cancelAnimationFrame: () => {},
    document: Object.assign(new EventTarget(), {
      getElementById: get,
      hidden,
      createElement: () => new Element(),
      createElementNS: () => new Element(),
      querySelectorAll: () => [],
    }),
    history: { replaceState() {} },
    location: { protocol: "https:", hash: "", ...location },
    Option: class {
      constructor(text, value) {
        this.textContent = text;
        this.value = value;
      }
    },
    fetch: async (path, options) => {
      if (path === "/logout") {
        if (offline) throw new Error("NETWORK");
        logout = options.headers["X-Office-CSRF"];
        return new Response(null, { status: 204 });
      }
      if (path === "/login" || path === "/session")
        return Response.json({ csrf });
      if (path.endsWith("access")) return Response.json({ canEdit: true });
      if (path.endsWith("tasks")) return Response.json({ tasks: [] });
      if (options.method === "POST") {
        post = JSON.parse(options.body);
        assert.equal(options.headers["X-Office-CSRF"], csrf);
        if (post.agentTeams || post.agentLimit || saved.agents.length > 5) {
          saved = extended(
            post.agentTeams ?? saved.agentTeams ?? [],
            post.agentLimit ?? saved.agentLimit ?? 12,
            saved,
          );
          for (const row of post.agents ?? [])
            Object.assign(saved.agents[row.desk - 1], row);
          if (post.name) saved.name = post.name;
        } else saved = make(post);
      }
      return Response.json(saved);
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else delete globalThis[name];
    });
  }
  return {
    get,
    plan,
    frame: (now) => frame(now),
    emit: (rows) => stream.onmessage({ data: JSON.stringify(rows) }),
    csrf,
    get logout() {
      return logout;
    },
    get post() {
      return post;
    },
    disconnect() {
      offline = true;
    },
  };
}

async function openEditor(t, location = {}, hidden = false) {
  const { projectUI } = await import("../src/view/project-ui.mjs");
  t.after(() => get("switch-project").onclick());
  const page = mockPage(t, location, hidden);
  const { get } = page;
  let scene;
  const ui = projectUI({
    options: { setProject() {}, close() {}, show() {} },
    clear: () => {
      scene = null;
    },
    apply: (p) => {
      scene = p;
    },
    inspect(desk) {
      ui.details(scene.agents.find((a) => a.desk === desk));
    },
  });
  const submit = () => get("gate-form").onsubmit({ preventDefault() {} });

  page.ui = ui;
  page.submit = submit;
  Object.defineProperty(page, "scene", { get: () => scene });
  return page;
}

test("las etiquetas, la vista previa y el guardado de cinco nombres TXT coinciden, también al descartar o reabrir", async (t) => {
  const editor = await openEditor(t);
  const { get, submit, plan } = editor;
  const pick = get("pick-desk");
  const labels = () => pick.children.map((o) => o.textContent);
  const expected = (team) => team.map((a) => a.title + " · " + a.name);
  const reopen = async () => {
    get("gate-project").value = "web";
    submit();
    await new Promise((resolve) => setImmediate(resolve));
  };
  await reopen();
  pick.value = "3";
  pick.onchange();
  const names = ["Nuria", "Dora", "Erik", "Mía", "Toni"];
  for (const discard of [true, false]) {
    get("txt-file").files = [new File([names.join("\n")], "ejemplo.txt")];
    await get("txt-file").onchange();
    get("name-mode").value = "exclusive";
    get("random-team").onclick();
    get("name-office").value = "Taller de diseño";
    get("name-office").oninput();
    get("preview-edit").onclick();
    const team = editor.scene.agents;
    assert.deepEqual(new Set(team.map((a) => a.name)), new Set(names));
    assert.equal(pick.value, "3");
    assert.equal(get("agent-name").value, team[2].name);
    assert.equal(editor.post, undefined);
    assert.deepEqual(labels(), expected(team));
    if (discard) {
      get("cancel-edit").onclick();
      assert.deepEqual(labels(), expected(plan.agents));
      assert.equal(get("agent-name").value, plan.agents[2].name);
    } else {
      await get("save-edit").onclick();
      assert.deepEqual(editor.post, {
        name: "Taller de diseño",
        agents: team.map(({ desk, name }) => ({ desk, name })),
      });
      assert.deepEqual(labels(), expected(team));
      get("switch-project").onclick();
      await reopen();
      assert.deepEqual(expected(editor.scene.agents), expected(team));
      assert.deepEqual(labels(), expected(team));
    }
  }
});

test("el editor limpia la vista al salir y envía el CSRF de la sesión que se cierra", async (t) => {
  const editor = await openEditor(t);
  const { get, submit, csrf, plan, ui } = editor;
  get("gate-project").value = "..";
  submit();
  assert.ok(get("gate-project").value);
  assert.equal(editor.scene, null);
  get("gate-project").value = "web";
  get("gate-code").value = "ejemplo";
  submit();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(editor.scene, plan);
  assert.equal(get("gate-code").value, "");
  assert.equal(get("profile-editor").hidden, false);
  ui.details({ ...plan.agents[2], agentId: plan.agents[2].id });
  get("edit-desk").onclick();
  assert.equal(get("pick-desk").value, "3");
  get("pick-desk").value = "1";
  get("pick-desk").onchange();
  get("txt-file").files = [new File(["Mar\nMar\nSol"], "nombres.txt")];
  await get("txt-file").onchange();
  assert.match(get("txt-names").textContent, /2 sin repetir/);
  get("name-mode").value = "exclusive";
  get("random-team").onclick();
  assert.match(get("editor-feedback").textContent, /Amplía/);
  get("randomize").onclick();
  assert.ok(["Mar", "Sol"].includes(editor.scene.agents[0].name));
  get("cancel-edit").onclick();
  assert.deepEqual(editor.scene, plan);
  for (const value of [plan.agents[1].name, "Tina"]) {
    get("agent-name").value = value;
    get("agent-name").oninput();
    get("preview-edit").onclick();
    assert.equal(editor.post, undefined);
  }
  assert.equal(editor.scene.agents[0].name, "Tina");
  assert.equal(get("pick-desk").children[0].textContent, "CEO · Tina");
  await get("save-edit").onclick();
  assert.deepEqual(editor.post, { agents: [{ name: "Tina", desk: 1 }] });
  await get("leave-project").onclick();
  assert.equal(editor.scene, null);
  assert.equal(get("agent-name").value, "");
  assert.equal(get("txt-names").textContent, "");
  assert.equal(editor.logout, csrf);
  assert.match(get("gate-feedback").textContent, /Sesión cerrada/);
  assert.equal(get("gate-project").value, "");
  get("gate-project").value = "web";
  submit();
  await new Promise((resolve) => setImmediate(resolve));
  editor.disconnect();
  await get("leave-project").onclick();
  assert.equal(editor.scene, null);
  assert.match(get("gate-feedback").textContent, /No se pudo confirmar/);
});

const flush = () => new Promise((resolve) => setImmediate(resolve));
function visibility(hidden) {
  document.hidden = hidden;
  document.dispatchEvent(new Event("visibilitychange"));
}

test("el fragmento abre el proyecto, la demo local conserva su selección y HTTPS la borra al salir", async (t) => {
  await t.test("enlace inicial", async (t) => {
    const { get, plan } = await openEditor(t, { hash: "#project=web" });
    await flush();
    assert.equal(get("project-gate").open, false);
    assert.equal(get("project-name").textContent, plan.name);
    await get("leave-project").onclick();
    assert.equal(get("gate-project").value, "");
  });
  await t.test("enlace en segundo plano", async (t) => {
    const editor = await openEditor(t, { hash: "#project=web" }, true);
    await flush();
    assert.equal(editor.scene, null);
    visibility(false);
    await flush();
    assert.deepEqual(editor.scene, editor.plan);
  });
  await t.test("ejemplo local", async (t) => {
    const editor = await openEditor(t, {
      protocol: "http:",
      hostname: "127.0.0.1",
    });
    const { get, submit } = editor;
    assert.equal(get("gate-project").value, "portal");
    get("gate-project").value = "web";
    submit();
    await flush();
    visibility(true);
    assert.deepEqual(editor.scene, editor.plan);
    visibility(false);
    get("switch-project").onclick();
    assert.equal(get("gate-project").value, "web");
  });
});

test("el regreso a HTTPS espera acceso vigente, descarta respuestas antiguas y conserva el borrador", async (t) => {
  const timers = new Set();
  t.mock.method(globalThis, "setTimeout", (fn) => {
    timers.add(fn);
    return fn;
  });
  t.mock.method(globalThis, "clearTimeout", (fn) => timers.delete(fn));
  const editor = await openEditor(t);
  const { get, submit } = editor;
  const original = globalThis.fetch;
  const checks = [];
  let token = editor.csrf;
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (path === "/session") return Response.json({ csrf: token });
    if (path.endsWith("/access")) {
      const check = Promise.withResolvers();
      checks.push({ ...check, signal: options.signal });
      return check.promise;
    }
    return original(path, options);
  });
  const allow = (index) =>
    checks[index].resolve(Response.json({ canEdit: true }));
  get("gate-project").value = "web";
  submit();
  await flush();
  allow(0);
  await flush();
  const name = get("agent-name");
  name.value = "Luciana";
  name.oninput();
  get("preview-edit").onclick();
  assert.equal(timers.size, 1);
  visibility(true);
  assert.equal(get("studio").hidden, true);
  assert.equal(editor.scene, null);
  assert.equal(timers.size, 0);
  visibility(false);
  visibility(false);
  await flush();
  assert.equal(checks.length, 2);
  assert.equal(get("studio").hidden, true);
  visibility(true);
  visibility(false);
  await flush();
  assert.ok(checks[1].signal.aborted);
  allow(1);
  await flush();
  assert.equal(get("studio").hidden, true);
  assert.equal(timers.size, 0);
  allow(2);
  await flush();
  assert.equal(get("studio").hidden, false);
  assert.equal(editor.scene.agents[0].name, "Luciana");
  assert.equal(name.value, "Luciana");
  assert.equal(timers.size, 1);
  visibility(true);
  visibility(false);
  await flush();
  token = "b".repeat(43);
  allow(3);
  await flush();
  assert.equal(get("project-gate").open, true);
  assert.equal(get("gate-project").value, "");
  assert.equal(name.value, "");
  assert.equal(editor.scene, null);
  assert.equal(timers.size, 0);
});

test("al volver se conserva lo escrito sin deshacer cambios de otro puesto", async (t) => {
  const editor = await openEditor(t);
  const { get, submit } = editor;
  get("gate-project").value = "web";
  submit();
  await flush();
  get("agent-name").value = "Luciana";
  get("agent-name").oninput();
  get("preview-edit").onclick();
  visibility(true);
  const current = make({
    name: "Nueva sede",
    agents: [{ desk: 2, name: "Mónica" }],
  });
  const original = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (path, options) =>
    path.endsWith("/office") && !options.method
      ? Response.json(current)
      : original(path, options),
  );
  visibility(false);
  await flush();
  assert.equal(get("agent-name").value, "Luciana");
  assert.equal(get("name-office").value, "Nueva sede");
  assert.equal(
    get("pick-desk").children[1].textContent,
    current.agents[1].title + " · Mónica",
  );
  assert.match(get("editor-feedback").textContent, /ha cambiado/);
  assert.equal(editor.post, undefined);
  await get("save-edit").onclick();
  assert.deepEqual(editor.post, { agents: [{ desk: 1, name: "Luciana" }] });
});

test("perder el permiso en segundo plano borra el borrador y no vuelve a pintar la oficina", async (t) => {
  const editor = await openEditor(t);
  const { get, submit } = editor;
  get("gate-project").value = "web";
  submit();
  await flush();
  get("agent-name").value = "Sin guardar";
  get("agent-name").oninput();
  visibility(true);
  const original = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (path, options) =>
    path.endsWith("/access")
      ? Response.json({ canEdit: false })
      : original(path, options),
  );
  visibility(false);
  await flush();
  assert.equal(get("project-gate").open, true);
  assert.equal(get("gate-project").value, "");
  assert.equal(get("agent-name").value, "");
  assert.equal(editor.scene, null);
});

test("un acceso pendiente no abre la oficina desde una pestaña oculta", async (t) => {
  const editor = await openEditor(t);
  const { get, submit } = editor;
  const late = Promise.withResolvers();
  let login;
  t.mock.method(globalThis, "fetch", async (path, options) => {
    login = options.signal;
    return late.promise;
  });
  get("gate-project").value = "web";
  get("gate-code").value = "ejemplo";
  submit();
  visibility(true);
  late.resolve(Response.json({ csrf: editor.csrf }));
  await flush();
  assert.ok(login.aborted);
  assert.equal(get("gate-project").value, "");
  assert.equal(get("project-gate").open, true);
  assert.equal(editor.scene, null);
});

test("cualquier cambio del permiso obliga a reabrir el proyecto sin conservar el borrador", async () => {
  const { connectProject } = await import("../src/view/studio-link.mjs");
  const plan = make();
  for (const initial of [false, true]) {
    let current = initial,
      tick;
    const seen = [];
    const link = connectProject("web", (data) => seen.push(data), {
      request: async (path) =>
        Response.json(
          path === "/session"
            ? { csrf: "x".repeat(43) }
            : path.endsWith("access")
              ? { canEdit: current }
              : path.endsWith("/tasks")
                ? { tasks: [] }
                : plan,
        ),
      schedule: (fn) => {
        tick = fn;
      },
    });
    await link.ready;
    assert.equal(seen.at(-1).canEdit, initial);
    if (!initial) await assert.rejects(link.save(plan));
    current = !initial;
    await tick();
    assert.ok(
      seen.at(-1) === null,
      "La pantalla anterior debe quedar en blanco",
    );
    await assert.rejects(link.save(plan));
  }
});

test("el color de paredes local también se aplica al plano de proyecto", async () => {
  const { projectLayout } = await import("../src/view/project.mjs");
  const project = projectLayout(make());
  const { world } = buildOffice({ ...design({ wall: "#1122ef" }), project });
  let walls = 0;
  world.traverse((node) => {
    if (node.material?.color.getHex() === 0x1122ef) walls++;
  });
  assert.ok(walls > 0);
});

// El doble conserva la identidad del plano base y simula la respuesta de /office.
function extended(teams, limit = 12, initial = make()) {
  const plan = structuredClone(initial);
  plan.agentLimit = limit;
  plan.agentTeams = [...teams];
  for (let i = plan.agents.length - 5; i < teams.length; i++) {
    const leader = teams.indexOf(teams[i]) === i;
    plan.agents.push({
      id: "agent-" + i.toString(16).padStart(24, "0"),
      desk: i + 6,
      roomId: "annex",
      role: leader ? "leader" : "specialist",
      title: (leader ? "Líder · " : "Equipo · ") + teams[i],
      name: "Agente " + (i + 6),
      look: i % 8,
      x: 4 + 8 * (i % 4),
      y: plan.height + 4 + 8 * Math.floor(i / 4),
    });
  }
  return plan;
}

test("un plano v1 conserva sus cinco puestos y sitúa los equipos intercalados en la planta", async () => {
  const { projectLayout, projectStaff, projectActivity } = await import(
    "../src/view/project.mjs"
  );
  const legacy = make();
  delete legacy.agentLimit;
  delete legacy.agentTeams;
  const base = projectLayout(legacy);
  const plan = extended([
    "Web",
    "QA",
    "Web",
    "QA",
    "Web",
    "Web",
    "Dirección creativa",
  ]);
  Object.assign(plan.agents[7], { name: "Luz", look: 7, gender: "woman" });
  const floor = projectLayout(plan);
  assert.deepEqual(floor.seats, base.seats);
  assert.deepEqual(floor.rooms, base.rooms);
  const rows = [{ desk: 8, role: "specialist", state: "running", version: 2 }];
  const staff = projectStaff(plan, rows);
  assert.equal(staff.length, 12);
  assert.deepEqual(
    staff.slice(5).map((a) => a.group),
    [0, 1, 0, 1, 0, 0, 6],
  );
  assert.deepEqual(
    staff.map((a) => a.id),
    [1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 16],
  );
  const chosen = staff[7];
  assert.equal(chosen.name, "Luz");
  assert.equal(chosen.gender, "woman");
  assert.equal(chosen.agentId, plan.agents[7].id);
  assert.equal(chosen.look, 8);
  assert.equal(chosen.state, "running");
  const site = officeLayout(plan.id, plan.agentLimit);
  const animation = projectActivity(site);
  animation.update(staff, true);
  animation.step(0.1);
  for (const agent of staff.slice(5)) {
    const pose = animation.pose(agent.id);
    const seat = seatFor(site, agent);
    assert.deepEqual(
      [pose.x, pose.z, pose.angle, pose.place],
      [seat.x, seat.z, seat.angle, seat.roomId],
    );
  }
  assert.throws(() => projectStaff(plan, [{ ...rows[0], role: "leader" }]));
  const full = extended(Array(95).fill("QA"), 100);
  const people = projectStaff(full, []);
  assert.equal(people[99].desk, 100);
  assert.equal(people[99].id, 104);
  const all = projectActivity(officeLayout(full.id, full.agentLimit));
  all.update(people);
  assert.ok(Number.isFinite(all.pose(104).z));
});

test("el editor rechaza ampliaciones incoherentes, identidades repetidas y reducciones de plantilla", async () => {
  const { projectLayout } = await import("../src/view/project.mjs");
  const plan = extended(["Web", "Web"]);
  assert.doesNotThrow(() => projectLayout(plan));
  for (const bad of [
    { desk: 8 },
    { id: plan.agents[0].id },
    { role: "leader" },
    { title: "Equipo · QA" },
    { roomId: "audit" },
    { x: 1 },
    { y: 0 },
    { look: -1 },
    { gender: "invalid" },
    { name: "" },
  ]) {
    const next = structuredClone(plan);
    Object.assign(next.agents[6], bad);
    assert.throws(() => projectLayout(next));
  }
  for (const bad of [
    { agentLimit: 6 },
    { agentLimit: 101 },
    { agentTeams: ["Web"] },
    { agentTeams: ["Web", "\n"] },
  ])
    assert.throws(() => projectLayout({ ...plan, ...bad }));
  assert.throws(() => projectLayout(extended(["Web"]), plan));
  assert.throws(() => projectLayout(extended(["Web", "QA"]), plan));
  const other = extended(["Web", "Web", "QA"]);
  other.agents[5].id = "agent-" + "a".repeat(24);
  assert.throws(() => projectLayout(other, plan));
});

function controls(host) {
  const fields = {};
  function scan(node) {
    if (node.dataset?.staffing) fields[node.dataset.staffing] = node;
    node.children?.forEach(scan);
  }
  scan(host);
  return fields;
}

test("el panel del proyecto amplía sin publicar el borrador y permite guardar el último puesto", async (t) => {
  const editor = await openEditor(t, { hash: "#project=web" });
  const { get, submit } = editor;
  await flush();
  const panel = () => controls(get("project-staffing"));
  const f = panel();
  assert.ok(f.count);
  assert.match(f.count.textContent, /5 de 12/);
  const name = get("agent-name"),
    pick = get("pick-desk");
  name.value = "Luciana";
  name.oninput();
  f.team.value = "Web";
  f.size.value = "8";
  await f.add.onclick();
  assert.equal(editor.post, undefined);
  f.size.value = "7";
  await f.add.onclick();
  assert.deepEqual(editor.post, { agentTeams: Array(7).fill("Web") });
  assert.equal(editor.scene.agents.length, 12);
  assert.equal(pick.children.length, 12);
  assert.equal(name.value, "Luciana");
  assert.notEqual(editor.scene.agents[0].name, "Luciana");
  assert.equal(panel().count, f.count);
  assert.equal(f.add.disabled, true);
  f.limit.value = "13";
  await f.save.onclick();
  assert.deepEqual(editor.post, { agentLimit: 13 });
  assert.equal(editor.scene.agents.length, 12);
  f.team.value = "QA";
  f.size.value = "1";
  await f.add.onclick();
  assert.match(f.count.textContent, /13 de 13/);
  pick.value = "13";
  pick.onchange();
  name.value = "Luz";
  get("agent-look").value = "6";
  name.oninput();
  get("preview-edit").onclick();
  assert.equal(editor.scene.agents[12].name, "Luz");
  await get("save-edit").onclick();
  assert.deepEqual(editor.post, {
    agents: [
      { desk: 1, name: "Luciana" },
      { desk: 13, name: "Luz", look: 6 },
    ],
  });
  const after = editor.scene;
  get("switch-project").onclick();
  assert.equal(get("project-staffing").children.length, 0);
  get("gate-project").value = "web";
  submit();
  await flush();
  assert.deepEqual(editor.scene, after);
  assert.match(panel().count.textContent, /13 de 13/);
  assert.notEqual(panel().count, f.count);
});

test("la ocupación es visible en solo lectura y los cambios tardíos no reviven el panel", async (t) => {
  const editor = await openEditor(t);
  const { get, submit } = editor;
  let canEdit = true;
  const late = Promise.withResolvers();
  let writes = 0;
  const original = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (path.endsWith("access")) return Response.json({ canEdit });
    if (path.endsWith("/office") && options.method === "POST") {
      writes++;
      return late.promise;
    }
    return original(path, options);
  });
  get("gate-project").value = "web";
  submit();
  await flush();
  const f = controls(get("project-staffing"));
  assert.ok(f.add);
  const pending = f.add.onclick();
  await flush();
  await get("save-edit").onclick();
  assert.equal(writes, 1);
  visibility(true);
  canEdit = false;
  visibility(false);
  await flush();
  late.resolve(Response.json(extended(["QA"])));
  await pending;
  assert.equal(editor.scene, null);
  assert.equal(get("project-staffing").children.length, 0);
  get("gate-project").value = "web";
  submit();
  await flush();
  assert.match(get("project-occupancy").textContent, /5 de 12/);
  assert.equal(get("project-staffing").children.length, 0);
  await f.add.onclick();
  assert.equal(writes, 1);
});

test("el sondeo conserva los nombres pendientes al ampliar y rechaza el retroceso", async (t) => {
  let refresh;
  t.mock.method(globalThis, "setTimeout", (fn) => {
    refresh = fn;
  });
  const editor = await openEditor(t);
  const { get, submit } = editor;
  const original = globalThis.fetch;
  let current = make();
  t.mock.method(globalThis, "fetch", async (path, options) =>
    path.endsWith("/office") ? Response.json(current) : original(path, options),
  );
  get("gate-project").value = "web";
  submit();
  await flush();
  const before = controls(get("project-staffing"));
  get("agent-name").value = "Mora";
  get("agent-name").oninput();
  current = extended(["Datos"]);
  await refresh();
  assert.equal(get("agent-name").value, "Mora");
  assert.equal(get("pick-desk").children.length, 6);
  assert.notEqual(controls(get("project-staffing")).add, before.add);
  current = make();
  await refresh();
  assert.equal(editor.scene, null);
  assert.equal(get("project-staffing").children.length, 0);
});

async function openDay(t, storage, location = {}, { reduced, ...motion } = {}) {
  const { studio } = await import("../src/view/studio.mjs");
  if (location.pathname === "/studio")
    t.after(() => get("switch-project").onclick());
  const { get, frame, emit } = mockPage(
    t,
    { protocol: "http:", hostname: "127.0.0.1", ...location },
    false,
    reduced,
  );
  window.localStorage = storage;
  let selected,
    current,
    view,
    choose,
    tasks = [];
  await studio(
    { online: () => true, snapshot: () => tasks },
    { draft: "Borrador", running: "En curso", review: "En revisión" },
    {
      ...motion,
      mountAudio: () => ({ update() {}, dispose() {} }),
      stage: (_canvas, _speeches, pick) => ({
        configure(options) {
          choose = pick;
          view = options;
        },
        location(room, person) {
          current = room;
          selected = person;
        },
        draw() {
          return [];
        },
        invalidate() {},
      }),
    },
  );
  return {
    get,
    frame,
    emit,
    get current() {
      return current;
    },
    pick: (id) => choose({ id }),
    label: (i) => get("members").children[i].children[1].textContent,
    detail: (i) =>
      get("members").children[i].children[1].children[0].textContent,
    get view() {
      return view;
    },
    panel: () => controls(get("floor-staffing")),
    get staff() {
      return view.staff;
    },
    get selected() {
      return selected;
    },
    pose: (person) => view.sample(person, 0),
    switchTasks(rows) {
      tasks = rows;
      get("to-project").onclick();
      get("back").onclick();
    },
  };
}

test("la jornada conserva altas independientes por planta y separa el recorrido de los encargos", async (t) => {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  await t.test("planta, visita y regreso", async (t) => {
    const day = await openDay(t, storage);
    const { get, panel } = day;
    const main = panel();
    assert.ok(main.count);
    assert.match(main.count.textContent, /8 de 12/);
    main.team.value = "Web";
    main.size.value = "4";
    await main.add.onclick();
    assert.equal(day.staff.length, 12);
    const agent = day.staff[8];
    assert.equal(agent.desk, 9);
    assert.equal(agent.id, 10);
    assert.match(day.detail(8), /Web/);
    assert.ok(Number.isFinite(day.pose(agent).x));
    get("members").children[8].onclick();
    assert.equal(day.selected, agent);
    get("add-floor").onclick();
    assert.equal(day.selected, null);
    assert.equal(day.staff.length, 8);
    assert.equal(day.staff[0].id, 9);
    const upper = panel();
    assert.match(upper.count.textContent, /8 de 12/);
    upper.limit.value = "14";
    await upper.save.onclick();
    upper.team.value = "Datos";
    upper.size.value = "5";
    await upper.add.onclick();
    assert.equal(day.staff.length, 13);
    assert.match(day.detail(8), /Datos/);
    assert.equal(new Set(day.staff.map((a) => a.id)).size, 13);
    get("members").children[8].onclick();
    get("floors").children[0].onclick();
    assert.equal(day.selected, null);
    assert.equal(day.staff.length, 12);
    assert.match(day.detail(8), /Web/);
    get("destination").value = "1";
    get("delegate").onclick();
    assert.equal(day.staff.filter((a) => a.id === 9).length, 1);
    get("skip-visit").onclick();
    assert.equal(day.staff.length, 12);
    day.switchTasks([{ desk: 1, role: "ceo", state: "running", version: 1 }]);
    assert.equal(day.staff.length, 1);
    assert.equal(panel().count, undefined);
    day.switchTasks([]);
    assert.equal(day.staff.length, 12);
    assert.match(panel().count.textContent, /12 de 12/);
    assert.match(day.detail(8), /Web/);
  });
  await t.test("recarga", async (t) => {
    const day = await openDay(t, storage);
    assert.match(day.panel().count.textContent, /12 de 12/);
    day.get("floors").children[1].onclick();
    assert.match(day.panel().count.textContent, /13 de 14/);
    assert.match(day.detail(8), /Datos/);
    const payload = [...data.values()]
      .map((item) => JSON.parse(item))
      .filter((v) => v.agentTeams);
    assert.equal(payload.length, 2);
    for (const settings of payload)
      assert.deepEqual(Object.keys(settings).sort(), [
        "agentLimit",
        "agentTeams",
      ]);
  });
  await t.test("almacenamiento bloqueado y ajustes dañados", async (t) => {
    const day = await openDay(t, {
      getItem: () => JSON.stringify({ agentLimit: 2 }),
      setItem() {
        throw Error("blocked");
      },
    });
    assert.equal(day.staff.length, 8);
    await day.panel().add.onclick();
    assert.equal(day.staff.length, 11);
    assert.match(day.get("settings-status").textContent, /pestaña/);
  });
});

test("el panel solo aparece en la jornada y el HTML carga los controles compartidos", async (t) => {
  const page = readFileSync(
    new URL("../src/view/index.html", import.meta.url),
    "utf8",
  );
  for (const id of ["floor-staffing", "project-staffing", "project-occupancy"])
    assert.ok(page.includes('id="' + id + '"'));
  assert.match(
    page,
    /<p id="floor-team-status" role="status"><\/p>\s*<div id="floor-staffing"/,
  );
  assert.ok(page.includes('href="staffing.css"'));
  for (const hash of ["#local", "#project=web&run=invalid"])
    await t.test(hash, async (t) => {
      const day = await openDay(t, undefined, { hash });
      assert.equal(day.panel().count, undefined);
    });
});

test("los puestos adicionales solo muestran el estado y la versión de su propia publicación", async () => {
  const { projectStaff, projectActivity } = await import(
    "../src/view/project.mjs"
  );
  const plan = extended(["Web", "Web"]);
  const idle = projectStaff(plan, []);
  for (const p of idle) {
    assert.equal(p.state, undefined);
    assert.equal(p.version, undefined);
  }
  const row = { desk: 7, role: "specialist", state: "running", version: 42 };
  const partial = projectStaff(plan, [row]);
  assert.equal(partial[5].state, undefined);
  assert.equal(partial[6].state, "running");
  assert.equal(partial[6].version, 42);
  const scene = projectActivity(officeLayout(plan.id, plan.agentLimit));
  scene.update(idle);
  scene.update(partial);
  assert.equal(scene.pose(partial[6].id).action, "type");
});

test("un nombre automático ya usado no bloquea cambios de aspecto ni admite nuevas colisiones", async () => {
  const { changeSet } = await import("../src/view/editor.mjs");
  const plan = extended(["Web"]);
  plan.agents[0].name = "Agente 6";
  const draft = structuredClone(plan);
  draft.agents[5].look = 6;
  assert.deepEqual(changeSet(plan, draft), { agents: [{ desk: 6, look: 6 }] });
  draft.agents[1].name = "agente 6";
  assert.throws(() => changeSet(plan, draft), /distinto/);
  draft.agents[1].name = plan.agents[1].name;
  draft.agents[0].name = plan.agents[2].name;
  assert.throws(() => changeSet(plan, draft), /distinto/);
  draft.agents[0].name = "Destino";
  assert.deepEqual(changeSet(plan, draft), {
    agents: [
      { desk: 1, name: "Destino" },
      { desk: 6, look: 6 },
    ],
  });
});

test("dos pestañas conservan las altas de la misma planta al guardar un límite obsoleto", async (t) => {
  const data = new Map();
  const storage = {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  };
  const b = await openDay(t, storage);
  b.get("add-floor").onclick();
  b.panel().team.value = "Datos";
  b.panel().size.value = "2";
  await b.panel().add.onclick();
  b.get("floors").children[0].onclick();
  const stale = b.panel();
  assert.match(stale.count.textContent, /8 de 12/);
  await t.test("otra pestaña amplía la principal", async (other) => {
    const a = await openDay(other, storage);
    a.panel().team.value = "Web";
    a.panel().size.value = "1";
    await a.panel().add.onclick();
    assert.match(a.detail(8), /Web/);
  });
  const persisted = new Map(data);
  stale.limit.value = "14";
  stale.team.value = "Soporte";
  stale.size.value = "2";
  await stale.save.onclick();
  assert.deepEqual(data, persisted);
  assert.match(b.get("floor-team-status").textContent, /otra pestaña/);
  assert.match(b.detail(8), /Web/);
  assert.match(b.panel().count.textContent, /9 de 12/);
  assert.notEqual(b.panel().save, stale.save);
  await stale.add.onclick();
  assert.deepEqual(data, persisted);
  assert.equal(b.panel().limit.value, "14");
  if (b.panel().layout)
    assert.match(
      b.panel().layout.textContent,
      /Al guardar · 14 puestos · 3 salas/,
    );
  assert.equal(b.panel().team.value, "Soporte");
  assert.equal(b.panel().size.value, "2");
  await b.panel().save.onclick();
  assert.match(b.panel().count.textContent, /9 de 14/);
  assert.equal(b.get("floor-team-status").textContent, "");
  await t.test(
    "la recarga conserva cada equipo en su planta",
    async (other) => {
      const current = await openDay(other, storage);
      assert.match(current.detail(8), /Web/);
      assert.match(current.panel().count.textContent, /9 de 14/);
      current.get("floors").children[1].onclick();
      assert.match(current.detail(8), /Datos/);
      assert.match(current.panel().count.textContent, /10 de 12/);
    },
  );
});

function queuedStaffing() {
  const values = new Map(),
    queue = [],
    access = [];
  let held;
  const locks = {
    request(key, callback) {
      const gate = Promise.withResolvers();
      queue.push({ key, release: gate.resolve });
      return gate.promise.then(() => {
        held = key;
        try {
          return callback();
        } finally {
          held = undefined;
        }
      });
    },
  };
  const storage = {
    getItem(key) {
      if (key.startsWith("office.staffing.")) access.push(["read", key, held]);
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      if (key.startsWith("office.staffing.")) access.push(["write", key, held]);
      values.set(key, value);
    },
  };
  return { values, storage, queue, access, locks };
}

test("dos altas simultáneas comparan y guardan dentro del bloqueo de su planta", async (t) => {
  const { storage, values, locks, queue, access } = queuedStaffing();
  const key = "office.staffing.v1/example/0";
  const b = await openDay(t, storage);
  window.navigator = { locks };
  b.panel().team.value = "Datos";
  b.panel().size.value = "2";
  let waiting;
  await t.test(
    "ambas solicitudes esperan antes de leer y escribir",
    async (other) => {
      const a = await openDay(other, storage);
      window.navigator = { locks };
      a.panel().team.value = "Web";
      a.panel().size.value = "1";
      access.length = 0;
      const first = a.panel().add.onclick();
      waiting = b.panel().add.onclick();
      assert.deepEqual(
        queue.map((job) => job.key),
        [key, key],
      );
      assert.deepEqual(access, []);
      queue.shift().release();
      await first;
      assert.deepEqual(access, [
        ["read", key, key],
        ["write", key, key],
      ]);
      assert.match(a.detail(8), /Web/);
    },
  );
  const persisted = values.get(key);
  assert.equal(queue.length, 1);
  queue.shift().release();
  await waiting;
  assert.equal(values.get(key), persisted);
  assert.ok(access.slice(2).length > 0);
  assert.ok(
    access
      .slice(2)
      .every(([op, k, held]) => op === "read" && k === key && held === key),
  );
  assert.match(b.detail(8), /Web/);
  assert.match(b.get("floor-team-status").textContent, /otra pestaña/);
  assert.equal(b.panel().team.value, "Datos");
  assert.equal(b.panel().size.value, "2");
  const retry = b.panel().add.onclick();
  queue.shift().release();
  await retry;
  assert.deepEqual(JSON.parse(values.get(key)).agentTeams, [
    "Web",
    "Datos",
    "Datos",
  ]);
});

test("un bloqueo pendiente se descarta al cambiar de planta o desmontar el panel", async (t) => {
  const { storage, values, locks, queue, access } = queuedStaffing();
  const day = await openDay(t, storage);
  window.navigator = { locks };
  const main = "office.staffing.v1/example/0";
  const upper = "office.staffing.v1/example/1";
  day.panel().limit.value = "14";
  const old = day.panel().save.onclick();
  day.get("add-floor").onclick();
  const other = day.panel().add.onclick();
  assert.deepEqual(
    queue.map((job) => job.key),
    [main, upper],
  );
  queue[1].release();
  await other;
  assert.equal(JSON.parse(values.get(upper)).agentTeams.length, 3);
  day.get("floors").children[0].onclick();
  access.length = 0;
  queue[0].release();
  await old;
  assert.deepEqual(access, []);
  assert.equal(values.has(main), false);
  assert.match(day.panel().count.textContent, /8 de 12/);
  const hidden = day.panel().add.onclick();
  day.switchTasks([{ desk: 1, role: "ceo", state: "running", version: 1 }]);
  assert.equal(day.panel().add, undefined);
  queue[2].release();
  await hidden;
  assert.deepEqual(access, []);
  assert.equal(values.has(main), false);
  assert.equal(day.staff.length, 1);
});

test("un bloqueo rechazado conserva el borrador y no escribe por la vía alternativa", async (t) => {
  const { storage, values, access } = queuedStaffing();
  const day = await openDay(t, storage);
  window.navigator = {
    locks: {
      request: async () => {
        throw Error("blocked");
      },
    },
  };
  const draft = day.panel();
  draft.team.value = "Datos";
  draft.size.value = "1";
  access.length = 0;
  await draft.add.onclick();
  assert.deepEqual(access, []);
  assert.equal(values.size, 0);
  assert.equal(draft.team.value, "Datos");
  assert.equal(draft.size.value, "1");
  assert.match(draft.status.textContent, /No se pudo/);
  assert.equal(draft.add.disabled, false);
});

function checkStudio(scene, site, actors) {
  assert.deepEqual(scene.view.site, site);
  assert.equal(scene.staff.length, actors);
  assert.deepEqual(
    scene.get("rooms").children.map((button) => button.dataset.room),
    roomViews(site).map((r) => r.id),
  );
  for (const person of scene.staff)
    if (person.id !== 9 || scene.view.upper)
      assert.ok(seatFor(site, person, scene.view.upper));
}

test("el editor usa la semilla del plano y conserva la selección al ampliar y personalizar", async (t) => {
  const scene = await openDay(t, undefined, {
    pathname: "/studio",
    protocol: "https:",
    hash: "#project=web",
  });
  await flush();
  const { get } = scene;
  const panel = controls(get("project-staffing"));
  const id = make().id;
  checkStudio(scene, officeLayout(id), 5);
  panel.limit.value = "5";
  await panel.save.onclick();
  checkStudio(scene, officeLayout(id, 5), 5);
  panel.limit.value = "100";
  await panel.save.onclick();
  const site = officeLayout(id, 100);
  checkStudio(scene, site, 5);
  const last = get("rooms").children.at(-1);
  last.onclick();
  assert.deepEqual(scene.current, site.rooms.at(-1));
  panel.team.value = "Web";
  panel.size.value = "2";
  await panel.add.onclick();
  checkStudio(scene, site, 7);
  assert.equal(scene.current.id, last.dataset.room);
  get("members").children[6].onclick();
  get("edit-desk").onclick();
  get("agent-name").value = "Luz";
  get("agent-name").oninput();
  get("preview-edit").onclick();
  assert.equal(scene.selected.desk, 7);
  assert.match(scene.get("who").textContent, /^Luz ·/);
  checkStudio(scene, site, 7);
  assert.equal(scene.pose(scene.selected).x, site.seats[6].x);
  get("switch-project").onclick();
  assert.equal(scene.staff.length, 0);
  assert.notDeepEqual(scene.view.site, site);
});

test("jornada y visitas comparten plantas estables con distintas distribuciones", async (t) => {
  const { day } = await import("../src/view/day.mjs");
  const { visit } = await import("../src/view/visit.mjs");
  const motion = { day: t.mock.fn(day), visit: t.mock.fn(visit) };
  const scene = await openDay(t, undefined, {}, motion);
  const { get, panel } = scene;
  checkStudio(scene, officeLayout("example"), 8);
  panel().limit.value = "100";
  await panel().save.onclick();
  const main = officeLayout("example", 100);
  checkStudio(scene, main, 8);
  assert.deepEqual(motion.day.mock.calls.at(-1).arguments[1], main);
  panel().team.value = "Web";
  panel().size.value = "2";
  await panel().add.onclick();
  checkStudio(scene, main, 10);
  const extra = scene.staff.at(-1);
  assert.equal(scene.pose(extra).x, seatFor(main, extra).x);
  get("add-floor").onclick();
  checkStudio(scene, officeLayout("example", 12, 1), 8);
  panel().limit.value = "14";
  await panel().save.onclick();
  const upper = officeLayout("example", 14, 1);
  checkStudio(scene, upper, 8);
  assert.equal(scene.pose(scene.staff[0]).x, upper.seats[0].x);
  panel().team.value = "QA";
  panel().size.value = "1";
  await panel().add.onclick();
  checkStudio(scene, upper, 9);
  get("floors").children[0].onclick();
  checkStudio(scene, main, 10);
  get("destination").value = "1";
  get("delegate").onclick();
  assert.deepEqual(motion.visit.mock.calls[0].arguments[2], { main, upper });
  checkStudio(scene, upper, 9);
  let now = 0;
  function travelUntil(done) {
    while (!done() && now < 90000) scene.frame((now += 100));
    assert.ok(done());
  }
  travelUntil(() => !scene.view.upper);
  checkStudio(scene, main, 11);
  assert.equal(scene.staff.filter((p) => p.id === 9).length, 1);
  travelUntil(() => scene.view.upper);
  checkStudio(scene, upper, 9);
  travelUntil(() => get("journey").hidden);
  checkStudio(scene, main, 10);
});

test("el movimiento reducido inicia la visita en dirección y conserva las salas al volver", async (t) => {
  const scene = await openDay(t, undefined, {}, { reduced: true });
  const { get } = scene;
  get("add-floor").onclick();
  get("destination").value = "1";
  get("delegate").onclick();
  checkStudio(scene, officeLayout("example"), 9);
  get("skip-visit").onclick();
  checkStudio(scene, officeLayout("example", 12, 1), 8);
  get("next-scene").onclick();
  assert.ok(scene.view.site.rooms.some((r) => r.id === scene.current.id));
});

test("los eventos dispersos se sientan sin cambiar sus ids ni heredar el aforo de la jornada", async (t) => {
  const { activity, cast } = await import("../src/view/activity.mjs");
  const motion = { activity: t.mock.fn(activity) };
  const scene = await openDay(t, undefined, {}, motion);
  scene.panel().limit.value = "25";
  await scene.panel().save.onclick();
  const entries = Array.from({ length: 105 }, (_, i) => ({
    desk: 20 + i,
    role: i ? "specialist" : "ceo",
    state: "running",
    version: 1,
  }));
  const rows = entries.slice(0, 3);
  scene.switchTasks(rows);
  checkStudio(scene, officeLayout("example"), 3);
  assert.deepEqual(
    scene.staff.map((a) => a.id),
    cast(rows).map((a) => a.id),
  );
  assert.equal(scene.label(0), "Vera");
  assert.equal(new Set(scene.staff.map((p) => p.desk)).size, 3);
  assert.equal(scene.staff[0].desk, 1);
  assert.deepEqual(
    motion.activity.mock.calls.at(-1).arguments[1],
    scene.view.site,
  );
  scene.get("members").children[2].onclick();
  const chosen = scene.selected.id;
  scene.switchTasks(entries.slice(0, 16));
  checkStudio(scene, officeLayout("example", 16), 16);
  assert.equal(scene.selected.id, chosen);
  scene.switchTasks(entries);
  checkStudio(scene, officeLayout("example", 100), 100);
  assert.equal(scene.get("members").children.length, 105);
  assert.match(scene.get("members-overflow").textContent, /100/);
  assert.match(scene.get("members").children.at(-1).textContent, /124/);
  assert.equal(new Set(scene.staff.map((p) => p.desk)).size, 100);
  scene.switchTasks([]);
  checkStudio(scene, officeLayout("example", 25), 8);
  assert.equal(scene.get("members-overflow").textContent, "");
});

test("los recorridos de proyecto unen bandas por el pasillo y asignan seis personas por reunión", async () => {
  const { projectActivity, projectStaff } = await import(
    "../src/view/project.mjs"
  );
  const plan = extended(Array(95).fill("Web"), 100);
  const site = officeLayout(plan.id, 100);
  const staff = projectStaff(plan, []);
  const scene = projectActivity(site);
  scene.update(staff, true);
  for (const p of staff) {
    const { x, z, angle, roomId } = seatFor(site, p);
    const pose = scene.pose(p.id);
    assert.deepEqual(
      [pose.x, pose.z, pose.angle, pose.place],
      [x, z, angle, roomId],
    );
  }
  const meetings = site.rooms.filter((r) => r.kind === "meeting");
  const traveler = staff.find((p) => {
    const room = site.rooms.find((r) => r.id === seatFor(site, p).roomId);
    return (
      room.aisle !==
      meetings.find((m) => m.number === Math.ceil(p.desk / 6)).aisle
    );
  });
  scene.update(staff.map((p) => ({ ...p, state: "planned" })));
  let usedLane = false;
  for (let i = 0; i < 1200; i++) {
    scene.step(0.1);
    const pose = scene.pose(traveler.id);
    if (pose.action !== "walk") break;
    if (Math.abs(pose.x - site.lane) < 0.01) usedLane = true;
    assert.ok(
      pose.x >= site.left &&
        pose.x <= site.right &&
        pose.z >= site.back &&
        pose.z <= site.front,
    );
  }
  assert.ok(usedLane);
  scene.step(180);
  const positions = new Set();
  for (const p of staff) {
    const pose = scene.pose(p.id);
    assert.equal(
      pose.place,
      meetings.find((r) => r.number === Math.ceil(p.desk / 6)).id,
    );
    assert.equal(pose.action, "talk");
    positions.add([pose.x, pose.z].join(","));
  }
  assert.equal(positions.size, 100);
  scene.update(
    staff.map((p) => ({ ...p, state: "running" })),
    true,
  );
  assert.equal(scene.pose(traveler.id).action, "type");
  assert.equal(scene.pose(traveler.id).x, seatFor(site, traveler).x);
});

for (const size of [5, 12, 99])
  test(
    "la llamada a RRHH conserva los " +
      size +
      " puestos, sus equipos y la planta",
    async (t) => {
      const scene = await openDay(t, undefined, {
        protocol: "https:",
        hash: "#project=web&run=" + randomUUID(),
      });
      const staff = Array.from({ length: size }, (_, i) => ({
        desk: i ? i + 2 : 1,
        role:
          ["ceo", "leader", "specialist", "specialist", "auditor"][i] ??
          "specialist",
        state: "running",
        version: 1,
      }));
      const hr = { desk: 2, role: "hr", state: "draft", version: 1 };
      scene.emit([...staff, hr]);
      const site = scene.view.site;
      assert.equal(site.limit, Math.max(12, size));
      assert.equal(scene.staff.length, size + 1);
      const resident = scene.staff.find((p) => p.role === "hr");
      assert.equal(scene.pose(resident).place, "hr");
      assert.equal(
        scene.staff.filter((p) => p.role === "specialist" && p.room === "sun")
          .length,
        2,
      );
      const ordinary = scene.staff.filter((p) => p.role !== "hr");
      assert.equal(new Set(ordinary.map((p) => p.desk)).size, size);
      assert.equal(Number(scene.get("count").textContent), size + 1);
      scene.emit([...staff, { ...hr, state: "cancelling", version: 2 }]);
      assert.equal(scene.pose(resident).place, "hr");
      scene.emit([...staff, { ...hr, state: "cancelled", version: 3 }]);
      assert.equal(scene.view.site, site);
      assert.equal(Number(scene.get("count").textContent), size);
      assert.deepEqual(scene.staff, ordinary);
    },
  );

test("RRHH permanece en su despacho y solo los encargos abiertos suman una persona en directo", async (t) => {
  const scene = await openDay(t, undefined, {
    protocol: "https:",
    hash: "#project=web&run=" + randomUUID(),
  });
  const { get } = scene;
  const ceo = { desk: 1, role: "ceo", state: "running", version: 1 };
  const first = { desk: 82, role: "hr", state: "running", version: 1 };
  const second = { desk: 98, role: "hr", state: "review", version: 2 };
  scene.emit([ceo, first, second]);
  assert.equal(scene.staff.filter((p) => p.role === "hr").length, 1);
  assert.equal(Number(get("count").textContent), 2);
  assert.match(get("hr-presence").textContent, /2 solicitudes/);
  const hr = () => scene.staff.find((p) => p.role === "hr");
  assert.equal(scene.pose(hr()).place, "hr");
  const site = scene.view.site;
  scene.emit([ceo, { ...first, state: "cancelled", version: 2 }, second]);
  assert.equal(scene.label(1), "Puesto 98");
  assert.equal(scene.pose(hr()).place, "hr");
  assert.equal(Number(get("count").textContent), 2);
  scene.emit([
    ceo,
    { ...second, state: "accepted", version: 3 },
    { ...first, state: "cancelled", version: 2 },
  ]);
  assert.equal(hr(), undefined);
  assert.equal(Number(get("count").textContent), 1);
  assert.match(get("hr-presence").textContent, /En espera/);
  assert.equal(scene.view.site, site);
  assert.ok(get("rooms").children.some((r) => r.dataset.room === "hr"));
});

test("una sesión de eventos actualiza el puesto publicado aunque se represente en otra plaza", async (t) => {
  const scene = await openDay(t, undefined, {
    protocol: "https:",
    hash: "#project=web&run=" + randomUUID(),
  });
  const first = { desk: 90, role: "hr", state: "running", version: 1 };
  const second = { desk: 99, role: "specialist", state: "running", version: 1 };
  scene.emit([first, second]);
  checkStudio(scene, officeLayout("web"), 2);
  assert.equal(scene.label(0), "Puesto 90");
  scene.get("members").children[0].onclick();
  const id = scene.selected.id;
  scene.emit([{ ...first, version: 2, state: "review" }, second]);
  assert.equal(scene.selected.id, id);
  assert.equal(scene.get("task").textContent, "En revisión");
  scene.emit([
    { desk: 1, role: "ceo", state: "running", version: 1 },
    { ...first, version: 2, state: "review" },
    second,
  ]);
  assert.equal(scene.selected.id, id);
  assert.match(scene.get("who").textContent, /^Puesto 90 ·/);
  assert.equal(scene.get("task").textContent, "En revisión");
  checkStudio(scene, officeLayout("web"), 3);
});

test("la tarjeta al SubCEO sale de la pose actual de Dirección en la planta visitada", async (t) => {
  const scene = await openDay(
    t,
    undefined,
    {},
    {
      reduced: true,
      day: (_style, site) => (person) => {
        const seat = seatFor(site, person);
        // El origen debe seguir a la persona, incluso cuando se separa de la silla.
        return {
          x: seat.x + 0.25,
          z: seat.z + 0.35,
          place: seat.roomId,
          action: "talk",
        };
      },
    },
  );
  const { get } = scene;
  get("add-floor").onclick();
  get("destination").value = "1";
  get("delegate").onclick();
  assert.equal(scene.view.upper, false);
  assert.notEqual(scene.view.site.seats[0].x, -7.6);
  const poses = new Map(scene.staff.map((p) => [p.id, scene.pose(p)]));
  const [card] = scene.view.cards();
  assert.equal(card.to, 9);
  assert.ok(card.progress > 0 && card.progress < 1);
  assert.deepEqual(card.sender ?? poses.get(card.from), poses.get(1));
  assert.deepEqual(card.recipient ?? poses.get(card.to), poses.get(9));
  get("skip-visit").onclick();
  assert.ok(!scene.view.cards()?.some((item) => item.to === 9));
});

test("una visita sin evento de dirección no introduce a un CEO ficticio en el listado", async (t) => {
  const scene = await openDay(t, undefined, {}, { reduced: true });
  const { get } = scene;
  get("add-floor").onclick();
  get("floors").children[0].onclick();
  scene.switchTasks([{ desk: 31, role: "hr", state: "running", version: 1 }]);
  get("destination").value = "1";
  get("delegate").onclick();
  assert.equal(scene.view.upper, false);
  assert.deepEqual(
    scene.staff.map((p) => p.role),
    ["hr", "ceo"],
  );
  assert.equal(scene.staff.at(-1).id, 9);
  assert.ok(scene.pose(scene.staff.at(-1)).card > 0);
  assert.equal(
    scene.view.cards().some((card) => card.to === 9),
    false,
  );
  get("skip-visit").onclick();
  assert.equal(scene.staff.length, 1);
});

test("el editor de cinco plazas no inicia recorridos de la jornada de ocho", async (t) => {
  const { day } = await import("../src/view/day.mjs");
  const motion = { day: t.mock.fn(day) };
  const scene = await openDay(
    t,
    undefined,
    { pathname: "/studio", protocol: "https:", hash: "#project=web" },
    motion,
  );
  await flush();
  const panel = controls(scene.get("project-staffing"));
  panel.limit.value = "5";
  await panel.save.onclick();
  assert.equal(scene.view.site.limit, 5);
  assert.equal(motion.day.mock.callCount(), 0);
});

test("dos salas de la misma banda se conectan directamente por su pasillo", async () => {
  const { projectActivity, projectStaff } = await import(
    "../src/view/project.mjs"
  );
  const plan = make();
  const site = officeLayout(plan.id);
  const scene = projectActivity(site);
  const staff = projectStaff(plan, []);
  scene.update(staff, true);
  scene.update(staff.map((p) => ({ ...p, state: "planned" })));
  let maxX = -Infinity;
  for (let i = 0; i < 500; i++) {
    scene.step(0.1);
    const pose = scene.pose(1);
    maxX = Math.max(maxX, pose.x);
    if (pose.action !== "walk") break;
  }
  assert.equal(scene.pose(1).place, "sun");
  assert.ok(maxX < site.lane - 0.5);
});

function visualOnly(avatar) {
  const visual = ["id", "desk", "look", "color", "group", "role", "room"];
  if (Object.hasOwn(avatar, "room"))
    assert.ok(avatar.room === "sun" || avatar.room === "moon");
  assert.ok(Number.isInteger(avatar.id));
  assert.deepEqual(
    Object.keys(avatar).filter((key) => !visual.includes(key)),
    [],
  );
}

test("las sillas conservan los grupos Sol y Luna sin exponer texto libre de sala", async (t) => {
  const { staff } = await import("../src/view/day.mjs");
  const original = staff[4];
  try {
    staff[4] = { ...original, room: "Sala de prueba" };
    const scene = await openDay(
      t,
      undefined,
      {},
      {
        day: () => () => ({ place: "desks", action: "stand" }),
      },
    );
    scene.staff.forEach(visualOnly);
    assert.deepEqual(
      scene.staff.filter((p) => p.room === "sun").map((p) => p.id),
      [2, 3, 4],
    );
    assert.deepEqual(
      scene.staff.filter((p) => p.room === "moon").map((p) => p.id),
      [6, 7, 8],
    );
    assert.equal(Object.hasOwn(scene.staff[0], "room"), false);
    assert.equal(Object.hasOwn(scene.staff[4], "room"), false);
    scene.pick(7);
    visualOnly(scene.selected);
    assert.equal(scene.selected.room, "moon");
    scene.get("add-floor").onclick();
    assert.equal(scene.staff[1].room, "sun");
    assert.equal(scene.staff[5].room, "moon");
    assert.equal(Object.hasOwn(scene.staff[4], "room"), false);
  } finally {
    staff[4] = original;
  }
});

test("el motor recibe avatares visuales y la interfaz resuelve al equipo local por id", async (t) => {
  const scene = await openDay(t);
  scene.panel().team.value = "Soporte";
  scene.panel().size.value = "1";
  await scene.panel().add.onclick();
  scene.staff.forEach(visualOnly);
  const old = scene.view;
  const person = scene.staff[8];
  scene.pick(person.id);
  assert.equal(scene.selected, person);
  visualOnly(scene.selected);
  assert.match(scene.get("who").textContent, /Agente 9 · Líder · Soporte/);
  assert.equal(scene.pose(person).x, seatFor(scene.view.site, person).x);
  scene.get("add-floor").onclick();
  assert.equal(old.sample(person, 0), null);
  assert.deepEqual(old.cards(), []);
  scene.get("floors").children[0].onclick();
  scene.switchTasks([{ desk: 95, role: "hr", state: "running", version: 1 }]);
  scene.staff.forEach(visualOnly);
  scene.pick(scene.staff[0].id);
  visualOnly(scene.selected);
  assert.equal(scene.get("who").textContent, scene.label(0) + " · RRHH");
  assert.equal(scene.get("task").textContent, "En curso");
});

test("seleccionar el avatar de un proyecto conserva nombre, edición y aspecto dentro de Studio", async (t) => {
  const scene = await openDay(t, undefined, {
    protocol: "https:",
    pathname: "/studio",
    hash: "#project=web",
  });
  await flush();
  const { get } = scene;
  const f = controls(get("project-staffing"));
  f.team.value = "Datos";
  f.size.value = "1";
  await f.add.onclick();
  scene.staff.forEach(visualOnly);
  scene.pick(scene.staff[5].id);
  get("edit-desk").onclick();
  assert.equal(get("pick-desk").value, "6");
  get("agent-name").value = "Luz";
  get("agent-look").value = "6";
  get("agent-name").oninput();
  get("preview-edit").onclick();
  scene.staff.forEach(visualOnly);
  visualOnly(scene.selected);
  assert.equal(scene.selected.look, 7);
  assert.equal(scene.selected, scene.staff[5]);
  assert.match(get("who").textContent, /Luz · Líder · Datos/);
  get("members").children[0].onclick();
  visualOnly(scene.selected);
  assert.equal(scene.selected, scene.staff[0]);
});

test("la jornada sin WebGL mantiene la plantilla, el acceso a Portal y el audio inactivo", async (t) => {
  const { studio } = await import("../src/view/studio.mjs");
  for (const failure of ["context", "configure", "draw", "lost"])
    await t.test(failure, async (t) => {
      const { get, frame } = mockPage(
        t,
        { protocol: "http:", hostname: "127.0.0.1" },
        false,
      );
      let lost;
      const audio = [];
      const canvas = get("view");
      canvas.addEventListener = (type, fn) => {
        if (type === "webglcontextlost") lost = fn;
      };
      if (failure === "context") canvas.getContext = () => null;
      get("sound-toggle").hidden = false;
      const project = { online: () => true, snapshot: () => [] };
      await studio(
        project,
        {},
        {
          mountAudio: () => ({
            update: (state) => audio.push(state),
            dispose() {},
          }),
          stage: () => ({
            configure() {
              if (failure === "configure") throw Error("webgl");
            },
            draw() {
              if (failure === "draw") throw Error("webgl");
              return [];
            },
            location() {},
            invalidate() {},
          }),
        },
      );
      if (failure === "lost") {
        assert.ok(audio.some((s) => s.active));
        audio.length = 0;
        lost();
      }
      assert.equal(get("studio").hidden, false);
      assert.equal(get("team-menu").hidden, false);
      assert.equal(get("members").children.length, 8);
      assert.equal(get("sound-toggle").hidden, true);
      assert.equal(get("to-project").hidden, false);
      const f = controls(get("floor-staffing"));
      f.limit.value = "14";
      await f.save.onclick();
      assert.match(f.count.textContent, /8 de 14/);
      f.team.value = "Web";
      f.size.value = "2";
      await f.add.onclick();
      assert.equal(get("members").children.length, 10);
      get("members").children[8].onclick();
      assert.match(get("who").textContent, /Web/);
      get("to-project").onclick();
      assert.equal(get("studio").hidden, true);
      assert.equal(get("project").hidden, false);
      assert.equal(get("back").hidden, false);
      get("back").onclick();
      frame(300);
      assert.equal(get("studio").hidden, false);
      assert.equal(get("project").hidden, true);
      assert.equal(get("members").children.length, 10);
      assert.match(
        controls(get("floor-staffing")).count.textContent,
        /10 de 14/,
      );
      assert.ok(audio.length > 0);
      assert.ok(audio.every((s) => !s.active));
    });
});
