import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { mountDelivery, siteDocument } from "../src/view/poc-deliveries.mjs";

class Element extends EventTarget {
  children = [];
  attributes = new Map();
  ownText = "";

  constructor(tag, ownerDocument) {
    super();
    this.tag = tag;
    this.ownerDocument = ownerDocument;
  }

  get textContent() {
    return (
      this.ownText + this.children.map((child) => child.textContent).join("")
    );
  }

  set textContent(value) {
    this.ownText = value;
    this.children = [];
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  append(...children) {
    for (const child of children) child.parent = this;
    this.children.push(...children);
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

function createHost() {
  const document = { createElement: (tag) => new Element(tag, document) };
  return document.createElement("div");
}

function all(node, predicate) {
  return [
    ...(predicate(node) ? [node] : []),
    ...node.children.flatMap((child) => all(child, predicate)),
  ];
}

test("el alta reproduce el fallo y valida el requisito de cada versión corregida", () => {
  for (const version of [1, 2]) {
    for (const required of [true, false]) {
      const host = createHost();
      mountDelivery(host, { type: "signup", version, required });
      const [without, withEmail] = all(host, (node) => node.tag === "button");
      assert.deepEqual([without.type, withEmail.type], ["button", "button"]);
      assert.match(without.textContent, /sin correo/i);
      assert.match(withEmail.textContent, /con correo/i);
      assert.equal(
        all(host, (node) => node.tag === "form" || node.tag === "input").length,
        0,
      );
      assert.match(
        host.textContent,
        required ? /Correo obligatorio/ : /Correo opcional/,
      );
      const [name, email] = all(host, (node) => node.tag === "dd");
      const [status] = all(
        host,
        (node) => node.attributes.get("role") === "status",
      );
      const originalName = name.textContent;
      assert.ok(originalName);

      without.click();
      assert.equal(name.textContent, version === 1 ? "Vacío" : originalName);
      assert.equal(email.textContent, "Vacío");
      assert.match(
        status.textContent,
        version === 1
          ? /se ha borrado/
          : required
            ? /falta el correo/i
            : /Alta completada/,
      );

      withEmail.click();
      assert.equal(name.textContent, originalName);
      assert.match(email.textContent, /@example\.invalid$/);
      assert.match(status.textContent, /Alta completada/);
    }
  }
});

test("el boceto y la portada terminada muestran el contenido de cada cliente", () => {
  for (const [variant, name, feature] of [
    ["bakery", "Miga de Alba", "Primera hornada"],
    ["studio", "Estudio Umbral", "Casa Patio"],
  ]) {
    const host = createHost();
    const cleanSketch = mountDelivery(host, {
      type: "site",
      variant,
      version: 1,
    });
    assert.match(host.textContent, /Boceto/);
    assert.match(host.textContent, /Pago pendiente/);
    assert.ok(host.textContent.includes(name));
    const [sketch] = host.children;
    cleanSketch();

    mountDelivery(host, { type: "site", variant, version: 2 });
    assert.doesNotMatch(host.textContent, /Boceto/);
    assert.match(host.textContent, /Tu ensayo · Sin cargos reales/);
    assert.ok(host.textContent.includes(feature));
    assert.notEqual(host.children[0].className, sketch.className);
    const html = siteDocument(variant);
    for (const node of all(
      host,
      (item) =>
        item.children.length === 0 &&
        item.textContent &&
        item.parent.className !== "delivery-trial",
    )) {
      assert.ok(html.includes(node.textContent), node.textContent);
    }
  }
});

test("cada web cierra el boceto, la portada y la descarga con su propia oferta y contacto", () => {
  for (const [variant, offer, mailbox, service] of [
    [
      "bakery",
      "Pan del día",
      "miga-de-alba@example.invalid",
      "Lun–sáb, 08:00–13:00",
    ],
    [
      "studio",
      "Viviendas y reformas",
      "estudio-umbral@example.invalid",
      "Con cita previa",
    ],
  ]) {
    for (const version of [1, 2]) {
      const host = createHost();
      mountDelivery(host, { type: "site", variant, version });
      const headings = all(host, (node) => node.tag === "h4");
      assert.deepEqual(
        headings.map((node) => node.textContent),
        [offer, "Contacto"],
      );
      const [footer] = all(host, (node) => node.tag === "footer");
      assert.ok(footer.textContent.includes(mailbox));
      assert.ok(footer.textContent.includes(service));
      assert.equal(host.children[0].children.at(-1), footer);
      assert.equal(
        all(host, (node) => ["a", "form"].includes(node.tag)).length,
        0,
      );
    }

    const html = siteDocument(variant);
    const offerStart = html.indexOf(offer + "</h2>");
    const footerStart = html.indexOf("<footer");
    assert.ok(offerStart > 0 && footerStart > offerStart);
    const footer = html.slice(footerStart, html.indexOf("</footer>"));
    assert.ok(footer.includes(mailbox));
    assert.ok(footer.includes(service));
    assert.match(footer, />Contacto<\/h2>/);
    assert.doesNotMatch(html, /<(?:a|button|form)\b|mailto:/i);
  }
});

test("las descargas incluyen su CSS autorizado por hash y carecen de scripts, enlaces y recursos", () => {
  const bakery = siteDocument("bakery");
  const studio = siteDocument("studio");
  assert.notEqual(bakery, studio);
  for (const html of [bakery, studio]) {
    assert.match(html, /^<!doctype html>/i);
    assert.match(html, /<html lang="es">/);
    assert.match(html, /http-equiv="Content-Security-Policy"/);
    assert.match(
      html,
      /default-src 'none'.*base-uri 'none'.*form-action 'none'/,
    );
    const css = html.match(/<style>([\s\S]+)<\/style>/)[1];
    const hash = createHash("sha256").update(css).digest("base64");
    assert.ok(html.includes("'sha256-" + hash + "'"));
    assert.doesNotMatch(
      html,
      /<(?:script|link|form|iframe|img)\b|\b(?:src|href|action)\s*=|@import|\burl\(/i,
    );
  }
});

test("rechaza objetos y variantes ajenos antes de montar", () => {
  const host = createHost();
  for (const preview of [
    null,
    undefined,
    [],
    "signup",
    { type: "unknown", version: 1, required: false },
    { type: "signup", version: "1", required: false },
    { type: "signup", version: 1 },
    { type: "signup", version: 1, required: "false" },
    { type: "signup", version: 1, required: false, extra: true },
    {
      type: "signup",
      version: 1,
      get required() {
        assert.fail("Acceso a un getter");
      },
    },
    Object.create({ type: "signup", version: 1, required: false }),
    { type: "site", version: 3, variant: "studio" },
    { type: "site", version: 2, variant: "constructor" },
  ]) {
    assert.throws(() => mountDelivery(host, preview), TypeError);
  }
  for (const variant of [undefined, null, [], "constructor", "<script>"]) {
    assert.throws(() => siteDocument(variant), TypeError);
  }
  assert.deepEqual(host.children, []);
});

test("limpiar una entrega solo retira su árbol y desconecta sus botones", () => {
  const host = createHost();
  const sibling = host.ownerDocument.createElement("p");
  host.append(sibling);
  const cleanup = mountDelivery(host, {
    type: "signup",
    version: 1,
    required: true,
  });
  const [, signup] = host.children;
  const [button] = all(signup, (node) => node.tag === "button");
  const before = signup.textContent;
  cleanup();
  cleanup();
  button.click();
  assert.equal(signup.textContent, before);
  assert.deepEqual(host.children, [sibling]);
});

test("la tienda permite ensayar un rechazo y reintentar sin cargos", () => {
  const host = createHost();
  const show = (version) =>
    mountDelivery(host, { type: "site", variant: "bakery", version });
  const clear = show(1);
  const buttons = () => all(host, (node) => node.tag === "button");
  assert.equal(buttons().length, 0);
  clear();
  const close = show(2);
  const [detached] = buttons();
  close();
  detached.click();
  assert.equal(detached.textContent, "Probar pago");
  show(2);
  const [pay] = buttons();
  assert.equal(pay.textContent, "Probar pago");
  pay.click();
  assert.match(host.textContent, /Rechazado · Pedido pendiente/);
  assert.equal(pay.textContent, "Reintentar pago");
  pay.click();
  assert.match(host.textContent, /Aceptado · Pedido confirmado/);
  assert.equal(pay.disabled, true);
});
