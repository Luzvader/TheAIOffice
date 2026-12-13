import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";

// Los adaptadores pueden unirse a la misma operación de servidor. Solo el
// propietario abre y confirma la transacción. El contexto caduca al terminar.
const connection = Symbol("transaction");
type Context = { [connection]: PoolClient };
export type Database = Pool | Context;
const active = new WeakMap<PoolClient, Context>();

export function currentTransaction(db: PoolClient) {
  const context = active.get(db);
  if (!context) throw new Error("TRANSACTION_REQUIRED");
  return context;
}

export async function transaction<T>(
  pool: Database,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (connection in pool) {
    const db = pool[connection];
    if (active.get(db) !== pool) throw new Error("TRANSACTION_REQUIRED");
    return work(db);
  }
  const client = await pool.connect();
  let finished = false;
  try {
    await client.query("BEGIN");
    active.set(client, { [connection]: client });
    const result = await work(client);
    active.delete(client);
    await client.query("COMMIT");
    finished = true;
    return result;
  } catch (error) {
    active.delete(client);
    await client.query("ROLLBACK");
    finished = true;
    throw error;
  } finally {
    client.release(!finished);
  }
}

// Añadir al final. Cada posición y su SQL identifican una versión publicada.
const migrations = [
  `
    CREATE TABLE office.users (
      workspace_id text NOT NULL,
      user_id text NOT NULL,
      PRIMARY KEY (workspace_id, user_id)
    );
    CREATE TABLE office.projects (
      workspace_id text NOT NULL,
      project_id text NOT NULL,
      manager_id text NOT NULL,
      PRIMARY KEY (workspace_id, project_id)
    );
    CREATE TABLE office.members (
      workspace_id text NOT NULL,
      project_id text NOT NULL,
      user_id text NOT NULL,
      active boolean NOT NULL DEFAULT true,
      PRIMARY KEY (workspace_id, project_id, user_id),
      FOREIGN KEY (workspace_id, user_id) REFERENCES office.users,
      FOREIGN KEY (workspace_id, project_id) REFERENCES office.projects
    );
    ALTER TABLE office.projects
      ADD FOREIGN KEY (workspace_id, project_id, manager_id)
      REFERENCES office.members DEFERRABLE INITIALLY DEFERRED;
  `,
  `
    CREATE TABLE office.tasks (
      workspace_id text NOT NULL,
      project_id text NOT NULL,
      correlation_id uuid NOT NULL,
      task_id text NOT NULL,
      desk integer NOT NULL CHECK (desk > 0),
      role text NOT NULL,
      version integer NOT NULL CHECK (version > 0),
      PRIMARY KEY (workspace_id, project_id, correlation_id, task_id),
      UNIQUE (workspace_id, project_id, correlation_id, desk),
      FOREIGN KEY (workspace_id, project_id) REFERENCES office.projects
    );
    CREATE TABLE office.events (
      position bigint GENERATED ALWAYS AS IDENTITY,
      workspace_id text NOT NULL,
      project_id text NOT NULL,
      correlation_id uuid NOT NULL,
      task_id text NOT NULL,
      version integer NOT NULL CHECK (version > 0),
      author_id text NOT NULL,
      command_id text NOT NULL,
      action text NOT NULL,
      state text NOT NULL,
      attempt_id text,
      evidence_id text,
      PRIMARY KEY (workspace_id, project_id, correlation_id, task_id, version),
      FOREIGN KEY (workspace_id, project_id, correlation_id, task_id)
        REFERENCES office.tasks,
      FOREIGN KEY (workspace_id, project_id, author_id)
        REFERENCES office.members
    );
  `,
];

// La serie base conserva el registro original. Cada módulo añade su propia serie.
async function applySeries(
  db: PoolClient,
  steps: readonly string[],
  name?: string,
) {
  const { rows } =
    name === undefined
      ? await db.query(
          "SELECT version, checksum FROM office.migrations ORDER BY version",
        )
      : await db.query(
          "SELECT version, checksum FROM office.module_migrations WHERE name = $1 ORDER BY version",
          [name],
        );
  if (rows.length > steps.length) throw new Error("MIGRATION_MISMATCH");
  for (const [i, sql] of steps.entries()) {
    const version = i + 1;
    const checksum = createHash("sha256").update(sql).digest("hex");
    if (i < rows.length) {
      if (rows[i].version !== version || rows[i].checksum !== checksum)
        throw new Error("MIGRATION_MISMATCH");
      continue;
    }
    await db.query(sql);
    if (name === undefined)
      await db.query(
        "INSERT INTO office.migrations (version, checksum) VALUES ($1, $2)",
        [version, checksum],
      );
    else
      await db.query(
        "INSERT INTO office.module_migrations (name, version, checksum) VALUES ($1, $2, $3)",
        [name, version, checksum],
      );
  }
}

async function install(
  pool: Pool,
  target: number,
  extension?: { name: string; steps: readonly string[] },
) {
  await transaction(pool, async (db) => {
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtext('office.migrations'))",
    );
    await db.query(`
      CREATE SCHEMA IF NOT EXISTS office;
      CREATE TABLE IF NOT EXISTS office.migrations (
        version integer PRIMARY KEY,
        checksum text NOT NULL
      );
    `);
    await applySeries(db, migrations.slice(0, target));
    if (extension) {
      await db.query(`
        CREATE TABLE IF NOT EXISTS office.module_migrations (
          name text NOT NULL,
          version integer NOT NULL,
          checksum text NOT NULL,
          PRIMARY KEY (name, version)
        );
      `);
      await applySeries(db, extension.steps, extension.name);
    }
  });
}

export async function migrate(pool: Pool, target = migrations.length) {
  if (!Number.isInteger(target) || target < 1 || target > migrations.length)
    throw new Error("INVALID_MIGRATION_TARGET");
  await install(pool, target);
}

// Solo para SQL estático del servidor, nunca para datos de una petición.
export function migrateModule(
  pool: Pool,
  name: string,
  steps: readonly string[],
) {
  return install(pool, migrations.length, { name, steps });
}
