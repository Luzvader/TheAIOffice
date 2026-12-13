import { randomBytes, timingSafeEqual } from "node:crypto";
import { createInterface } from "node:readline";
import { PassThrough, Writable } from "node:stream";
import { createModel } from "../src/model-provider.ts";
import { createAssistant } from "../src/assistant.ts";

export async function readKey(input = process.stdin, output = process.stderr) {
  if (!input.isTTY) throw new Error("LOCKED");
  const mute = new Writable({
    write(chunk, encoding, done) {
      done();
    },
  });
  // readline instala un lector de teclas. Al terminar solo se descarta este canal.
  const source = new PassThrough();
  const raw = Boolean(input.isRaw);
  const terminal = createInterface({
    input: source,
    output: mute,
    terminal: true,
    historySize: 0,
  });
  try {
    input.setRawMode(true);
    input.pipe(source);
    output.write("Clave temporal de NVIDIA (oculta, Intro para continuar) · ");
    return await new Promise((resolve, reject) => {
      terminal.once("line", resolve);
      const cancel = () => reject(new Error("CANCELLED"));
      terminal.once("SIGINT", cancel);
      terminal.once("close", cancel);
    });
  } finally {
    input.unpipe(source);
    input.setRawMode(raw);
    terminal.close();
    source.destroy();
    mute.end();
    output.write("\n");
  }
}

export async function configureAssistant(args, env, ask = readKey) {
  const flags = [...args];
  const port = /^\d{1,5}$/.test(flags[0]) ? Number(flags.shift()) : 4174;
  if (port > 65535) throw new Error("INVALID");
  if (!flags.length) return { port };
  if (flags.length === 1 && flags[0] === "--nvidia") {
    const key = env.NVIDIA_API_KEY || (await ask());
    return { port, model: createModel({ id: "nvidia", key }) };
  }
  if (
    flags.length !== 2 ||
    !["--ollama", "--lm-studio", "--agent"].includes(flags[0])
  )
    throw new Error("INVALID");
  const id = flags[0].slice(2);
  const config = { id, model: flags[1] };
  if (id === "agent" && env.OFFICE_AGENT_TOKEN)
    config.key = env.OFFICE_AGENT_TOKEN;
  if (id === "lm-studio" && env.LM_STUDIO_API_TOKEN)
    config.key = env.LM_STUDIO_API_TOKEN;
  return { port, model: createModel(config) };
}

async function body(req) {
  const limit = 128 * 1024;
  if (
    !/^application\/json(?:;\s*charset=utf-8)?$/i.test(
      req.headers["content-type"] ?? "",
    ) ||
    Number(req.headers["content-length"]) > limit
  )
    throw new Error("INVALID");
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > limit) throw new Error();
      chunks.push(chunk);
    }
    const value = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error();
    return value;
  } catch {
    throw new Error("INVALID");
  }
}
const codes = new Map([
  ["INVALID", 400],
  ["LOCKED", 403],
  ["EXPIRED", 409],
  ["BUSY", 409],
  ["LIMIT", 429],
  ["AUTH", 502],
  ["RATE_LIMIT", 429],
  ["TIMEOUT", 504],
  ["INVALID_RESPONSE", 502],
  ["CANCELLED", 409],
  ["UNAVAILABLE", 503],
]);

// Enlace de acceso temporal para el propietario que ha iniciado el proceso.
// El fragmento no se envía al pedir el HTML. No se crean cookies.
export function createAssistantAPI(model) {
  const assistant = createAssistant(model);
  const access = model ? randomBytes(32).toString("base64url") : undefined;
  let closed = false;
  function authorized(token) {
    return (
      !closed &&
      access &&
      typeof token === "string" &&
      Buffer.byteLength(token) === access.length &&
      timingSafeEqual(Buffer.from(access), Buffer.from(token))
    );
  }
  async function handle(req, res, port) {
    const address = port === 80 ? "127.0.0.1" : "127.0.0.1:" + port;
    const origin = "http://" + address;
    const config = req.method === "GET" && req.url === "/assistant/config";
    const post =
      req.method === "POST" &&
      req.headers.origin === origin &&
      ["/assistant/prepare", "/assistant/run"].includes(req.url);
    const site = req.headers["sec-fetch-site"];
    if (
      req.headers.host !== address ||
      (!config && !post) ||
      (req.headers.origin && req.headers.origin !== origin) ||
      (site && site !== "same-origin")
    )
      return res.writeHead(404).end();
    const respond = (status, value) => {
      if (res.destroyed) return;
      res
        .writeHead(status, {
          "Cache-Control": "no-store",
          "Content-Type": "application/json; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
          "Cross-Origin-Resource-Policy": "same-origin",
          "Content-Security-Policy":
            "default-src 'none'; frame-ancestors 'none'",
        })
        .end(JSON.stringify(value));
    };
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.once("close", cancel);
    try {
      const token = req.headers["x-office-session"];
      if (config)
        return respond(200, {
          connection: authorized(token) ? model.info : null,
        });
      const data = await body(req);
      if (data.provider !== "builtin" && !authorized(token))
        throw new Error("LOCKED");
      if (req.url === "/assistant/prepare")
        return respond(200, assistant.prepare(data));
      return respond(200, await assistant.run(data, controller.signal));
    } catch (error) {
      req.resume();
      const code = codes.has(error?.message) ? error.message : "UNAVAILABLE";
      respond(codes.get(code), { error: code });
    } finally {
      res.off("close", cancel);
    }
  }
  function revoke() {
    closed = true;
    assistant.revoke();
  }
  return { handle, access, revoke };
}
