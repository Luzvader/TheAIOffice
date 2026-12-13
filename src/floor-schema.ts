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
  ]);
}
