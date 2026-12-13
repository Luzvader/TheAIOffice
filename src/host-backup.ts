import { execFileSync } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { join } from "node:path";
import type { databaseSettings } from "./private-host.ts";

type Database = ReturnType<typeof databaseSettings>;
export const dumpLimit = 32 * 1024 * 1024;
const format = Buffer.from("office-v1\n");

function postgres(
  db: Database,
  tool: "pg_dump" | "psql",
  args: string[],
  input?: Buffer,
) {
  // La conexión de libpq debe apuntar al mismo socket que la de Node.
  const env = {
    PATH: process.env.PATH,
    PGHOST: db.host,
    PGPORT: String(db.port),
    PGUSER: db.user,
    PGDATABASE: db.database,
    PGCONNECT_TIMEOUT: "5",
  };
  const bin = execFileSync("pg_config", ["--bindir"], {
    env,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
  return execFileSync(join(bin, tool), ["-w", ...args], {
    env,
    input,
    stdio: "pipe",
    maxBuffer: dumpLimit,
    timeout: 60000,
  });
}

export function backup(db: Database, key: Buffer) {
  const input = postgres(db, "pg_dump", [
    "--schema=office",
    "--no-owner",
    "--no-privileges",
    "--exclude-table-data=office.host_codes",
    "--exclude-table-data=office.vault_challenges",
  ]);
  try {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(format);
    const encrypted = Buffer.concat([cipher.update(input), cipher.final()]);
    return Buffer.concat([format, iv, cipher.getAuthTag(), encrypted]);
  } finally {
    input.fill(0);
  }
}

// El destino se comprueba dentro de la misma transacción que la importación.
// También se rechazan esquemas vacíos adicionales y objetos en public.
const emptyDatabase = `
  DO $$ BEGIN
    IF EXISTS (SELECT FROM pg_namespace WHERE nspname NOT IN
       ('public','pg_catalog','pg_toast','information_schema') AND nspname !~ '^pg_(toast_)?temp_[0-9]+$')
       OR EXISTS (SELECT FROM pg_depend WHERE refclassid='pg_namespace'::regclass
                  AND refobjid=to_regnamespace('public'))
       OR EXISTS (SELECT FROM pg_extension WHERE extname <> 'plpgsql')
       OR EXISTS (SELECT FROM pg_largeobject_metadata)
    THEN RAISE EXCEPTION 'DATABASE_IN_USE'; END IF;
  END $$;`;

export function restore(db: Database, key: Buffer, archive: Buffer) {
  const offset = format.length;
  if (
    !archive.subarray(0, offset).equals(format) ||
    archive.length <= offset + 28
  )
    throw new Error("INVALID_ARCHIVE");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    archive.subarray(offset, offset + 12),
    { authTagLength: 16 },
  );
  decipher.setAAD(format);
  decipher.setAuthTag(archive.subarray(offset + 12, offset + 28));
  const input = decipher.update(archive.subarray(offset + 28));
  try {
    // No exponer ni ejecutar una sola instrucción antes de autenticar el conjunto.
    decipher.final();
    postgres(
      db,
      "psql",
      [
        "-X",
        "-q",
        "-1",
        "-v",
        "ON_ERROR_STOP=1",
        "-c",
        emptyDatabase,
        "-f",
        "-",
        "-c",
        `UPDATE office.web_sessions SET revoked=true;
            DELETE FROM office.host_codes;
            DELETE FROM office.vault_challenges;`,
      ],
      input,
    );
  } finally {
    input.fill(0);
  }
}
