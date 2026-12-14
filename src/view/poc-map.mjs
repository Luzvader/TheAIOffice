import {
  loungeFurniture,
  meetingFurniture,
  roomSummary,
  roomViews,
} from "./site.mjs";

const countLabel = (used, total) =>
  used +
  " de " +
  total +
  (total === 1 ? " puesto" : " puestos") +
  " · " +
  (total - used) +
  (total - used === 1 ? " libre" : " libres");

// Los nombres del usuario se quedan fuera del dibujo. Todos los números
// proceden del mismo plano que recibe la cámara.
function renderMap(doc, site, used, choose, attending) {
  function svg(tag, attrs = {}, children = []) {
    const node = doc.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, val] of Object.entries(attrs))
      node.setAttribute(key, String(val));
    node.append(...children);
    return node;
  }
  function rect(x, y, width, height, fill, rx = 0.15, more = {}) {
    return svg("rect", {
      x: x - width / 2,
      y: y - height / 2,
      width,
      height,
      fill,
      rx,
      ...more,
    });
  }
  function circle(cx, cy, r, fill, attrs = {}) {
    return svg("circle", { cx, cy, r, fill, ...attrs });
  }
  function label(x, y, size, caption, fill = "#234337") {
    const text = svg("text", {
      x,
      y,
      "font-size": size,
      fill,
      "text-anchor": "middle",
      "font-weight": 750,
    });
    text.textContent = caption;
    return text;
  }
  const pad = 0.22,
    cy = (site.back + site.front) / 2;
  const canvas = svg(
    "svg",
    {
      viewBox: [
        site.left - pad,
        site.back - pad,
        site.width + 2 * pad,
        site.depth + 2 * pad,
      ].join(" "),
      "aria-hidden": "true",
      focusable: "false",
      "data-size":
        site.width > 40 ? "large" : site.width > 30 ? "wide" : "small",
    },
    [
      rect(0, cy, site.width, site.depth, "#f8ecd5", 0.26, {
        stroke: "#466659",
        "stroke-width": 0.16,
      }),
    ],
  );
  for (const z of site.aisles) {
    canvas.append(
      svg("path", {
        d: "M " + (site.left + 0.65) + " " + z + " H " + site.lane,
        stroke: "#a88b65",
        "stroke-width": 0.07,
        "stroke-dasharray": "0.18 0.26",
      }),
    );
  }
  if (site.aisles.length > 1)
    canvas.append(
      svg("path", {
        d: "M " + site.lane + " 0 V " + site.aisles.at(-1),
        stroke: "#a88b65",
        "stroke-width": 0.07,
        "stroke-dasharray": "0.18 0.26",
      }),
    );
  const groups = new Map();
  const colors = {
    ceo: "#e5efdc",
    hr: "#eee5f2",
    desks: "#fffdf5",
    meeting: "#fce4b8",
    break: "#ddece9",
  };
  for (const r of site.rooms) {
    const { x, z, w, d, kind } = r;
    const floor = svg("g", { "data-zone": r.id });
    const frame = rect(x, z, w - 0.18, d - 0.15, colors[kind], 0.2, {
      stroke: "#547469",
      "stroke-width": 0.095,
    });
    const opening = rect(x, r.door, 1.8, 0.42, "#f8ecd5", 0.01);
    floor.append(frame, opening);
    const desks = site.seats.filter((s) => s.roomId === r.id);
    if (kind === "hr") {
      floor.setAttribute("data-hr", attending ? "active" : "idle");
      floor.append(
        label(x, z - 1.65, 0.68, r.label),
        rect(x, z + 0.12, 4.2, 1.14, "#d6a373", 0.17),
        rect(x - 0.77, z + 0.1, 1.01, 0.61, "#48566a", 0.07),
        rect(x + 0.72, z + 0.1, 0.56, 0.77, "#fff9ec", 0.06),
        circle(x, z - 0.73, 0.55, attending ? "#235e4c" : "#72558c"),
        label(x, z - 0.56, 0.51, "C", "#ffffff"),
        label(
          x,
          z + 1.79,
          0.52,
          attending ? "En consulta" : "En espera",
          "#57416b",
        ),
      );
    } else if (kind === "meeting") {
      const { chairs, length } = meetingFurniture(r);
      floor.setAttribute("data-chairs", String(chairs.length));
      for (const [i, seat] of chairs.entries()) {
        const side = Math.abs(Math.sin(seat.angle)) > 0.8;
        floor.append(
          rect(
            x + seat.x,
            z + seat.z + 0.33,
            side ? 0.57 : 0.87,
            side ? 0.87 : 0.51,
            "#b36738",
            0.17,
            { "data-chair": i + 1 },
          ),
        );
      }
      floor.append(
        rect(
          x,
          z + 0.48,
          length,
          1.53,
          "#e6a56a",
          chairs.length === 3 ? 0.75 : 0.23,
        ),
        rect(x - length * 0.19, z + 0.48, 0.59, 0.72, "#fff9ec", 0.06),
        circle(x + length * 0.19, z + 0.48, 0.26, "#458575"),
      );
      floor.append(label(x, z - 1.68, 0.68, r.label));
    } else if (kind === "break") {
      const { seats, extra } = loungeFurniture(r);
      floor.setAttribute("data-lounge", String(seats));
      floor.append(
        label(x, z - 1.55, 0.68, r.label),
        rect(x - 0.96, z + 0.4, 1.5, 2.4, "#d47950", 0.45),
        rect(x - 1.45, z + 0.4, 0.47, 2.18, "#af5334"),
        circle(x + 0.54, z + 0.38, 0.84, "#e4b578"),
        circle(x + 2, z - 0.42, 0.46, "#5a9370"),
        circle(x + 2.26, z - 0.69, 0.28, "#83aa6b"),
      );
      for (const seat of extra)
        floor.append(
          rect(
            x + seat.x,
            z + seat.z,
            1.08,
            1.02,
            seat.x < 0 ? "#cc6440" : "#478478",
            0.31,
          ),
        );
      if (extra.length === 4)
        for (const seat of extra.filter((p) => p.z < 0))
          floor.append(circle(x + seat.x, z, 0.5, "#e4b578"));
    } else {
      const width =
        kind === "ceo" ? 4.8 : Math.max(3, Math.ceil(desks.length / 2) * 2.12);
      floor.append(
        rect(x, z + 0.12, width, 1.54, "#f5d399", 0.18, {
          stroke: "#bc9767",
          "stroke-width": 0.06,
        }),
      );
      floor.append(label(x, z + 0.34, 0.65, r.label));
      for (const seat of desks) {
        const reserved = attending && seat.desk === used;
        const busy = seat.desk <= used && !reserved;
        const y = seat.z;
        floor.append(
          circle(
            seat.x,
            y,
            0.55,
            reserved ? "#e5d7eb" : busy ? "#235e4c" : "#fff",
            {
              stroke: busy ? "#235e4c" : "#527865",
              "stroke-width": 0.075,
              "data-seat": seat.desk,
              "data-used": busy,
              "data-reserved": reserved,
            },
          ),
        );
        floor.append(
          label(
            seat.x,
            y + 0.18,
            seat.desk === 100 ? 0.46 : 0.54,
            reserved ? "RH" : String(seat.desk),
            busy ? "white" : "#315347",
          ),
        );
      }
    }
    floor.onclick = () => choose(r.id);
    groups.set(r.id, floor);
    canvas.append(floor);
  }
  return {
    canvas,
    highlight(id, host) {
      for (const [key, room] of groups)
        room.setAttribute("data-selected", String(key === id));
      if (host.dataset.zoom !== "true") return;
      const rect = groups.get(id)?.getBoundingClientRect?.();
      if (!rect) return;
      const area = host.getBoundingClientRect();
      host.scrollTo({
        left:
          host.scrollLeft +
          rect.left -
          area.left +
          (rect.width - host.clientWidth) / 2,
        top:
          host.scrollTop +
          rect.top -
          area.top +
          (rect.height - host.clientHeight) / 2,
        behavior: "instant",
      });
    },
  };
}

export function officeMap(doc, { manual, in3D, focus, edit }) {
  const $ = (id) => doc.getElementById(id);
  const dialog = $("map-dialog");
  const select = $("map-select");
  let plan;
  function open() {
    manual();
    const { site, name, used, attending } = plan;
    const rooms = roomViews(site);
    const count = roomSummary(site);
    $("map-title").textContent = name;
    $("map-summary").textContent =
      countLabel(used, site.limit) +
      " · " +
      count +
      (attending ? " · Una plaza en RRHH" : "");
    select.replaceChildren(
      ...rooms.map((room) => {
        const option = doc.createElement("option");
        option.value = room.id;
        option.textContent = room.id === "all" ? "Toda la planta" : room.label;
        return option;
      }),
    );
    const map = $("map-image");
    const zoom = $("map-zoom");
    function scale(detail) {
      map.dataset.zoom = String(detail);
      zoom.textContent = detail ? "Ajustar plano" : "Ampliar plano";
      if (!detail) {
        map.scrollTop = map.scrollLeft = 0;
      }
    }
    function choose(id) {
      const room = rooms.find((r) => r.id === id) ?? rooms[0];
      select.value = room.id;
      image.highlight(room.id, map);
      const seats = site.seats.filter((s) => s.roomId === room.id);
      const reserved = attending && seats.some((s) => s.desk === used);
      const busy = seats
        .filter((s) => s.desk <= used - Number(attending))
        .map((s) => s.desk);
      const free = seats.filter((s) => s.desk > used).map((s) => s.desk);
      $("map-detail").textContent =
        room.kind === "hr"
          ? "Clara · RRHH · " +
            (attending
              ? "En consulta · Ocupa la plaza " + used + "."
              : "En espera · No ocupa ninguna plaza.")
          : seats.length
            ? [
                room.label,
                countLabel(busy.length + Number(reserved), seats.length),
                reserved && "Plaza " + used + " en RRHH",
                busy.length &&
                  (busy.length === 1 ? "Ocupado " : "Ocupados ") +
                    busy.join(", "),
                free.length &&
                  (free.length === 1 ? "Libre " : "Libres ") + free.join(", "),
              ]
                .filter(Boolean)
                .join(" · ")
            : room.id === "all"
              ? "Elige un espacio en el plano o en la lista. Cada número identifica un puesto."
              : room.kind === "meeting"
                ? room.label +
                  " · " +
                  meetingFurniture(room).chairs.length +
                  " sillas para reuniones. No cuentan como puestos de trabajo."
                : room.kind === "break"
                  ? room.label +
                    " · " +
                    loungeFurniture(room).seats +
                    " asientos en la zona de descanso y café."
                  : "Zona de trabajo sin puestos asignados.";
    }
    const image = renderMap(doc, site, used, choose, attending);
    map.replaceChildren(image.canvas);
    scale(false);
    zoom.onclick = () => {
      scale(map.dataset.zoom !== "true");
      image.highlight(select.value, map);
    };
    select.onchange = () => choose(select.value);
    choose("all");
    $("map-view").hidden = !in3D();
    $("map-view").onclick = () => {
      const target = rooms.find((r) => r.id === select.value) ?? rooms[0];
      dialog.close();
      focus(target);
    };
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  $("map-open").onclick = open;
  $("map-close").onclick = () => dialog.close();
  $("map-edit").onclick = () => {
    if (!dialog.open || $("map-edit").hidden) return;
    dialog.close();
    edit();
  };
  return {
    get open() {
      return dialog.open;
    },
    update(next) {
      plan = next;
      const { meetings, breaks } = plan.site;
      $("map-count").textContent =
        meetings + " de reunión · " + breaks + " de descanso";
      $("map-open").setAttribute(
        "aria-label",
        "Plano · " + plan.name + " · " + roomSummary(plan.site),
      );
    },
    fallback() {
      $("map-view").hidden = true;
    },
  };
}
