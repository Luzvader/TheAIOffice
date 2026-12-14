const examples = {
  bakery: {
    label: "Panadería",
    name: "Miga de Alba",
    request:
      "Queremos enseñar nuestro pan de masa madre y dejar claro a qué hora sale la primera hornada.",
    steps: [
      "Destaca el producto y la hora de la hornada.",
      "Elige tonos de horno y una portada ilustrada.",
      "Monta la portada con el horario visible.",
    ],
    title: "Pan recién hecho",
    description: "Masa madre y fermentación lenta.",
    detail: "Primera hornada · 08:00",
  },
  studio: {
    label: "Arquitectura",
    name: "Estudio Umbral",
    request:
      "Queremos mostrar que diseñamos reformas y viviendas y dar protagonismo a un proyecto de ejemplo.",
    steps: [
      "Ordena el encargo en servicios y un proyecto.",
      "Traza una retícula inspirada en los planos.",
      "Monta la portada con la ficha del proyecto.",
    ],
    title: "Espacios para vivir",
    description: "Reformas y viviendas",
    detail: "Casa Patio · Proyecto de muestra",
  },
};

const roles = ["Recepción", "Diseño", "Desarrollo"];

export function mountPreview(container, { variant, onChange } = {}) {
  const document = container.ownerDocument;

  function element(tag, part, text) {
    const node = document.createElement(tag);
    if (part) node.className = "poc-web__" + part;
    if (text) node.textContent = text;
    return node;
  }

  const root = document.createElement("section");
  root.className = "poc-web";
  root.setAttribute("aria-label", "Encargos web de ejemplo");

  const picker = element("div", "picker");
  picker.setAttribute("role", "group");
  picker.setAttribute("aria-label", "Elegir solicitud del cliente");

  const content = element("div", "content");
  content.setAttribute("role", "region");
  content.setAttribute(
    "aria-label",
    "Solicitud, resultado y trabajo del equipo",
  );
  content.tabIndex = 0;

  const request = element("blockquote", "request");
  const status = element("div", "status");
  status.setAttribute("role", "status");
  const preview = element("div", "preview");
  const steps = element("ol", "steps");
  steps.setAttribute("aria-label", "Del encargo a la página");
  content.append(request, status, preview, steps);

  let selected = variant === "studio" ? "studio" : "bakery";

  const controls = (onChange ? Object.entries(examples) : []).map(
    ([key, example]) => {
      const button = element("button", "choice", example.label);
      button.type = "button";
      const select = () => {
        if (key === selected) return;
        selected = key;
        render();
        onChange?.(key);
      };
      button.addEventListener("click", select);
      picker.append(button);
      return { key, button, select };
    },
  );

  function render() {
    const example = examples[selected];
    for (const { key, button } of controls) {
      button.setAttribute("aria-pressed", String(key === selected));
    }

    request.textContent = example.request;
    status.textContent = "Vista previa · " + example.name;

    const page = element("article", "page poc-web__page--" + selected);
    const copy = element("div", "copy");
    copy.append(
      element("div", "brand", example.name),
      element("h3", "title", example.title),
      element("div", "description", example.description),
    );
    const illustration = element("div", "illustration");
    illustration.setAttribute("aria-hidden", "true");
    page.append(copy, illustration, element("div", "detail", example.detail));
    preview.replaceChildren(page);

    steps.replaceChildren(
      ...example.steps.map((text, index) => {
        const step = element("li");
        step.append(
          element("strong", "role", roles[index]),
          element("span", "", " " + text),
        );
        return step;
      }),
    );
  }

  render();
  if (onChange) root.append(picker);
  root.append(content);
  container.append(root);

  return () => {
    for (const { button, select } of controls) {
      button.removeEventListener("click", select);
    }
    root.remove();
  };
}
