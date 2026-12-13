import { configureAssistant, createAssistantAPI } from "./assistant.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { planWork } from "../src/office.ts";
import { officeRun } from "./office-run.mjs";
import { asset } from "./office.mjs";
import policy from "./project.json" with { type: "json" };
import proposal from "./plan.json" with { type: "json" };

// Rewind by reading earlier projections. A tab never sends a task command.
export function story() {
  const { reservedTokens } = planWork(policy, "ines", proposal);
  const run = officeRun();
  const frames = [run.snapshot()];
  for (const step of ["meet", "assign", "work", "review", "finish"]) {
    run.advance(step);
    frames.push(run.snapshot());
  }
  function repeat(task, action) {
    const cycle = officeRun();
    for (const step of ["meet", "assign", "work"]) cycle.advance(step);
    const decision = cycle.rework(task, action);
    const working = cycle.snapshot();
    cycle.advance("review");
    const review = cycle.snapshot();
    cycle.advance("finish");
    return { decision, working, review, accepted: cycle.snapshot() };
  }
  return {
    frames,
    revisions: {
      dev: repeat("design", "correct"),
      finance: repeat("ux", "correct"),
      sysadmin: repeat("design", "fail"),
    },
    budget: { reserved: reservedTokens, limit: policy.tokenLimit },
  };
}

const files = new Map([
  ["/", new URL("../src/view/poc.html", import.meta.url)],
  ["/asistente", new URL("../src/view/assistant.html", import.meta.url)],
  ["/assistant.css", new URL("../src/view/assistant.css", import.meta.url)],
  ["/assistant.mjs", new URL("../src/view/assistant.mjs", import.meta.url)],
  ["/brain.mjs", new URL("../src/view/brain.mjs", import.meta.url)],
  ["/poc-briefs.mjs", new URL("../src/view/poc-briefs.mjs", import.meta.url)],
  ["/poc-handoff.mjs", new URL("../src/view/poc-handoff.mjs", import.meta.url)],
  [
    "/poc-deliveries.mjs",
    new URL("../src/view/poc-deliveries.mjs", import.meta.url),
  ],
  [
    "/poc-deliveries.css",
    new URL("../src/view/poc-deliveries.css", import.meta.url),
  ],
  [
    "/poc-timeline.mjs",
    new URL("../src/view/poc-timeline.mjs", import.meta.url),
  ],
  ["/poc-run.mjs", new URL("../src/view/poc-run.mjs", import.meta.url)],
  ["/poc-run.css", new URL("../src/view/poc-run.css", import.meta.url)],
  ["/poc.css", new URL("../src/view/poc.css", import.meta.url)],
  ["/poc.mjs", new URL("../src/view/poc.mjs", import.meta.url)],
  ["/poc-staff.mjs", new URL("../src/view/poc-staff.mjs", import.meta.url)],
  ["/poc-map.mjs", new URL("../src/view/poc-map.mjs", import.meta.url)],
  ["/poc-map.css", new URL("../src/view/poc-map.css", import.meta.url)],
  ["/tour.mjs", new URL("../src/view/tour.mjs", import.meta.url)],
  ["/poc-cases.mjs", new URL("../src/view/poc-cases.mjs", import.meta.url)],
  ["/poc-lab.mjs", new URL("../src/view/poc-lab.mjs", import.meta.url)],
  ["/poc-web.mjs", new URL("../src/view/poc-web.mjs", import.meta.url)],
  ["/poc-web.css", new URL("../src/view/poc-web.css", import.meta.url)],
]);
for (const path of [
  "/site.mjs",
  "/site-model.mjs",
  "/expansion.mjs",
  "/staffing.mjs",
  "/staffing-ui.mjs",
  "/staffing.css",
  "/stage.mjs",
  "/model.mjs",
  "/shapes.mjs",
  "/people.mjs",
  "/activity.mjs",
  "/project-model.mjs",
  "/day.mjs",
  "/layout.mjs",
  "/visit.mjs",
  "/node_modules/three/build/three.module.js",
  "/node_modules/three/build/three.core.js",
]) {
  // The project editor adds project-model to the shared scene inventory.
  const source = asset(path);
  if (source) files.set(path, source);
}

const host = "127.0.0.1";
export function createPoc({ model } = {}) {
  const assistant = createAssistantAPI(model);
  const data = JSON.stringify(story());
  const app = createServer(async (req, res) => {
    const port = app.address().port;
    if (req.url?.startsWith("/assistant/"))
      return assistant.handle(req, res, port);
    const address = port === 80 ? host : host + ":" + port;
    const json = req.url === "/story.json";
    const file = files.get(req.url);
    if (
      req.headers.host !== address ||
      (req.headers.origin && req.headers.origin !== "http://" + address) ||
      !["GET", "HEAD"].includes(req.method) ||
      (!json && !file)
    )
      return res.writeHead(404).end();
    const type = json
      ? "application/json"
      : req.url === "/" || req.url === "/asistente"
        ? "text/html"
        : req.url.endsWith(".css")
          ? "text/css"
          : "text/javascript";
    try {
      const body = json ? data : await readFile(file);
      res
        .writeHead(200, {
          "Content-Type": type + "; charset=utf-8",
          "Content-Security-Policy":
            "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'; img-src 'self' data:",
          "Cross-Origin-Resource-Policy": "same-origin",
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        })
        .end(body);
    } catch {
      res.writeHead(500).end();
    }
  });
  app.once("close", assistant.revoke);
  Object.defineProperty(app, "assistantAccess", { value: assistant.access });
  return app;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const { port, model } = await configureAssistant(
      process.argv.slice(2),
      process.env,
    );
    const app = createPoc({ model });
    app.once("error", (error) => {
      console.error(
        error.code === "EADDRINUSE"
          ? "Puerto ocupado. Cierra la guía anterior o elige otro puerto antes del proveedor."
          : "No se pudo abrir la guía local.",
      );
      process.exitCode = 1;
    });
    app.listen(port, host, () => {
      const base = "http://" + host + ":" + app.address().port;
      console.log("The AI Office · Guía local · " + base + "/");
      if (model) {
        console.error(
          "Abre el enlace privado en este equipo. No lo compartas. Ctrl+C revoca el acceso.",
        );
        console.error(base + "/asistente#access=" + app.assistantAccess);
      }
    });
  } catch (error) {
    if (error.message === "CANCELLED") {
      console.error("Conexión cancelada.");
    } else {
      console.error(
        error.message === "LOCKED"
          ? "Abre una terminal interactiva o configura NVIDIA_API_KEY en el entorno."
          : "Configuración no válida. Usa npm run poc -- [puerto] [--nvidia | --ollama NOMBRE | --lm-studio NOMBRE | --agent NOMBRE].",
      );
    }
    process.exitCode = 1;
  }
}
