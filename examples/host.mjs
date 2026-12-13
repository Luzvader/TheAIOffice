import {
  existsSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";
import { Pool } from "pg";
import { backup, restore, dumpLimit } from "../src/host-backup.ts";
import { initialize, issueCode } from "../src/host-profiles.ts";
import { databaseSettings, listen } from "../src/private-host.ts";

const env = process.env;
const root = realpathSync(join(import.meta.dirname, ".."));
const [action, ...args] = process.argv.slice(2);

function external(path) {
  if (
    !isAbsolute(path) ||
    !relative(root, realpathSync(path)).startsWith("../")
  )
    throw new Error("EXTERNAL_FILE_REQUIRED");
}

function read(path, secret = true, limit = 65536) {
  external(path);
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > limit || (secret && stat.mode & 0o077))
    throw new Error("INVALID_FILE");
  return readFileSync(path);
}

function write(path, value) {
  external(dirname(path));
  writeFileSync(path, value, { flag: "wx", mode: 0o600, flush: true });
}

async function serve(pool) {
  const assets = new URL("./studio-assets.mjs", import.meta.url);
  const studioAsset = existsSync(assets)
    ? (await import("./studio-assets.mjs")).studioAsset
    : undefined;
  const host = await listen(pool, {
    host: env.OFFICE_HOST,
    port: env.OFFICE_PORT,
    cert: read(env.OFFICE_TLS_CERT, false),
    key: read(env.OFFICE_TLS_KEY),
    studioAsset,
  });
  await new Promise((resolve) => {
    process.once("SIGTERM", resolve);
    process.once("SIGINT", resolve);
    console.log(host.origin);
  });
  await host.stop();
}

async function main() {
  const db = databaseSettings(env);
  if (args.length === 1 && (action === "backup" || action === "restore")) {
    const key = read(env.OFFICE_BACKUP_KEY, true, 32);
    try {
      if (key.length !== 32) throw new Error("INVALID_KEY");
      if (action === "backup") write(args[0], backup(db, key));
      else restore(db, key, read(args[0], true, dumpLimit + 64));
    } finally {
      key.fill(0);
    }
    return;
  }
  const pool = new Pool({
    ...db,
    connectionTimeoutMillis: 3000,
    statement_timeout: 10000,
  });
  pool.on("error", () => console.error("Conexión a la base interrumpida."));
  try {
    if (action === "init" && !args.length) await initialize(pool);
    else if (action === "serve" && !args.length) await serve(pool);
    else if (action === "code" && args.length === 2)
      await issueCode(pool, args[0], (value) => write(args[1], value));
    else throw new Error("INVALID_COMMAND");
  } finally {
    await pool.end();
  }
}

try {
  await main();
} catch {
  const hint = new Map([
    ["init", "inicializar. Comprueba el socket, la base y sus permisos."],
    ["code", "emitir el código. Comprueba el perfil y usa una ruta nueva."],
    ["serve", "arrancar. Comprueba la IP, TLS, el puerto y PostgreSQL."],
    ["backup", "copiar. Comprueba la clave, la base y el archivo de destino."],
    ["restore", "restaurar. Comprueba la copia, su clave y una base vacía."],
  ]);
  console.error(
    "No se pudo " +
      (hint.get(action) ??
        "ejecutar. Usa init, code, serve, backup o restore."),
  );
  process.exitCode = 1;
}
