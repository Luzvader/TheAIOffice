import type { Pool } from "pg";
import { migrateModule } from "./migrations.ts";

export function migrateFloors(pool: Pool) {
  return migrateModule(pool, "floors", [
    `
    CREATE TABLE office.floors (
      workspace_id text NOT NULL,
      project_id text NOT NULL,
      floor integer NOT NULL CHECK (floor >= 0),
      name text NOT NULL,
      PRIMARY KEY (workspace_id, project_id, floor),
      UNIQUE (workspace_id, project_id, name),
      FOREIGN KEY (workspace_id, project_id) REFERENCES office.projects
    );
    INSERT INTO office.floors
      SELECT workspace_id, project_id, 0, 'Principal' FROM office.projects;

    CREATE FUNCTION office.open_main_floor() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      INSERT INTO office.floors VALUES (NEW.workspace_id, NEW.project_id, 0, 'Principal');
      RETURN NEW;
    END $$;
    CREATE TRIGGER main_floor AFTER INSERT ON office.projects
      FOR EACH ROW EXECUTE FUNCTION office.open_main_floor();

    CREATE TABLE office.floor_grants (
      workspace_id text NOT NULL,
      project_id text NOT NULL,
      floor integer NOT NULL,
      user_id text NOT NULL,
      rights text[] NOT NULL CHECK (rights <@ ARRAY['create','work','review']),
      PRIMARY KEY (workspace_id, project_id, floor, user_id),
      FOREIGN KEY (workspace_id, project_id, floor) REFERENCES office.floors,
      FOREIGN KEY (workspace_id, project_id, user_id) REFERENCES office.members
    );
    CREATE FUNCTION office.withdraw_floors() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      DELETE FROM office.floor_grants WHERE workspace_id = NEW.workspace_id
        AND project_id = NEW.project_id AND user_id = NEW.user_id;
      RETURN NEW;
    END $$;
    CREATE TRIGGER withdraw_floors AFTER UPDATE OF active ON office.members
      FOR EACH ROW WHEN (NOT NEW.active) EXECUTE FUNCTION office.withdraw_floors();

    CREATE TABLE office.floor_items (
      workspace_id text NOT NULL,
      project_id text NOT NULL,
      floor integer NOT NULL,
      id uuid NOT NULL,
      position bigint GENERATED ALWAYS AS IDENTITY,
      title text NOT NULL,
      scope text NOT NULL,
      objective boolean NOT NULL,
      author text NOT NULL,
      worker text,
      reviewer text,
      note text,
      state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','running','review','done')),
      version integer NOT NULL DEFAULT 1 CHECK (version > 0),
      PRIMARY KEY (workspace_id, project_id, id),
      FOREIGN KEY (workspace_id, project_id, floor) REFERENCES office.floors,
      FOREIGN KEY (workspace_id, project_id, author) REFERENCES office.members,
      FOREIGN KEY (workspace_id, project_id, worker) REFERENCES office.members,
      FOREIGN KEY (workspace_id, project_id, reviewer) REFERENCES office.members,
      CHECK (reviewer IS DISTINCT FROM worker OR reviewer IS NULL)
    );
    CREATE UNIQUE INDEX open_floor_scope ON office.floor_items
      (workspace_id, project_id, scope) WHERE state <> 'done';
  `,
    `
      DROP INDEX office.open_floor_scope;
      CREATE UNIQUE INDEX open_floor_scope ON office.floor_items
        (workspace_id, project_id, floor, scope) WHERE state <> 'done';
    `,
    `
      ALTER TABLE office.floors
        ADD COLUMN specialty text,
        ADD COLUMN operator_id text,
        ADD COLUMN category text CHECK (category IN ('supplier','subcontractor')),
        ADD COLUMN expires_at timestamptz,
        ADD CHECK ((category IS NULL) = (expires_at IS NULL)),
        ADD FOREIGN KEY (workspace_id,project_id,operator_id) REFERENCES office.members;
      -- En plantas existentes solo se puede inferir un operador inequívoco.
      UPDATE office.floors f SET operator_id = g.member FROM (
        SELECT workspace_id,project_id,floor,min(user_id) AS member
        FROM office.floor_grants WHERE 'work'=ANY(rights) AND floor>0
        GROUP BY workspace_id,project_id,floor HAVING count(*)=1
      ) g WHERE (f.workspace_id,f.project_id,f.floor)=(g.workspace_id,g.project_id,g.floor);

      ALTER TABLE office.floor_items ADD COLUMN kind text NOT NULL DEFAULT 'task'
        CHECK (kind IN ('task','todo','directive'));

      CREATE TABLE office.provider_requests (
        workspace_id text NOT NULL,
        project_id text NOT NULL,
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        name text NOT NULL,
        specialty text NOT NULL,
        category text NOT NULL CHECK (category IN ('supplier','subcontractor')),
        hours integer NOT NULL CHECK (hours BETWEEN 1 AND 8760),
        member text,
        requested_by text NOT NULL,
        decision boolean,
        decided_at timestamptz,
        PRIMARY KEY (workspace_id,project_id,id),
        FOREIGN KEY (workspace_id,project_id,member) REFERENCES office.members,
        FOREIGN KEY (workspace_id,project_id,requested_by) REFERENCES office.members
      );
      CREATE UNIQUE INDEX pending_provider ON office.provider_requests
        (workspace_id,project_id,name) WHERE decision IS NULL;

      CREATE TABLE office.floor_changes (
        workspace_id text NOT NULL,
        project_id text NOT NULL,
        id uuid NOT NULL DEFAULT gen_random_uuid(),
        item_id uuid NOT NULL,
        floor integer NOT NULL CHECK (floor>0),
        version integer NOT NULL,
        manager_id text NOT NULL,
        worker text NOT NULL,
        operator_id text,
        original text NOT NULL,
        title text,
        consented_at timestamptz,
        status text NOT NULL DEFAULT 'pending'
          CHECK (status IN ('pending','rejected','applied','stale')),
        decided_at timestamptz,
        PRIMARY KEY (workspace_id,project_id,id),
        FOREIGN KEY (workspace_id,project_id,item_id) REFERENCES office.floor_items,
        FOREIGN KEY (workspace_id,project_id,floor) REFERENCES office.floors,
        FOREIGN KEY (workspace_id,project_id,manager_id) REFERENCES office.members,
        FOREIGN KEY (workspace_id,project_id,worker) REFERENCES office.members,
        FOREIGN KEY (workspace_id,project_id,operator_id) REFERENCES office.members
      );
      CREATE UNIQUE INDEX pending_floor_change ON office.floor_changes
        (workspace_id,project_id,item_id) WHERE status='pending';

      -- Una realta no restaura el consentimiento de una concesión anterior.
      CREATE FUNCTION office.invalidate_floor_consent() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE office.floor_changes SET status='stale', decided_at=clock_timestamp()
        WHERE workspace_id=OLD.workspace_id AND project_id=OLD.project_id
          AND floor=OLD.floor AND operator_id=OLD.user_id AND status='pending';
        RETURN OLD;
      END $$;
      CREATE TRIGGER invalidate_floor_consent AFTER UPDATE OR DELETE ON office.floor_grants
        FOR EACH ROW EXECUTE FUNCTION office.invalidate_floor_consent();
      CREATE FUNCTION office.withdraw_provider_requests() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE office.provider_requests SET decision=false, decided_at=clock_timestamp()
        WHERE workspace_id=NEW.workspace_id AND project_id=NEW.project_id
          AND member=NEW.user_id AND decision IS NULL;
        RETURN NEW;
      END $$;
      CREATE TRIGGER withdraw_provider_requests AFTER UPDATE OF active ON office.members
        FOR EACH ROW WHEN (NOT NEW.active) EXECUTE FUNCTION office.withdraw_provider_requests();
    `,
    `
      ALTER TABLE office.floors
        ADD COLUMN agent_limit integer NOT NULL DEFAULT 12,
        ADD COLUMN agent_teams text[] NOT NULL DEFAULT '{}',
        ADD CONSTRAINT floor_capacity CHECK (
          agent_limit BETWEEN 8 AND 100
          AND cardinality(agent_teams) + 8 <= agent_limit
          AND array_position(agent_teams, NULL) IS NULL
        );
    `,
  ]);
}
