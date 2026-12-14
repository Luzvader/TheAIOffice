import assert from "node:assert/strict";
import test from "node:test";
import { mountPreview } from "../src/view/poc-web.mjs";

class Element extends EventTarget {
  children = [];
  attributes = new Map();
  ownText = "";

  constructor(tagName, ownerDocument) {
    super();
    this.tagName = tagName;
    this.ownerDocument = ownerDocument;
  }

  set textContent(text) {
    this.ownText = text;
    this.replaceChildren();
  }

  get textContent() {
    return (
      this.ownText + this.children.map((child) => child.textContent).join("")
    );
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  append(...children) {
    for (const child of children) child.parent = this;
    this.children.push(...children);
  }

  replaceChildren(...children) {
    for (const child of this.children) child.parent = undefined;
    this.children = [];
    this.append(...children);
  }

  remove() {
    const parent = this.parent;
    if (parent)
      parent.children = parent.children.filter((child) => child !== this);
    this.parent = undefined;
  }

  click() {
    this.dispatchEvent(new Event("click"));
  }
}

function createContainer() {
  const document = { createElement: (tag) => new Element(tag, document) };
  return document.createElement("div");
}

function elements(root, tag) {
  return root.children.flatMap((child) => [
    ...(child.tagName === tag ? [child] : []),
    ...elements(child, tag),
  ]);
}

test("muestra la solicitud de la panadería, el trabajo del equipo y su página", () => {
  const container = createContainer();
  const changes = [];
  mountPreview(container, {
    variant: "bakery",
    onChange: (value) => changes.push(value),
  });

  assert.match(container.textContent, /pan de masa madre/i);
  for (const role of ["Recepción", "Diseño", "Desarrollo"]) {
    assert.ok(container.textContent.includes(role));
  }
  assert.match(elements(container, "article")[0].textContent, /Miga de Alba/);
  const buttons = elements(container, "button");
  assert.deepEqual(
    buttons.map((button) => button.type),
    ["button", "button"],
  );
  assert.deepEqual(
    buttons.map((button) => button.attributes.get("aria-pressed")),
    ["true", "false"],
  );
  assert.deepEqual(changes, []);
});

test("selecciona ambas páginas y avisa una sola vez por cada cambio", () => {
  const container = createContainer();
  const changes = [];
  mountPreview(container, {
    variant: "studio",
    onChange: (value) => changes.push(value),
  });
  const [bakery, studio] = elements(container, "button");
  const architecture = elements(container, "article")[0];
  assert.match(architecture.textContent, /Estudio Umbral/);
  assert.match(container.textContent, /reformas y viviendas/);

  studio.click();
  bakery.click();
  bakery.click();
  assert.match(elements(container, "article")[0].textContent, /Miga de Alba/);
  assert.equal(bakery.attributes.get("aria-pressed"), "true");
  assert.equal(studio.attributes.get("aria-pressed"), "false");
  assert.equal(elements(container, "button")[0], bakery);
  studio.click();
  assert.match(elements(container, "article")[0].textContent, /Estudio Umbral/);
  assert.deepEqual(changes, ["bakery", "studio"]);
});

test("una variante inválida recupera la panadería sin emitir cambios", () => {
  const container = createContainer();
  const onChange = () => assert.fail("El montaje no emite cambios");
  mountPreview(container, { variant: "constructor", onChange });
  assert.match(elements(container, "article")[0].textContent, /Miga de Alba/);
});

test("la limpieza conserva el contenido anfitrión y anula los controles retirados", () => {
  const container = createContainer();
  const sibling = container.ownerDocument.createElement("p");
  container.append(sibling);
  const onChange = () => assert.fail("Un control desmontado emitió un cambio");
  const cleanup = mountPreview(container, { variant: "bakery", onChange });
  const [, studio] = elements(container, "button");

  cleanup();
  cleanup();
  studio.click();
  assert.deepEqual(container.children, [sibling]);

  const cleanupAgain = mountPreview(container, { variant: "studio" });
  assert.equal(elements(container, "button").length, 0);
  assert.match(elements(container, "article")[0].textContent, /Estudio Umbral/);
  cleanupAgain();
  assert.deepEqual(container.children, [sibling]);
});
