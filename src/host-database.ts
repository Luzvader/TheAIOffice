// Las tres operaciones comparten la definición de base vacía. Detectar
// también objetos en public, esquemas sin tablas y objetos grandes.
export function guardDatabase(action: "init" | "backup" | "restore") {
  return `
    DO $check$
    DECLARE
      installed boolean := to_regnamespace('office') IS NOT NULL;
    BEGIN
      IF EXISTS (SELECT FROM pg_namespace WHERE nspname NOT IN
         ('office','public','pg_catalog','pg_toast','information_schema') AND nspname !~ '^pg_(toast_)?temp_[0-9]+$')
         OR EXISTS (SELECT FROM pg_depend WHERE refclassid='pg_namespace'::regclass
                    AND refobjid=to_regnamespace('public'))
         OR EXISTS (SELECT FROM pg_extension WHERE extname <> 'plpgsql')
         OR EXISTS (SELECT FROM pg_largeobject_metadata)
         OR (installed AND ${action === "restore"})
         OR (NOT installed AND ${action === "backup"})
      THEN RAISE EXCEPTION 'DATABASE_IN_USE'; END IF;

      IF installed THEN
        IF to_regclass('office.host_profiles') IS NULL
           OR to_regclass('office.host_codes') IS NULL
           OR to_regclass('office.vault_challenges') IS NULL
           OR to_regclass('office.web_sessions') IS NULL
        THEN RAISE EXCEPTION 'UNKNOWN_DATABASE'; END IF;
        PERFORM 1 FROM office.module_migrations WHERE name='host' AND version=1;
        IF NOT FOUND THEN RAISE EXCEPTION 'UNKNOWN_DATABASE'; END IF;
      END IF;
    END $check$;`;
}
