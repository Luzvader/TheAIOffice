import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { localEvents } from "./office-run.mjs";

const assets = new Map();
for (const name of [
  "index.html",
  "office.css",
  "office.mjs",
  "studio.css",
  "studio.mjs",
  "layout.mjs",
  "activity.mjs",
  "link.mjs",
  "visit.mjs",
  "settings.mjs",
  "day.mjs",
  "audio.css",
  "audio-panel.mjs",
  "audio.mjs",
  "score.mjs",
  "sounds.mjs",
  "model.mjs",
  "shapes.mjs",
  "people.mjs",
  "stage.mjs",
]) {
  assets.set("/" + name, new URL("../src/view/" + name, import.meta.url));
}
for (const name of ["three.module.js", "three.core.js"]) {
  const path = "/node_modules/three/build/" + name;
  assets.set(path, new URL(".." + path, import.meta.url));
}
export function asset(path) {
  return assets.get(path === "/" ? "/index.html" : path);
}

// Mount the static view beside the existing HTTPS handler. Only the
// standalone loopback example supplies local task controls.
export function withOffice(handler) {
  return async (req, res) => {
    const file = asset(req.url);
    if (!file || !["GET", "HEAD"].includes(req.method))
      return handler(req, res);
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("X-Frame-Options", "DENY");
    const type = file.pathname.endsWith(".html")
      ? "html"
      : file.pathname.endsWith(".css")
        ? "css"
        : "javascript";
    try {
      const data = await readFile(file);
      res
        .writeHead(200, {
          "Content-Type": "text/" + type + "; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        })
        .end(data);
    } catch {
      res.writeHead(500).end();
    }
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const port = Number(process.argv[2] ?? 4173);
  const host = "127.0.0.1";
  const address = host + ":" + port;
  const serve = withOffice(localEvents("http://" + address));
  createServer((req, res) => {
    if (req.headers.host !== address) return res.writeHead(404).end();
    return serve(req, res);
  }).listen(port, host, () =>
    console.log("The AI Office · http://" + host + ":" + port + "/"),
  );
}
