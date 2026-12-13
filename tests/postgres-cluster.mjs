import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

// Este módulo se carga en el proceso aislado de node --test.
for (const name of Object.keys(process.env)) {
  if (name.startsWith("PG")) delete process.env[name];
}
const { Pool } = await import("pg");
const bin = execFileSync("pg_config", ["--bindir"], {
  encoding: "utf8",
}).trim();

function run(program, ...args) {
  return execFileSync(join(bin, program), args, { encoding: "utf8" });
}

export function startCluster() {
  if (!/\b16\./.test(run("postgres", "--version")))
    throw new Error("Se necesita PostgreSQL 16 en PATH");
  const host = mkdtempSync("/tmp/office-pg-");
  const data = join(host, "data");
  const user = "office_test";
  const socket = ["-h", host, "-U", user, "-p", "5432", "-w"];
  let next = 0;

  function stop() {
    if (existsSync(join(data, "postmaster.pid")))
      run("pg_ctl", "-D", data, "-m", "fast", "-w", "stop");
    rmSync(host, { recursive: true, force: true });
  }
  try {
    run(
      "initdb",
      "-D",
      data,
      "-U",
      user,
      "--no-locale",
      "-E",
      "UTF8",
      "--auth-local=trust",
      "--auth-host=reject",
      "--no-sync",
    );
    run(
      "pg_ctl",
      "-D",
      data,
      "-o",
      `-k ${host} -h ''`,
      "-l",
      join(host, "server.log"),
      "-w",
      "start",
    );
  } catch (error) {
    stop();
    throw error;
  }

  return {
    stop,
    database(t, source) {
      const database = "office_" + ++next;
      run("createdb", ...socket, database);
      if (source) {
        const archive = join(host, database + ".dump");
        run(
          "pg_dump",
          ...socket,
          "-Fc",
          "-f",
          archive,
          source.options.database,
        );
        run("pg_restore", ...socket, "-1", "-d", database, archive);
      }
      const pool = new Pool({ host, user, database, port: 5432 });
      // pool.end() puede resolverse antes de que se cierren los sockets.
      // Registrar cada cierre desde la conexión evita perder eventos tempranos.
      const closures = [];
      pool.on("connect", (client) => {
        closures.push(new Promise((resolve) => client.once("end", resolve)));
      });
      t.after(async () => {
        await pool.end();
        await Promise.all(closures);
      });
      return pool;
    },
  };
}
