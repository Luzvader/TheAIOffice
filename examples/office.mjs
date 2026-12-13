import { randomUUID } from "node:crypto";
import { createOfficePlan, officeOptions } from "../src/floor-plan.ts";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { localEvents } from "./office-run.mjs";

import { studioAsset } from "./studio-assets.mjs";
export function asset(path) {
  return studioAsset(path === "/" || path === "/index.html" ? "/studio" : path);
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
// Solo el ejemplo de bucle local expone los dos planos ficticios en memoria.
export function localStudio(origin) {
  const events = localEvents(origin);
  const rooms = new Map(
    ["portal", "web"].map((id) => [id, { seed: randomUUID(), options: {} }]),
  );
  return async (req, res) => {
    const match = /^\/local\/studio\/(portal|web)$/.exec(req.url);
    if (!match) return events(req, res);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const project = match[1],
      room = rooms.get(project);
    if (req.method === "POST") {
      if (
        req.headers.origin !== origin ||
        req.headers["content-type"] !== "application/json"
      )
        return res.writeHead(403).end();
      try {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 4096) throw new Error();
          chunks.push(chunk);
        }
        const patch = officeOptions.parse(
          JSON.parse(Buffer.concat(chunks).toString()),
        );
        const rows = new Map(room.options.agents?.map((a) => [a.desk, a]));
        for (const a of patch.agents ?? [])
          rows.set(a.desk, { ...rows.get(a.desk), ...a });
        room.options = {
          ...room.options,
          ...patch,
          agents: [...rows.values()],
        };
      } catch {
        return res.writeHead(400).end();
      }
    } else if (req.method !== "GET") return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify(
        createOfficePlan("example", project, room.seed, room.options),
      ),
    );
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const port = Number(process.argv[2] ?? 4173);
  const host = "127.0.0.1";
  const address = host + ":" + port;
  const serve = withOffice(localStudio("http://" + address));
  createServer((req, res) => {
    if (req.headers.host !== address) return res.writeHead(404).end();
    return serve(req, res);
  }).listen(port, host, () =>
    console.log("The AI Office · http://" + host + ":" + port + "/"),
  );
}
