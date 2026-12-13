import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";

export async function transaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let finished = false;
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    finished = true;
    return result;
  } catch (error) {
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
].map((sql) => ({
  sql,
  checksum: createHash("sha256").update(sql).digest("hex"),
}));

export async function migrate(pool: Pool, target = migrations.length) {
  if (!Number.isInteger(target) || target < 1 || target > migrations.length)
    throw new Error("INVALID_MIGRATION_TARGET");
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
    const { rows } = await db.query(
      "SELECT version, checksum FROM office.migrations ORDER BY version",
    );
    if (
      rows.length > target ||
      rows.some(
        (row, i) =>
          row.version !== i + 1 || row.checksum !== migrations[i]?.checksum,
      )
    )
      throw new Error("MIGRATION_MISMATCH");

    for (const [i, migration] of migrations.slice(0, target).entries()) {
      if (i < rows.length) continue;
      await db.query(migration.sql);
      await db.query(
        "INSERT INTO office.migrations (version, checksum) VALUES ($1, $2)",
        [i + 1, migration.checksum],
      );
    }
  });
}
