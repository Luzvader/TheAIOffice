import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { setTimeout as wait } from "node:timers/promises";
import { TLSSocket } from "node:tls";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { accessId } from "./access.ts";
import type { Provider } from "./sessions.ts";
import { createFloorSessions } from "./floors.ts";

export { migrateIdentity, revokeSessions } from "./sessions.ts";

type Config = Provider & {
  workspaceId: string;
  origin: string;
  ttlSeconds?: number;
};

const signIn = z.strictObject({ code: z.string().min(1).max(2048) });
const message = z.strictObject({ text: z.string().max(8000).regex(/\S/) });
const cookieName = "__Host-office=";

function header(token: string, seconds: number) {
  return `${cookieName}${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
}

function sessionCookie(req: IncomingMessage) {
  const values = (req.headers.cookie ?? "")
    .split(";")
    .map((c) => c.trim())
    .filter((c) => c.startsWith(cookieName));
  if (!values.length) return undefined;
  const token = values[0]!.slice(cookieName.length);
  if (values.length !== 1 || !/^[a-zA-Z0-9_-]{43}$/.test(token))
    throw new Error("DENIED");
  return token;
}

function csrf(token: string) {
  return createHash("sha256")
    .update("csrf:" + token)
    .digest("base64url");
}

async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > 16384) throw new Error("DENIED");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function reply(res: ServerResponse, status: number, value?: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(value));
}

export type ProjectRequest = {
  db: PoolClient;
  workspaceId: string;
  projectId: string;
  userId: string;
  sessionHash: string;
  role: "admin" | "manager" | "member";
  verifyRole: () => Promise<void>;
  route: string;
  post: boolean;
  input: unknown;
};

type Extension = (
  request: ProjectRequest,
) => Promise<{ json: unknown } | { svg: string }>;

export function createIdentityHandler(
  pool: Pool,
  config: Config,
  extension?: Extension,
) {
  const { origin, workspaceId, ttlSeconds = 3600 } = config;
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.origin !== origin)
    throw new Error("INVALID_ORIGIN");
  z.int().positive().max(86400).parse(ttlSeconds);
  const sessions = createFloorSessions(
    pool,
    accessId.parse(workspaceId),
    config,
  );

  async function stream(
    res: ServerResponse,
    token: string,
    project: string,
    run: string,
  ) {
    // La versión de la fila solo se compara durante esta conexión.
    // Una baja y realta entre sondeos también obliga a volver a suscribirse.
    let membership: string | undefined;
    let last: string | undefined;
    while (!res.destroyed) {
      await sessions.publish(token, project, run, (snapshot, revision) => {
        membership ??= revision;
        if (membership !== revision) throw new Error("DENIED");
        if (snapshot === last || res.destroyed) return;
        if (!res.headersSent)
          res.writeHead(200, { "Content-Type": "text/event-stream" });
        if (!res.write("data: " + snapshot + "\n\n"))
          throw new Error("BACKPRESSURE");
        last = snapshot;
      });
      await wait(250);
    }
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    const { headers, method, url: path = "" } = req;
    const post = method === "POST";
    if (
      !(req.socket instanceof TLSSocket && req.socket.encrypted) ||
      headers.host !== url.host ||
      (method !== "GET" && !post) ||
      (headers.origin !== undefined && headers.origin !== origin) ||
      (post &&
        (headers.origin !== origin ||
          headers["content-type"] !== "application/json"))
    )
      throw new Error("DENIED");

    const token = sessionCookie(req);
    const supplied = headers["x-office-csrf"];
    if (post && path === "/login") {
      if (supplied !== "login") throw new Error("DENIED");
      const { code } = signIn.parse(await body(req));
      const fresh = await sessions.login(code, ttlSeconds, token);
      res.setHeader("Set-Cookie", header(fresh, ttlSeconds));
      return reply(res, 200, { csrf: csrf(fresh) });
    }
    if (!token) throw new Error("DENIED");
    if (
      post &&
      (typeof supplied !== "string" ||
        !/^[a-zA-Z0-9_-]{43}$/.test(supplied) ||
        !timingSafeEqual(Buffer.from(supplied), Buffer.from(csrf(token))))
    )
      throw new Error("DENIED");

    if (!post && path === "/session") {
      await sessions.check(token);
      return reply(res, 200, { csrf: csrf(token) });
    }
    if (post && path === "/logout") {
      z.strictObject({}).parse(await body(req));
      await sessions.logout(token);
      res.setHeader("Set-Cookie", header("", 0));
      return reply(res, 204);
    }
    const floors = /^\/projects\/([^/]+)\/floors$/.exec(path);
    if (floors) {
      try {
        const result = await sessions.floors(
          token,
          accessId.parse(floors[1]),
          post ? await body(req) : undefined,
        );
        if (!post) res.setHeader("X-Office-CSRF", csrf(token));
        return reply(res, 200, result);
      } catch (error) {
        if (error instanceof Error && error.message === "CONFLICT")
          return reply(res, 409);
        throw error;
      }
    }
    const match =
      /^\/projects\/([^/]+)\/(threads|runs)(?:\/([^/]+)(?:\/(messages|events))?)?$/.exec(
        path,
      );
    if (!match) {
      // Las rutas adicionales de confianza comparten las comprobaciones de
      // origen, sesión y afiliación. Solo se responde después de confirmar.
      const extra = /^\/projects\/([^/]+)\/(.+)$/.exec(path);
      if (!extension || !extra) throw new Error("DENIED");
      const projectId = accessId.parse(extra[1]);
      const input = post ? await body(req) : undefined;
      const result = await sessions.authorized(
        token,
        projectId,
        (db, [, , userId, sessionHash], role, verifyRole) =>
          extension({
            db,
            workspaceId,
            projectId,
            userId,
            sessionHash,
            role,
            verifyRole,
            route: extra[2]!,
            post,
            input,
          }),
      );
      if ("svg" in result) {
        res.writeHead(200, {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Content-Security-Policy":
            "default-src 'none'; frame-ancestors 'none'; sandbox",
        });
        res.end(result.svg);
        return;
      }
      return reply(res, 200, result.json);
    }
    const [, id, kind, raw, suffix] = match;
    const project = accessId.parse(id);
    const ref = z.uuidv4().optional().parse(raw);
    if (kind === "runs") {
      if (!post && ref && suffix === "events")
        return stream(res, token, project, ref);
      throw new Error("DENIED");
    }
    if (!post && !suffix) {
      const result = ref
        ? await sessions.read(token, project, ref)
        : await sessions.list(token, project);
      return reply(res, 200, result);
    }
    if (post && (!ref || suffix === "messages")) {
      const { text } = message.parse(await body(req));
      const created = await sessions.write(token, project, text, ref);
      return ref ? reply(res, 204) : reply(res, 201, created);
    }
    throw new Error("DENIED");
  }

  return async function handler(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    try {
      await route(req, res);
    } catch {
      req.resume();
      if (!res.headersSent) res.writeHead(403);
      res.end();
    }
  };
}
