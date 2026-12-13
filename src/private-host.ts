import { X509Certificate } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:https";
import { isIPv4 } from "node:net";
import { extname } from "node:path";
import type { Pool } from "pg";
import { z } from "zod";
import { initialize, localProfiles } from "./host-profiles.ts";
import { createProductHandler } from "./product.ts";

export function hostAddress(host = "127.0.0.1") {
  if (
    isIPv4(host) &&
    (host === "127.0.0.1" ||
      /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host))
  )
    return host;
  throw new Error("PRIVATE_IP_REQUIRED");
}

const portNumber = z
  .string()
  .regex(/^\d{1,5}$/)
  .transform(Number)
  .pipe(z.int().max(65535));
const identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/);

export function databaseSettings(env: NodeJS.ProcessEnv) {
  const host = env.PGHOST;
  if (
    !host?.startsWith("/") ||
    host.includes(",") ||
    env.PGHOSTADDR ||
    env.PGSERVICE ||
    env.PGOPTIONS
  )
    throw new Error("PRIVATE_SOCKET_REQUIRED");
  const database = identifier.parse(env.PGDATABASE);
  const port = portNumber.parse(env.PGPORT ?? "5432");
  if (!port || ["postgres", "template0", "template1"].includes(database))
    throw new Error("DEDICATED_DATABASE_REQUIRED");
  return { host, database, port, user: identifier.parse(env.PGUSER) };
}

type Assets = (path: string) => URL | undefined;
const types = new Map([
  [".html", "text/html"],
  [".mjs", "text/javascript"],
  [".js", "text/javascript"],
  [".css", "text/css"],
  [".svg", "image/svg+xml"],
]);
const welcome = new Map([
  ["/", new URL("../examples/welcome.html", import.meta.url)],
  ["/welcome.mjs", new URL("../examples/welcome.mjs", import.meta.url)],
  ["/welcome.css", new URL("../examples/welcome.css", import.meta.url)],
]);

export async function listen(
  pool: Pool,
  config: {
    host?: string;
    port?: string;
    cert: Buffer;
    key: Buffer;
    studioAsset?: Assets;
  },
) {
  const host = hostAddress(config.host);
  const port = portNumber.parse(config.port ?? "8443");
  const { cert, key, studioAsset } = config;
  const leaf = new X509Certificate(cert);
  if (
    !leaf.checkIP(host) ||
    leaf.validFromDate.getTime() > Date.now() ||
    leaf.validToDate.getTime() <= Date.now()
  )
    throw new Error("INVALID_CERT");
  const server = createServer({
    cert,
    key,
    minVersion: "TLSv1.2",
    requestTimeout: 15000,
    headersTimeout: 10000,
    handshakeTimeout: 5000,
  });
  await initialize(pool);
  server.listen(port, host);
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("NO_ADDRESS");
  const { origin, host: authority } = new URL(
    "https://" + host + ":" + address.port,
  );
  const product = createProductHandler(pool, {
    ...localProfiles(pool),
    origin,
  });
  server.on("request", async (req, res) => {
    const { headers, method, url: path = "" } = req;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    if (
      headers.host !== authority ||
      req.headersDistinct.host?.length !== 1 ||
      (headers.origin !== undefined && headers.origin !== origin)
    ) {
      req.resume();
      res.writeHead(403).end();
      return;
    }
    try {
      if (method === "GET" || method === "HEAD") {
        if (path === "/health") {
          await pool.query("SELECT 1");
          res
            .writeHead(200, { "Content-Type": "application/json" })
            .end('{"ok":true}');
          return;
        }
        // El nombre recibido solo sirve de índice. Nunca se une a una ruta.
        const file = welcome.get(path) ?? studioAsset?.(path);
        if (file) {
          const type = types.get(extname(file.pathname));
          if (!type || file.protocol !== "file:")
            throw new Error("INVALID_ASSET");
          const bytes = await readFile(file);
          const content =
            path === "/"
              ? bytes
                  .toString()
                  .replace(
                    "<!-- studio -->",
                    studioAsset ? '<a href="/studio">Abrir el editor</a>' : "",
                  )
              : bytes;
          res
            .writeHead(200, { "Content-Type": type + "; charset=utf-8" })
            .end(content);
          return;
        }
      }
      await product(req, res);
    } catch {
      req.resume();
      if (!res.headersSent) res.writeHead(503);
      res.end();
    }
  });
  return {
    origin,
    async stop() {
      const closed = once(server, "close");
      server.close();
      const timeout = setTimeout(() => server.closeAllConnections(), 1500);
      try {
        await closed;
      } finally {
        clearTimeout(timeout);
      }
    },
  };
}
