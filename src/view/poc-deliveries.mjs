const sites = {
  bakery: {
    name: "Miga de Alba",
    title: "Pan recién hecho",
    description: "Pan de masa madre y fermentación lenta.",
    detail: "Primera hornada · 08:00",
    note: "Hogazas, barras y pan de semillas.",
  },
  studio: {
    name: "Estudio Umbral",
    title: "Espacios para vivir",
    description: "Reformas y viviendas",
    detail: "Casa Patio · Proyecto de muestra",
    note: "Una vivienda que se abre a un patio interior.",
  },
};

function isVariant(value) {
  return value === "bakery" || value === "studio";
}

function validatePreview(preview) {
  if (!preview || typeof preview !== "object") {
    throw new TypeError("Vista previa no válida");
  }

  const fields = Object.getOwnPropertyDescriptors(preview);
  const type = fields.type?.value;
  const version = fields.version?.value;
  const required = fields.required?.value;
  const variant = fields.variant?.value;

  if (
    Reflect.ownKeys(fields).length === 3 &&
    (version === 1 || version === 2)
  ) {
    if (type === "signup" && typeof required === "boolean") {
      return { type, version, required };
    }
    if (type === "site" && isVariant(variant)) {
      return { type, version, variant };
    }
  }

  throw new TypeError("Vista previa no válida");
}

function makeElement(document, tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function mountSignup(host, { version, required }) {
  const element = (...args) => makeElement(host.ownerDocument, ...args);
  const root = element("section", "delivery-signup");
  root.setAttribute("aria-label", "Prototipo de alta");
  const heading = element(
    "h3",
    "delivery-signup-title",
    "Alta · Versión " + version,
  );
  const rule = element(
    "div",
    "delivery-signup-rule",
    required ? "Correo obligatorio" : "Correo opcional",
  );

  const sampleName = "Alex Ejemplo";
  const sampleEmail = "alex@example.invalid";
  const fields = element("dl", "delivery-signup-fields");
  const name = element("dd", "delivery-signup-value", sampleName);
  const email = element("dd", "delivery-signup-value", "Vacío");
  fields.append(
    element("dt", "", "Nombre"),
    name,
    element("dt", "", "Correo"),
    email,
  );

  const actions = element("div", "delivery-signup-actions");
  const withoutEmail = element(
    "button",
    "delivery-signup-button",
    "Probar sin correo",
  );
  const withEmail = element(
    "button",
    "delivery-signup-button",
    "Probar con correo",
  );
  withoutEmail.type = "button";
  withEmail.type = "button";
  actions.append(withoutEmail, withEmail);

  const status = element(
    "div",
    "delivery-signup-status",
    "Prueba el alta con datos de ejemplo.",
  );
  status.setAttribute("role", "status");

  function run(hasEmail) {
    const losesName = !hasEmail && version === 1;
    name.textContent = losesName ? "Vacío" : sampleName;
    email.textContent = hasEmail ? sampleEmail : "Vacío";

    if (losesName) {
      status.textContent = "El nombre se ha borrado. El alta queda incompleta.";
    } else if (!hasEmail && required) {
      status.textContent = "Falta el correo. El nombre se conserva.";
    } else {
      status.textContent = hasEmail
        ? "Alta completada con correo de ejemplo."
        : "Alta completada sin correo. El nombre se conserva.";
    }
  }

  const tryWithout = () => run(false);
  const tryWith = () => run(true);
  withoutEmail.addEventListener("click", tryWithout);
  withEmail.addEventListener("click", tryWith);
  root.append(heading, rule, fields, actions, status);
  host.append(root);

  return () => {
    withoutEmail.removeEventListener("click", tryWithout);
    withEmail.removeEventListener("click", tryWith);
    root.remove();
  };
}

function siteContent(variant, sketch, heading, tag) {
  const site = sites[variant];
  return tag(
    "section",
    "delivery-site delivery-site--" +
      variant +
      (sketch ? " delivery-site--sketch" : ""),
    [
      tag("div", "delivery-site-brand", site.name),
      tag("div", "delivery-site-hero", [
        tag("div", "delivery-site-copy", [
          ...(sketch ? [tag("div", "delivery-site-stage", "Boceto")] : []),
          tag(heading, "delivery-site-title", site.title),
          tag("div", "delivery-site-intro", site.description),
        ]),
        tag("div", "delivery-site-art", [], true),
      ]),
      tag("div", "delivery-site-detail", [
        tag("strong", "delivery-site-detail-title", site.detail),
        tag("div", "delivery-site-note", site.note),
      ]),
    ],
  );
}

export function mountDelivery(host, preview) {
  const validated = validatePreview(preview);
  if (validated.type === "signup") return mountSignup(host, validated);

  const root = siteContent(
    validated.variant,
    validated.version === 1,
    "h3",
    (tag, className, content, decoration) => {
      const node = makeElement(host.ownerDocument, tag, className);
      if (decoration) node.setAttribute("aria-hidden", "true");
      if (Array.isArray(content)) node.append(...content);
      else node.textContent = content;
      return node;
    },
  );
  host.append(root);
  return () => root.remove();
}

const downloadStyles = `
html{background:#f6f1e8;color:#233c34;font:100%/1.5 system-ui,sans-serif}
body{margin:0;padding:clamp(.65rem,5vw,4rem)}
.delivery-site{max-width:65rem;margin:auto;overflow-wrap:anywhere;border:1px solid #c0b9a7}
.delivery-site--bakery{background:#fff0d6;color:#552a1d;font-family:Georgia,serif;border-radius:1.5rem}
.delivery-site--studio{background:#e8eee8;color:#193e37}
.delivery-site-brand,.delivery-site-detail{padding:clamp(.75rem,4vw,2.25rem)}
.delivery-site-brand{border-bottom:1px solid currentColor;font-size:1.05rem;font-weight:700}
.delivery-site-hero{display:flex;flex-wrap:wrap;align-items:stretch}
.delivery-site-copy{box-sizing:border-box;flex:1 1 16rem;min-width:0;padding:clamp(1rem,5vw,3rem);align-self:center}
.delivery-site-title{margin:0 0 .4em;font-size:clamp(2rem,7vw,5rem);line-height:1;letter-spacing:-.04em}
.delivery-site-intro{font-size:clamp(1rem,2vw,1.35rem)}
.delivery-site-art{flex:1 1 13rem;min-height:clamp(9rem,33vw,22rem)}
.delivery-site--bakery .delivery-site-art{background:repeating-linear-gradient(124deg,transparent 0 11%,#f6c880 12% 14%,transparent 15% 23%) 52% 43%/43% 38% no-repeat,radial-gradient(ellipse at 42% 42%,#ebb06c 0 22%,#b76334 35%,transparent 36%) center/82% 100% no-repeat,#793e2a}
.delivery-site--studio .delivery-site-art{order:-1;background:linear-gradient(#215448,#215448) 15% 73%/49% 41% no-repeat,linear-gradient(#77968a,#77968a) 81% 24%/41% 65% no-repeat,repeating-linear-gradient(0deg,#afc3b6 0 1px,transparent 1px 15px),repeating-linear-gradient(90deg,#afc3b6 0 1px,#dbe7db 1px 15px)}
.delivery-site-detail{border-top:1px solid currentColor}
.delivery-site-note{margin-top:.25em}
`;

const downloadStyleHash = "GFLvRT6YhUZQsbdJonMvDS1uNcV1nO6E0/+JEgeg3nE=";

function htmlText(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function siteDocument(variant) {
  if (!isVariant(variant)) throw new TypeError("Variante de web no válida");

  const markup = siteContent(
    variant,
    false,
    "h1",
    (tag, className, content, decoration) => {
      const body = Array.isArray(content)
        ? content.join("")
        : htmlText(content);
      const hidden = decoration ? ' aria-hidden="true"' : "";
      return (
        "<" +
        tag +
        ' class="' +
        className +
        '"' +
        hidden +
        ">" +
        body +
        "</" +
        tag +
        ">"
      );
    },
  );

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'sha256-${downloadStyleHash}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${htmlText(sites[variant].name)}</title>
<style>${downloadStyles}</style>
</head>
<body><main>${markup}</main></body>
</html>`;
}
