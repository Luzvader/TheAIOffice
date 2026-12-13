import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { migrateModule, transaction } from "./migrations.ts";
import { migrate } from "./postgres.ts";
import { migrateFloors } from "./floors.ts";
import { migrateProduct } from "./product.ts";
import { migrateVault } from "./postgres-vault.ts";
import { guardDatabase } from "./host-database.ts";
import type { Provider } from "./sessions.ts";

const workspaceId = "ensayo";

export async function initialize(pool: Pool) {
  // Serializar dos arranques aunque cada serie tenga su propia transacción.
  await transaction(pool, async (db) => {
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtext('office.host.init'))",
    );
    await db.query(guardDatabase("init"));
    await install(pool);
  });
}

async function install(pool: Pool) {
  await migrate(pool);
  await migrateProduct(pool);
  await migrateVault(pool);
  await migrateFloors(pool);

  // La carga inicial se registra una sola vez. Un reinicio o una restauración
  // deben respetar bajas, cambios de rol y saldos ya gastados.
  await migrateModule(pool, "host", [
    `
    LOCK TABLE office.users IN SHARE ROW EXCLUSIVE MODE;
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM office.users) THEN
        RAISE EXCEPTION 'DATABASE_IN_USE';
      END IF;
    END $$;

    CREATE TABLE office.host_profiles (
      workspace_id text NOT NULL,
      user_id text NOT NULL,
      role text NOT NULL CHECK (role IN ('manager','member')),
      PRIMARY KEY (workspace_id,user_id),
      FOREIGN KEY (workspace_id,user_id) REFERENCES office.users
    );
    CREATE TABLE office.host_codes (
      workspace_id text NOT NULL,
      user_id text NOT NULL,
      digest text NOT NULL UNIQUE,
      expires_at timestamptz NOT NULL,
      PRIMARY KEY (workspace_id,user_id),
      FOREIGN KEY (workspace_id,user_id) REFERENCES office.host_profiles ON DELETE CASCADE
    );

    INSERT INTO office.users VALUES ('ensayo','ines'), ('ensayo','leo');
    INSERT INTO office.host_profiles VALUES
      ('ensayo','ines','manager'), ('ensayo','leo','member');
    INSERT INTO office.projects VALUES
      ('ensayo','portal','ines'), ('ensayo','web','ines');
    INSERT INTO office.members (workspace_id,project_id,user_id)
      SELECT workspace_id,project_id,user_id
      FROM office.projects JOIN office.host_profiles USING (workspace_id);
    INSERT INTO office.queue_quotas (workspace_id,project_id,user_id,capacity,available)
      VALUES ('ensayo',NULL,NULL,100,100),
             ('ensayo','portal',NULL,100,100), ('ensayo','web',NULL,100,100),
             ('ensayo',NULL,'ines',100,100), ('ensayo',NULL,'leo',100,100);
  `,
  ]);
}

function digest(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

export async function issueCode(
  pool: Pool,
  user: string,
  deliver: (code: string) => void,
) {
  const code = randomBytes(32).toString("base64url");
  await transaction(pool, async (db) => {
    await db.query(
      `INSERT INTO office.host_codes (workspace_id,user_id,digest,expires_at)
       VALUES ($1,$2,$3,clock_timestamp()+interval '5 minutes')
       ON CONFLICT (workspace_id,user_id)
       DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at`,
      [workspaceId, user, digest(code)],
    );
    // No invalidar el código anterior si el archivo de destino ya existe.
    deliver(code);
  });
}

export function localProfiles(pool: Pool): Provider & { workspaceId: string } {
  return {
    workspaceId,
    async exchange(code) {
      // RETURNING se evalúa tras tomar el bloqueo, incluso si hubo que esperar.
      const { rows } = await pool.query(
        `DELETE FROM office.host_codes WHERE workspace_id=$1 AND digest=$2
          RETURNING user_id, expires_at>clock_timestamp() AS valid`,
        [workspaceId, digest(code)],
      );
      if (!rows[0]?.valid) throw new Error("DENIED");
      return { workspaceId, userId: rows[0].user_id, mfa: false };
    },
    async resolveRole(space, user, signal) {
      signal.throwIfAborted();
      const db = await pool.connect();
      let released = false;
      function abort() {
        released = true;
        db.release(true);
      }
      try {
        signal.throwIfAborted();
        signal.addEventListener("abort", abort, { once: true });
        const { rows } = await db.query(
          "SELECT role FROM office.host_profiles WHERE workspace_id=$1 AND user_id=$2",
          [space, user],
        );
        return rows[0]?.role ?? null;
      } finally {
        signal.removeEventListener("abort", abort);
        if (!released) db.release();
      }
    },
  };
}
