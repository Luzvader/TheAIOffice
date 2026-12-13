import {
  createHash,
  hkdfSync,
  KeyObject,
  randomUUID,
  timingSafeEqual,
  verify,
} from "node:crypto";
import { once } from "node:events";
import { toUSVString } from "node:util";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { accessId } from "./access.ts";
import { transaction } from "./migrations.ts";
import { decryptValue, encryptValue } from "./vault.ts";

export { migrateVault } from "./vault-schema.ts";

type Config = {
  workspaceId: string;
  recoveryKey: KeyObject;
  keyFor(workspaceId: string, version: number): KeyObject | undefined;
  accessFor(workspaceId: string, userId: string): unknown;
  reauthenticate(code: string, signal: AbortSignal): Promise<unknown>;
};

const access = z.strictObject({
  role: z.enum(["member", "manager", "admin"]),
  permissions: z.array(z.string()),
});
const claims = z.strictObject({
  workspaceId: accessId,
  userId: accessId,
  mfa: z.boolean(),
  authenticatedAt: z.int().positive(),
});
const entryId = z.uuidv4().toLowerCase();
const sessionKey = "workspace_id=$1 AND session_hash=$2";
const activeSession = "NOT revoked AND expires_at>clock_timestamp()";
const validSession = sessionKey + " AND " + activeSession;
type Read = "list" | "reveal";
type Proof = { message: string; signature: Buffer };
type Request = {
  action: Read | "seal" | "rotate" | "revoke" | "challenge";
  id?: string;
  code?: string;
  proof?: Proof;
};
type Session = { userId: string; digest: string; mfa: boolean };
type Actor = Session & { admin: boolean; global: boolean };
type Entry = ReturnType<typeof encryptValue> & {
  id: string;
  ownerId: string;
  version: number;
};

function requireAccess(ok: unknown): asserts ok {
  if (!ok) throw new Error("DENIED");
}
function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function createPostgresVault(pool: Pool, config: Config) {
  const { workspaceId, recoveryKey } = config;
  if (
    !accessId.safeParse(workspaceId).success ||
    !(recoveryKey instanceof KeyObject) ||
    recoveryKey.type !== "public" ||
    recoveryKey.asymmetricKeyType !== "ed25519"
  )
    throw new Error("INVALID_VAULT");

  function master(version: number) {
    const key = config.keyFor(workspaceId, version);
    requireAccess(
      key instanceof KeyObject &&
        key.type === "secret" &&
        key.symmetricKeySize === 32,
    );
    // Detecta también una clave equivocada al escribir, antes de mezclar valores.
    const verifier = Buffer.from(
      hkdfSync("sha256", key, workspaceId, "office-vault-check-" + version, 32),
    );
    return { key, verifier, version };
  }

  // Los escritores normales comparten el bloqueo de la versión. Una rotación
  // toma el bloqueo exclusivo antes de leer las filas que debe volver a cifrar.
  async function currentMaster(db: PoolClient, rotate = false) {
    const read = async () =>
      (
        await db.query<{ version: number; verifier: Buffer }>(
          "SELECT version, verifier FROM office.vault_versions WHERE workspace_id=$1 FOR " +
            (rotate ? "UPDATE" : "SHARE"),
          [workspaceId],
        )
      ).rows[0];
    let row = await read();
    if (!row) {
      await db.query(
        "INSERT INTO office.vault_versions VALUES ($1,1,$2) ON CONFLICT DO NOTHING",
        [workspaceId, master(1).verifier],
      );
      row = await read();
    }
    requireAccess(row);
    const current = master(row.version);
    requireAccess(timingSafeEqual(row.verifier, current.verifier));
    return current;
  }

  function authorize(session: Session) {
    const policy = access.parse(config.accessFor(workspaceId, session.userId));
    const admin = policy.role === "admin";
    requireAccess(!admin || session.mfa);
    return {
      ...session,
      admin,
      global: admin || policy.permissions.includes("api:read-all"),
    };
  }

  async function reauthenticate(code: string | undefined, actor: Actor) {
    requireAccess(
      typeof code === "string" && code.length > 0 && code.length <= 2048,
    );
    const signal = AbortSignal.timeout(2000);
    const fresh = claims.parse(
      await Promise.race([
        config.reauthenticate(code, signal),
        once(signal, "abort"),
      ]),
    );
    signal.throwIfAborted();
    requireAccess(
      fresh.workspaceId === workspaceId &&
        fresh.userId === actor.userId &&
        (!actor.admin || fresh.mfa) &&
        fresh.authenticatedAt <= Date.now(),
    );
    return fresh.authenticatedAt + 60_000;
  }

  function message(
    session: Session,
    action: Read,
    id: string | undefined,
    expiresAt: number,
    nonce: string,
  ) {
    return JSON.stringify([
      "office-vault-recovery-v1",
      workspaceId,
      session.userId,
      hash(session.digest),
      action,
      id ?? null,
      expiresAt,
      nonce,
    ]);
  }

  // La firma se verifica fuera de PostgreSQL. Solo la huella del desafío
  // llega al servidor de datos y su consumo sobrevive a fallos posteriores.
  async function consume(
    session: Session,
    action: Read,
    id: string | undefined,
    proof: Proof,
  ) {
    const { message: text, signature } = proof;
    requireAccess(
      typeof text === "string" &&
        text.length <= 512 &&
        Buffer.isBuffer(signature) &&
        signature.length === 64 &&
        verify(null, Buffer.from(text), recoveryKey, signature),
    );
    const [, , , , , , expiresAt, nonce] = JSON.parse(text);
    requireAccess(
      Number.isSafeInteger(expiresAt) &&
        expiresAt > Date.now() &&
        text === message(session, action, id, expiresAt, nonce),
    );
    const result = await pool.query(
      `DELETE FROM office.vault_challenges WHERE workspace_id=$1 AND session_hash=$2
      AND actor_id=$3 AND digest=$4 AND expires_at>clock_timestamp()`,
      [workspaceId, session.digest, session.userId, hash(text)],
    );
    requireAccess(result.rowCount);
    return expiresAt as number;
  }

  async function run<T>(
    token: string,
    request: Request,
    work: (db: PoolClient, actor: Actor) => Promise<T>,
  ) {
    const { action, code, proof } = request;
    const id = entryId.safeParse(request.id).data;
    let userId: string | undefined;
    let authority = "none";
    const audit = (db: Pool | PoolClient, allowed: boolean) =>
      db.query(
        `INSERT INTO office.vault_audit (workspace_id,actor_id,entry_id,action,authority,allowed)
       VALUES ($1,$2,$3,$4,$5,$6)`,
        [workspaceId, userId, id, action, authority, allowed],
      );
    try {
      requireAccess(
        typeof token === "string" && /^[a-zA-Z0-9_-]{43}$/.test(token),
      );
      const digest = hash(token);
      const key = [workspaceId, digest];
      const {
        rows: [session],
      } = await pool.query(
        `SELECT user_id,mfa,${activeSession} AS active FROM office.web_sessions WHERE ${sessionKey}`,
        key,
      );
      requireAccess(session);
      userId = accessId.parse(session.user_id);
      requireAccess(session.active === true);
      const actor = authorize({
        userId,
        digest,
        mfa: z.boolean().parse(session.mfa),
      });
      requireAccess(request.id === undefined || id);
      if (action === "reveal" || action === "revoke") requireAccess(id);
      if (action === "rotate") requireAccess(actor.admin);
      const read = action === "list" || action === "reveal";
      authority =
        action === "challenge"
          ? "session"
          : action === "seal"
            ? "owner"
            : actor.admin
              ? "admin"
              : read && actor.global
                ? "permission"
                : "owner";
      if (proof !== undefined) authority = "recovery";

      // Ningún bloqueo durante la consulta al proveedor de reautenticación.
      let until = Infinity;
      if (action === "reveal" || action === "revoke" || action === "rotate")
        until = await reauthenticate(code, actor);
      if (read && proof !== undefined)
        until = Math.min(until, await consume(actor, action, id, proof));

      function revalidate() {
        const current = authorize(actor);
        requireAccess(
          Date.now() < until &&
            current.admin === actor.admin &&
            current.global === actor.global,
        );
      }
      return await transaction(pool, async (db) => {
        const locked = await db.query(
          `SELECT 1 FROM office.web_sessions WHERE ${validSession} AND user_id=$3 AND mfa=$4 FOR SHARE`,
          [...key, actor.userId, actor.mfa],
        );
        requireAccess(locked.rowCount);
        revalidate();
        const result = await work(db, {
          ...actor,
          global: actor.global || proof !== undefined,
        });
        await audit(db, true);
        const active = await db.query(
          `SELECT 1 FROM office.web_sessions WHERE ${validSession}`,
          key,
        );
        requireAccess(active.rowCount);
        revalidate();
        return result;
      });
    } catch {
      // Una denegación debe quedar registrada incluso si hubo que revertir la operación.
      await audit(pool, false).catch(() => {});
      throw new Error("DENIED");
    }
  }

  function challenge(token: string, action: Read, id?: string) {
    return run(token, { action: "challenge", id }, async (db, actor) => {
      requireAccess(
        (action === "list" && id === undefined) || (action === "reveal" && id),
      );
      const expiresAt = Date.now() + 60_000;
      const text = message(
        actor,
        action,
        id?.toLowerCase(),
        expiresAt,
        randomUUID(),
      );
      await db.query(
        `INSERT INTO office.vault_challenges (workspace_id,session_hash,actor_id,digest,expires_at)
        VALUES ($1,$2,$3,$4,$5) ON CONFLICT (workspace_id,session_hash)
        DO UPDATE SET digest=EXCLUDED.digest, expires_at=EXCLUDED.expires_at`,
        [
          workspaceId,
          actor.digest,
          actor.userId,
          hash(text),
          new Date(expiresAt),
        ],
      );
      return text;
    });
  }

  function seal(token: string, value: string) {
    const id = randomUUID();
    return run(token, { action: "seal", id }, async (db, actor) => {
      requireAccess(
        typeof value === "string" &&
          value.length <= 16384 &&
          value.trim() &&
          toUSVString(value) === value &&
          Buffer.byteLength(value) <= 16384,
      );
      const ref = { id, ownerId: actor.userId };
      const { key, version } = await currentMaster(db);
      const { iv, ciphertext, tag } = encryptValue(
        key,
        { workspaceId, ...ref },
        value,
        version,
      );
      await db.query(
        `INSERT INTO office.vault_entries (workspace_id,id,owner_id,version,iv,ciphertext,tag)
        VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [workspaceId, id, actor.userId, version, iv, ciphertext, tag],
      );
      return ref;
    });
  }

  function list(token: string, proof?: Proof) {
    return run(token, { action: "list", proof }, async (db, actor) => {
      const result = await db.query<{ id: string; ownerId: string }>(
        `SELECT id,owner_id AS "ownerId" FROM office.vault_entries WHERE workspace_id=$1
          AND ($2 OR owner_id=$3) ORDER BY id`,
        [workspaceId, actor.global, actor.userId],
      );
      return result.rows;
    });
  }

  function open(entry: Entry, active: ReturnType<typeof master>) {
    requireAccess(entry.version === active.version);
    return decryptValue(
      active.key,
      { workspaceId, ...entry },
      entry,
      active.version,
    );
  }

  function reveal(token: string, id: string, code: string, proof?: Proof) {
    return run(
      token,
      { action: "reveal", id, code, proof },
      async (db, actor) => {
        const active = await currentMaster(db);
        const {
          rows: [entry],
        } = await db.query<Entry>(
          `SELECT id,owner_id AS "ownerId",version,iv,ciphertext,tag FROM office.vault_entries
           WHERE workspace_id=$1 AND id=$2 AND ($3 OR owner_id=$4) FOR SHARE`,
          [workspaceId, id, actor.global, actor.userId],
        );
        requireAccess(entry);
        return open(entry, active);
      },
    );
  }

  function revoke(token: string, id: string, code: string) {
    return run(token, { action: "revoke", id, code }, async (db, actor) => {
      const result = await db.query(
        `DELETE FROM office.vault_entries
          WHERE workspace_id=$1 AND id=$2 AND ($3 OR owner_id=$4)`,
        [workspaceId, id, actor.admin, actor.userId],
      );
      requireAccess(result.rowCount);
    });
  }

  function rotate(token: string, code: string) {
    return run(token, { action: "rotate", code }, async (db) => {
      const active = await currentMaster(db, true);
      const next = master(active.version + 1);
      requireAccess(!active.key.equals(next.key));
      const { rows } = await db.query<Entry>(
        `SELECT id,owner_id AS "ownerId",version,iv,ciphertext,tag FROM office.vault_entries
         WHERE workspace_id=$1 ORDER BY id FOR UPDATE`,
        [workspaceId],
      );
      for (const row of rows) {
        const { iv, ciphertext, tag } = encryptValue(
          next.key,
          { workspaceId, ...row },
          open(row, active),
          next.version,
        );
        await db.query(
          `UPDATE office.vault_entries SET version=$3,iv=$4,ciphertext=$5,tag=$6
          WHERE workspace_id=$1 AND id=$2`,
          [workspaceId, row.id, next.version, iv, ciphertext, tag],
        );
      }
      await db.query(
        "UPDATE office.vault_versions SET version=$2,verifier=$3 WHERE workspace_id=$1",
        [workspaceId, next.version, next.verifier],
      );
    });
  }

  return { seal, list, challenge, reveal, revoke, rotate };
}
