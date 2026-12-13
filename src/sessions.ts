import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { accessId } from "./access.ts";
import { sceneDesk } from "./postgres.ts";
import { migrateModule, transaction } from "./migrations.ts";

export function migrateIdentity(pool: Pool) {
  return migrateModule(pool, "identity", [
    `
    CREATE TABLE office.web_sessions (
      workspace_id text NOT NULL,
      session_hash text NOT NULL,
      user_id text NOT NULL,
      mfa boolean NOT NULL,
      expires_at timestamptz NOT NULL,
      revoked boolean NOT NULL DEFAULT false,
      PRIMARY KEY (workspace_id, session_hash),
      UNIQUE (workspace_id, session_hash, user_id),
      FOREIGN KEY (workspace_id, user_id) REFERENCES office.users
    );
    CREATE TABLE office.private_threads (
      workspace_id text NOT NULL,
      project_id text NOT NULL,
      user_id text NOT NULL,
      session_hash text NOT NULL,
      thread_id uuid PRIMARY KEY,
      FOREIGN KEY (workspace_id, project_id, user_id) REFERENCES office.members,
      FOREIGN KEY (workspace_id, session_hash, user_id) REFERENCES office.web_sessions (workspace_id, session_hash, user_id)
    );
    CREATE INDEX private_owner ON office.private_threads
      (workspace_id, project_id, user_id, session_hash);
    CREATE TABLE office.private_messages (
      thread_id uuid NOT NULL REFERENCES office.private_threads,
      position bigint GENERATED ALWAYS AS IDENTITY,
      body text NOT NULL,
      PRIMARY KEY (thread_id, position)
    );
  `,
  ]);
}

export async function revokeSessions(
  pool: Pool,
  workspaceId: string,
  userId: string,
) {
  await pool.query(
    "UPDATE office.web_sessions SET revoked = true WHERE workspace_id = $1 AND user_id = $2",
    [accessId.parse(workspaceId), accessId.parse(userId)],
  );
}

export type Provider = {
  // Valida y consume un código de un solo uso. Solo el proveedor acredita el MFA.
  exchange(code: string): Promise<unknown>;
  resolveRole(workspaceId: string, userId: string): Promise<unknown>;
};

const identity = z.strictObject({
  workspaceId: accessId,
  userId: accessId,
  mfa: z.boolean(),
});
const scene = z.array(sceneDesk);
const role = z.enum(["admin", "manager", "member"]);
const owner = `workspace_id = $1 AND project_id = $2 AND user_id = $3
               AND session_hash = $4`;
const valid =
  "workspace_id = $1 AND session_hash = $2 AND NOT revoked AND expires_at > clock_timestamp()";

function hash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function createSessions(
  pool: Pool,
  workspaceId: string,
  provider: Provider,
) {
  async function checkRole(userId: string, mfa: boolean) {
    const current = role.parse(await provider.resolveRole(workspaceId, userId));
    if (current === "admin" && mfa !== true) throw new Error("DENIED");
  }

  async function login(code: string, ttl: number, previous?: string) {
    const claims = identity.parse(await provider.exchange(code));
    if (claims.workspaceId !== workspaceId) throw new Error("DENIED");
    const { userId, mfa } = claims;
    await checkRole(userId, mfa);
    const token = randomBytes(32).toString("base64url");
    await transaction(pool, async (db) => {
      await db.query(
        "INSERT INTO office.users (workspace_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
        [workspaceId, userId],
      );
      if (previous)
        await db.query(
          "UPDATE office.web_sessions SET revoked = true WHERE workspace_id = $1 AND session_hash = $2",
          [workspaceId, hash(previous)],
        );
      await db.query(
        `INSERT INTO office.web_sessions (workspace_id,session_hash,user_id,mfa,expires_at)
         VALUES ($1,$2,$3,$4,clock_timestamp() + $5 * interval '1 second')`,
        [workspaceId, hash(token), userId, mfa, ttl],
      );
    });
    return token;
  }

  async function logout(token: string) {
    const result = await pool.query(
      `UPDATE office.web_sessions SET revoked = true WHERE ${valid}`,
      [workspaceId, hash(token)],
    );
    if (!result.rowCount) throw new Error("DENIED");
  }

  // Los bloqueos de lectura se mantienen hasta terminar cada operación, incluso
  // durante la escritura de un evento. No se retienen entre sondeos.
  function authorized<T>(
    token: string,
    project: string | null,
    work: (
      db: PoolClient,
      scope: string[],
      revision: string | null,
    ) => Promise<T>,
  ) {
    return transaction(pool, async (db) => {
      const digest = hash(token);
      const {
        rows: [session],
      } = await db.query(
        `SELECT user_id,mfa FROM office.web_sessions WHERE ${valid} FOR SHARE`,
        [workspaceId, digest],
      );
      if (!session) throw new Error("DENIED");
      const user = session.user_id;
      let revision: string | null = null;
      if (project !== null) {
        const membership = await db.query(
          `SELECT xmin::text AS revision FROM office.members
           WHERE workspace_id = $1 AND project_id = $2 AND user_id = $3 AND active FOR SHARE`,
          [workspaceId, project, user],
        );
        if (!membership.rowCount) throw new Error("DENIED");
        revision = membership.rows[0].revision;
      }
      await checkRole(user, session.mfa);
      // El bloqueo de afiliación o el proveedor pueden haber consumido el plazo.
      const current = await db.query(
        `SELECT 1 FROM office.web_sessions WHERE ${valid}`,
        [workspaceId, digest],
      );
      if (!current.rowCount) throw new Error("DENIED");
      return work(db, [workspaceId, project ?? "", user, digest], revision);
    });
  }

  function check(token: string) {
    return authorized(token, null, async () => {});
  }

  function list(token: string, project: string) {
    return authorized(token, project, async (db, scope) => {
      const { rows } = await db.query(
        `SELECT thread_id FROM office.private_threads WHERE ${owner} ORDER BY thread_id`,
        scope,
      );
      return { threads: rows.map((row) => row.thread_id) };
    });
  }

  function read(token: string, project: string, thread: string) {
    return authorized(token, project, async (db, scope) => {
      const { rows } = await db.query(
        `SELECT body FROM office.private_threads JOIN office.private_messages USING (thread_id)
         WHERE ${owner} AND thread_id = $5 ORDER BY position`,
        [...scope, thread],
      );
      if (!rows.length) throw new Error("DENIED");
      return { messages: rows.map((row) => row.body) };
    });
  }

  function write(
    token: string,
    project: string,
    text: string,
    thread?: string,
  ) {
    return authorized(token, project, async (db, scope) => {
      const threadId = thread ?? randomUUID();
      if (!thread)
        await db.query(
          `INSERT INTO office.private_threads (workspace_id,project_id,user_id,session_hash,thread_id)
         VALUES ($1,$2,$3,$4,$5)`,
          [...scope, threadId],
        );
      const added = await db.query(
        `INSERT INTO office.private_messages (thread_id,body)
         SELECT thread_id,$6 FROM office.private_threads WHERE ${owner} AND thread_id = $5`,
        [...scope, threadId, text],
      );
      if (!added.rowCount) throw new Error("DENIED");
      return { threadId };
    });
  }

  function publish(
    token: string,
    project: string,
    run: string,
    send: (snapshot: string, revision: string) => void,
  ) {
    return authorized(token, project, async (db, _scope, revision) => {
      if (!revision) throw new Error("DENIED");
      const { rows } = await db.query(
        `SELECT desk, role, state, version
         FROM office.tasks JOIN office.events USING (workspace_id,project_id,correlation_id,task_id,version)
         WHERE workspace_id = $1 AND project_id = $2 AND correlation_id = $3 ORDER BY desk`,
        [workspaceId, project, run],
      );
      send(JSON.stringify(scene.parse(rows)), revision);
    });
  }

  return { login, logout, check, list, read, write, publish };
}
