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

type Envelope = { iv: Buffer; ciphertext: Buffer; tag: Buffer };

function associatedData(
  { workspaceId, ownerId, id }: Identity,
  version?: number,
) {
  return Buffer.from(
    JSON.stringify(
      version === undefined
        ? ["api-v1", workspaceId, ownerId, id]
        : ["office-vault-v1", workspaceId, ownerId, id, version],
    ),
  );
}

export function encryptValue(
  key: KeyObject,
  identity: Identity,
  value: string,
  version?: number,
): Envelope {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(associatedData(identity, version));
  const ciphertext = Buffer.concat([
    cipher.update(value, "utf8"),
    cipher.final(),
  ]);
  return { iv, ciphertext, tag: cipher.getAuthTag() };
}

export function decryptValue(
  key: KeyObject,
  identity: Identity,
  entry: Envelope,
  version?: number,
) {
  const decipher = createDecipheriv("aes-256-gcm", key, entry.iv, {
    authTagLength: 16,
  });
  decipher.setAAD(associatedData(identity, version));
  decipher.setAuthTag(entry.tag);
  return Buffer.concat([
    decipher.update(entry.ciphertext),
    decipher.final(),
  ]).toString("utf8");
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
    const { iv, ciphertext, tag } = encryptValue(key, identity, value);
    return {
      ...identity,
      iv: iv.toString("base64"),
      ciphertext: ciphertext.toString("base64"),
      tag: tag.toString("base64"),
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
      return decryptValue(key, entry, {
        iv: Buffer.from(entry.iv, "base64"),
        tag: Buffer.from(entry.tag, "base64"),
        ciphertext: Buffer.from(entry.ciphertext, "base64"),
      });
    } catch {
      throw new Error("DENIED");
    }
  }

  return { seal, list, reveal };
}
