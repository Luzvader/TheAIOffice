import type { Pool } from "pg";
import { migrateModule } from "./migrations.ts";

export function migrateQueue(pool: Pool) {
  return migrateModule(pool, "queue", [
    `
      -- Sin proyecto ni usuario, la cuota cubre la instalación completa.
      CREATE TABLE office.queue_quotas (
        workspace_id text NOT NULL,
        project_id text,
        user_id text,
        capacity integer NOT NULL CHECK (capacity >= 0),
        available integer NOT NULL CHECK (available BETWEEN 0 AND capacity),
        CHECK (project_id IS NULL OR user_id IS NULL),
        UNIQUE NULLS NOT DISTINCT (workspace_id, project_id, user_id),
        FOREIGN KEY (workspace_id, project_id) REFERENCES office.projects,
        FOREIGN KEY (workspace_id, user_id) REFERENCES office.users
      );

      CREATE TABLE office.queue_attempts (
        workspace_id text NOT NULL,
        project_id text NOT NULL,
        user_id text NOT NULL,
        attempt_id text NOT NULL,
        correlation_id uuid NOT NULL,
        task_id text NOT NULL,
        version integer NOT NULL,
        tokens integer NOT NULL CHECK (tokens > 0),
        state text NOT NULL DEFAULT 'pending'
          CHECK (state IN ('pending','revoked','running','uncertain','settled','cancelled')),
        enqueued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        lease_id uuid,
        expires_at timestamptz,
        used integer CHECK (used BETWEEN 0 AND tokens),
        evidence_id text,
        resolved_by text,
        resolution text CHECK (resolution IN ('settle','reconcile','cancel')),
        PRIMARY KEY (workspace_id, project_id, attempt_id),
        UNIQUE (workspace_id, project_id, correlation_id, task_id, version),
        FOREIGN KEY (workspace_id, project_id, user_id) REFERENCES office.members,
        FOREIGN KEY (workspace_id, project_id, resolved_by) REFERENCES office.members,
        FOREIGN KEY (workspace_id, project_id, correlation_id, task_id, version)
          REFERENCES office.events,
        CHECK ((state IN ('running','uncertain','settled')) = (lease_id IS NOT NULL)),
        CHECK ((lease_id IS NULL) = (expires_at IS NULL)),
        CHECK ((state IN ('settled','cancelled')) = (used IS NOT NULL)),
        CHECK ((used IS NULL) = (resolved_by IS NULL)),
        CHECK ((used IS NULL) = (resolution IS NULL)),
        CHECK ((state = 'settled') = (evidence_id IS NOT NULL))
      );
      CREATE UNIQUE INDEX queue_one_open_attempt
        ON office.queue_attempts (workspace_id,project_id,correlation_id,task_id)
        WHERE state NOT IN ('settled','cancelled');
      CREATE INDEX queue_pending
        ON office.queue_attempts (workspace_id,project_id,user_id,enqueued_at,attempt_id)
        WHERE state = 'pending';

      -- Una nueva alta del mismo usuario no reactiva autorizaciones antiguas.
      CREATE FUNCTION office.revoke_attempts() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE office.queue_attempts
        SET state = CASE WHEN state = 'pending' THEN 'revoked' ELSE 'uncertain' END
        WHERE workspace_id = NEW.workspace_id AND project_id = NEW.project_id
          AND user_id = NEW.user_id AND state IN ('pending','running');
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER queue_revoke AFTER UPDATE OF active ON office.members
        FOR EACH ROW WHEN (OLD.active AND NOT NEW.active)
        EXECUTE FUNCTION office.revoke_attempts();
    `,
  ]);
}
