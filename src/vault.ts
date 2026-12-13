import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
  type KeyObject,
} from "node:crypto";

import { z } from "zod";

const principal = z.object({
  userId: z.string().min(1),
  workspaceId: z.string().min(1),
  role: z.enum(["admin", "manager", "member"]),
  permissions: z.array(z.string()),
  reauthenticated: z.boolean(),
});
type Principal = z.infer<typeof principal>;

type Config = {
  workspaceId: string;
  key: KeyObject;
  recoveryDigest: Buffer;
  resolveSession: (session: string) => unknown;
};

type Identity = { id: string; workspaceId: string; ownerId: string };
type Sealed = Identity & { iv: string; ciphertext: string; tag: string };

function associatedData({ workspaceId, ownerId, id }: Identity) {
  return Buffer.from(JSON.stringify(["api-v1", workspaceId, ownerId, id]));
}

// Contrato local. La configuración y el proveedor de sesiones son internos al servidor.
// La recuperación presupone una clave aleatoria de 32 bytes, nunca una contraseña.
export function createVault(config: Config) {
  const { workspaceId, key, resolveSession } = config;
  if (
    !workspaceId ||
    key.type !== "secret" ||
    key.symmetricKeySize !== 32 ||
    config.recoveryDigest.length !== 32
  )
    throw new Error("INVALID_VAULT");
  const recoveryDigest = Buffer.from(config.recoveryDigest);

  function identify(session: string) {
    const actor = principal.safeParse(resolveSession(session));
    if (!actor.success || actor.data.workspaceId !== workspaceId)
      throw new Error("DENIED");
    return actor.data;
  }

  function access(actor: Principal, proof?: Buffer) {
    const recovered =
      Buffer.isBuffer(proof) &&
      proof.length === 32 &&
      timingSafeEqual(
        createHash("sha256").update(proof).digest(),
        recoveryDigest,
      );
    const global =
      actor.role === "admin" ||
      actor.permissions.includes("api:read-all") ||
      recovered;
    return (entry: Identity) =>
      entry.workspaceId === workspaceId &&
      (global || entry.ownerId === actor.userId);
  }

  function seal(session: string, value: string): Sealed {
    const actor = identify(session);
    const identity = { id: randomUUID(), workspaceId, ownerId: actor.userId };
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(associatedData(identity));
    const ciphertext = Buffer.concat([
      cipher.update(value, "utf8"),
      cipher.final(),
    ]);
    return {
      ...identity,
      iv: iv.toString("base64"),
      ciphertext: ciphertext.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
    };
  }

  function list(session: string, entries: readonly Sealed[], proof?: Buffer) {
    return entries
      .filter(access(identify(session), proof))
      .map(({ id, ownerId }) => ({ id, ownerId }));
  }

  function reveal(session: string, entry: Sealed, proof?: Buffer) {
    const actor = identify(session);
    if (!actor.reauthenticated || !access(actor, proof)(entry))
      throw new Error("DENIED");
    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        key,
        Buffer.from(entry.iv, "base64"),
        { authTagLength: 16 },
      );
      decipher.setAAD(associatedData(entry));
      decipher.setAuthTag(Buffer.from(entry.tag, "base64"));
      const data = decipher.update(entry.ciphertext, "base64");
      return Buffer.concat([data, decipher.final()]).toString("utf8");
    } catch {
      throw new Error("DENIED");
    }
  }

  return { seal, list, reveal };
}
