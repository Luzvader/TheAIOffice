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
  return {
    frames,
    budget: { reserved: reservedTokens, limit: policy.tokenLimit },
  };
}

const files = new Map([
  ["/", new URL("../src/view/poc.html", import.meta.url)],
  ["/poc.css", new URL("../src/view/poc.css", import.meta.url)],
  ["/poc.mjs", new URL("../src/view/poc.mjs", import.meta.url)],
  ["/tour.mjs", new URL("../src/view/tour.mjs", import.meta.url)],
  ["/poc-cases.mjs", new URL("../src/view/poc-cases.mjs", import.meta.url)],
  ["/poc-lab.mjs", new URL("../src/view/poc-lab.mjs", import.meta.url)],
  ["/poc-web.mjs", new URL("../src/view/poc-web.mjs", import.meta.url)],
  ["/poc-web.css", new URL("../src/view/poc-web.css", import.meta.url)],
]);
for (const path of [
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
export function createPoc() {
  const data = JSON.stringify(story());
  const app = createServer(async (req, res) => {
    const port = app.address().port;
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
      : req.url === "/"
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
        })
        .end(body);
    } catch {
      res.writeHead(500).end();
    }
  });
  return app;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const app = createPoc();
  app.listen(Number(process.argv[2] ?? 4174), host, () => {
    console.log(
      "The AI Office · Guía local · http://" +
        host +
        ":" +
        app.address().port +
        "/",
    );
  });
}
