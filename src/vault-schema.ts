import type { Pool } from "pg";
import { migrateModule } from "./migrations.ts";
import { migrateIdentity } from "./sessions.ts";

export async function migrateVault(pool: Pool) {
  await migrateIdentity(pool);
  await migrateModule(pool, "vault", [
    `
      CREATE TABLE office.vault_versions (
        workspace_id text PRIMARY KEY,
        version integer NOT NULL CHECK (version > 0),
        verifier bytea NOT NULL CHECK (octet_length(verifier) = 32)
      );

      CREATE TABLE office.vault_entries (
        workspace_id text NOT NULL REFERENCES office.vault_versions,
        id uuid NOT NULL,
        owner_id text NOT NULL,
        version integer NOT NULL CHECK (version > 0),
        iv bytea NOT NULL CHECK (octet_length(iv) = 12),
        ciphertext bytea NOT NULL CHECK (octet_length(ciphertext) BETWEEN 1 AND 16384),
        tag bytea NOT NULL CHECK (octet_length(tag) = 16),
        PRIMARY KEY (workspace_id, id),
        FOREIGN KEY (workspace_id, owner_id) REFERENCES office.users
      );
      CREATE INDEX vault_owner ON office.vault_entries (workspace_id, owner_id);

      CREATE TABLE office.vault_challenges (
        workspace_id text NOT NULL,
        session_hash text NOT NULL,
        actor_id text NOT NULL,
        digest text NOT NULL,
        expires_at timestamptz NOT NULL,
        PRIMARY KEY (workspace_id, session_hash),
        FOREIGN KEY (workspace_id, session_hash, actor_id)
          REFERENCES office.web_sessions (workspace_id, session_hash, user_id)
      );

      CREATE TABLE office.vault_audit (
        position bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        workspace_id text NOT NULL,
        actor_id text,
        entry_id uuid,
        action text NOT NULL CHECK (action IN ('seal','list','challenge','reveal','rotate','revoke')),
        authority text NOT NULL CHECK (authority IN ('none','owner','admin','permission','recovery','session')),
        allowed boolean NOT NULL
      );
    `,
  ]);
}
