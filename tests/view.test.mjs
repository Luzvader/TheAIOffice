import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergeScene, mount } from "../src/view/office.mjs";

const event = { desk: 1, role: "ceo", state: "draft", version: 1 };

test("una instantánea y sus cambios recuperan la versión más reciente por puesto", () => {
  const latest = { ...event, state: "accepted", version: 3 };
  const other = { desk: 2, role: "leader", state: "planned", version: 1 };
  const snapshot = [event, other];
  const result = mergeScene(snapshot, [
    latest,
    latest,
    { ...event, state: "running", version: 2 },
  ]);
  assert.deepEqual(result, [latest, other]);
  assert.deepEqual(snapshot, [event, other]);
  latest.state = "failed";
  assert.equal(result[0].state, "accepted");
});

test("valida la proyección pública incluso para eventos obsoletos", () => {
  const latest = { ...event, version: 3 };
  for (const invalid of [
    { privateNote: "solo yo" },
    { desk: 0 },
    { desk: 1.5 },
    { desk: "1" },
    { version: 0 },
    { version: 1.2 },
    { version: 2 ** 53 },
    { role: "owner" },
    { role: null },
    { state: "constructor" },
    { state: "ready" },
    { state: ["accepted"] },
    { version: 3, state: "review" },
    { role: "auditor", version: 4 },
  ]) {
    assert.throws(
      () => mergeScene([latest], [{ ...event, ...invalid }]),
      /INVALID_SCENE/,
    );
  }
  for (const invalid of [null, event, [null], [[]]]) {
    assert.throws(() => mergeScene([], invalid), /INVALID_SCENE/);
  }
});

test("todos los roles y estados acordados se admiten", () => {
  const roles = [
    "ceo",
    "leader",
    "specialist",
    "infrastructure",
    "auditor",
    "ciso",
  ];
  const events = [
    "draft",
    "planned",
    "blocked",
    "queued",
    "running",
    "review",
    "uncertain",
    "accepted",
    "failed",
    "cancelled",
    "cancelling",
  ].map((state, index) => ({
    desk: index + 1,
    role: roles[index % roles.length],
    state,
    version: 1,
  }));
  assert.deepEqual(mergeScene(events), events);
});

const html = readFileSync(
  new URL("../src/view/index.html", import.meta.url),
  "utf8",
);

// Doble mínimo de los controles del documento. La maquetación se comprueba en navegador.
function office() {
  const elements = new Map();
  let active;
  for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {
    assert.ok(!elements.has(id), id);
    elements.set(id, {
      value: "",
      textContent: "",
      focus() {
        active = id;
      },
      setAttribute(name, value) {
        this[name] = value;
      },
    });
  }
  const getElementById = (id) => elements.get(id);
  mount({ getElementById });
  return {
    get: getElementById,
    click: (id) => getElementById(id).onclick(),
    focused: () => active,
  };
}

test("saltar al encargo conserva el paso y los borradores sin navegar a otro fragmento", () => {
  const { get, click, focused } = office();
  function skip() {
    let scrolled = false;
    get("flow").scrollIntoView = () => (scrolled = true);
    const event = new Event("click", { cancelable: true });
    get("skip-flow").onclick(event);
    assert.ok(event.defaultPrevented);
    assert.equal(focused(), "flow");
    assert.ok(scrolled);
  }
  get("note").value = "Nota ficticia";
  click("send");
  get("note").value = "Aún sin enviar";
  skip();
  assert.equal(get("message").textContent, "Nota ficticia");
  assert.equal(get("note").value, "Aún sin enviar");
  click("prepare");
  get("summary").value = "Resumen en edición";
  skip();
  assert.equal(get("preview").hidden, false);
  assert.equal(get("summary").value, "Resumen en edición");
});

test("el mensaje se mantiene en privado y la vista previa se puede corregir antes de aprobar", () => {
  const { get, click, focused } = office();
  const note = "<b>nota ficticia</b>";
  get("note").value = note;
  click("send");
  assert.equal(get("message").textContent, note);
  assert.equal(get("note").value, "");
  click("prepare");
  assert.equal(get("dialogue").hidden, true);
  assert.equal(get("preview").hidden, false);
  assert.equal(focused(), "preview-title");
  assert.equal(get("status-1").textContent, "Borrador");
  for (let desk = 1; desk <= 5; desk++) {
    click("desk-" + desk);
    assert.ok(!get("detail").textContent.includes(note));
    assert.equal(get("desk-" + desk)["aria-pressed"], "true");
  }
  click("edit");
  assert.equal(focused(), "dialogue-title");
  assert.equal(get("message").textContent, note);
});

test("se exige aprobación, resolver el bloqueo y revisar las pruebas antes de entregar", () => {
  const { get, click, focused } = office();
  click("approve");
  assert.equal(get("dialogue").hidden, false);
  click("prepare");
  click("approve");
  assert.equal(focused(), "blocked-title");
  assert.equal(get("status-4").textContent, "Bloqueado");
  assert.match(get("detail").textContent, /correo/);
  click("deliver");
  assert.equal(get("delivery").hidden, true);
  click("request-proof");
  assert.equal(focused(), "review-title");
  assert.equal(get("status-4").textContent, "En revisión");
  click("deliver");
  assert.equal(focused(), "delivery-title");
  for (let desk = 1; desk <= 5; desk++)
    assert.equal(get("status-" + desk).textContent, "Aceptado");
  click("restart");
  assert.equal(focused(), "dialogue-title");
  assert.equal(get("message").textContent, "");
  assert.equal(get("status-1").textContent, "Borrador");
});

test("la desconexión detiene las acciones y la recuperación conserva el paso y los puestos", () => {
  const { get, click } = office();
  click("prepare");
  click("approve");
  click("connection");
  assert.equal(get("flow").disabled, true);
  assert.equal(get("connection").textContent, "Reconectar");
  click("request-proof");
  assert.equal(get("blocked").hidden, false);
  click("connection");
  assert.equal(get("flow").disabled, false);
  assert.equal(get("status-4").textContent, "Bloqueado");
  assert.equal(get("blocked").hidden, false);
  click("request-proof");
  assert.equal(get("review").hidden, false);
});

test("el prototipo declara idioma, acceso por teclado y recursos locales", () => {
  assert.match(html, /<html lang="es"/);
  assert.match(html, /href="#flow"/);
  assert.match(html, /role="status"/);
  assert.match(html, /default-src 'none'/);
  for (const step of ["dialogue", "preview", "blocked", "review", "delivery"])
    assert.match(html, new RegExp('id="' + step + '-title" tabindex="-1"'));
  const app = readFileSync(
    new URL("../src/view/office.mjs", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    app,
    /innerHTML|localStorage|sessionStorage|fetch\(|WebSocket|XMLHttpRequest/,
  );
});

test("los cinco puestos esperan la aprobación de un resumen no vacío, separado de la nota", () => {
  const { get, click, focused } = office();
  for (let n = 1; n <= 5; n++)
    assert.equal(get("status-" + n).textContent, "Borrador");
  get("note").value = "Comentario ficticio";
  click("send");
  click("prepare");
  assert.doesNotMatch(get("summary").value, /Comentario ficticio/);
  get("summary").value = "    ";
  click("approve");
  assert.equal(focused(), "summary");
  assert.equal(get("invalid").hidden, false);
  assert.equal(get("approved").hidden, true);
  get("summary").value = "  <b>Revisar alta</b>   ";
  click("approve");
  assert.equal(get("shared").textContent, "<b>Revisar alta</b>");
  assert.equal(get("approved").hidden, false);
  get("summary").value = "Modificación posterior";
  click("request-proof");
  click("deliver");
  assert.equal(get("shared").textContent, "<b>Revisar alta</b>");
  click("restart");
  assert.equal(get("shared").textContent, "");
  assert.equal(get("approved").hidden, true);
});
