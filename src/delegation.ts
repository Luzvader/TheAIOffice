import type { PoolClient } from "pg";
import { z } from "zod";
import { accessId } from "./access.ts";

export const project = "workspace_id = $1 AND project_id = $2";
export function requireAccess(ok: unknown): asserts ok {
  if (!ok) throw new Error("DENIED");
}

export const title = z.string().normalize("NFKC").trim().min(1).max(160);
export const kind = z.enum(["task", "todo", "directive"]);
export const profile = {
  name: title.max(50),
  member: accessId.optional(),
  specialty: title.max(50).optional(),
};
const provider = z.strictObject({
  action: z.literal("proposeProvider"),
  ...profile,
  specialty: title.max(50),
  category: z.enum(["supplier", "subcontractor"]),
  hours: z.int32().min(1).max(8760),
});
type Provider = z.infer<typeof provider>;
export type Office = Omit<
  Provider,
  "action" | "specialty" | "category" | "hours"
> &
  Partial<Pick<Provider, "specialty" | "category" | "hours">>;

export const providerCommand = z.union([
  provider,
  z.strictObject({
    action: z.literal("decideProvider"),
    proposal: z.uuidv4(),
    approve: z.boolean(),
  }),
]);

export const current = {
  floor: z.int32().nonnegative(),
  id: z.uuidv4(),
  version: z.int32().positive(),
};
export const changeCommand = z.union([
  z.strictObject({
    ...current,
    action: z.literal("proposeChange"),
    change: z.literal("revise"),
    title,
  }),
  z.strictObject({
    ...current,
    action: z.literal("proposeChange"),
    change: z.literal("release"),
  }),
  z.strictObject({
    ...current,
    action: z.enum(["consent", "confirmChange", "rejectChange"]),
    proposal: z.uuidv4(),
  }),
]);

type Context = {
  db: PoolClient;
  key: string[];
  user: string;
  manager: boolean;
};

function words(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// El CEO solo compara el resumen compartido con perfiles del proyecto.
// Ante una coincidencia ambigua o ausente no hay envío automático.
export function matchOffice(
  summary: string,
  levels: {
    floor: number;
    name: string;
    specialty: string | null;
    expired: boolean;
  }[],
) {
  const request = " " + words(summary) + " ";
  const matches = levels.filter(
    (level) =>
      level.floor > 0 &&
      !level.expired &&
      [level.name, level.specialty].some((value) => {
        const phrase = words(value ?? "");
        return phrase && request.includes(" " + phrase + " ");
      }),
  );
  return matches.length === 1 ? matches[0]!.floor : undefined;
}

export async function providerDecision(
  { db, key, manager, user }: Context,
  cmd: z.infer<typeof providerCommand>,
) {
  requireAccess(manager);
  if (cmd.action === "proposeProvider") {
    if (cmd.member) {
      requireAccess(cmd.member !== user);
      const member = await db.query(
        `SELECT 1 FROM office.members WHERE ${project} AND user_id=$3 AND active FOR SHARE`,
        [...key, cmd.member],
      );
      requireAccess(member.rowCount);
    }
    const result = await db.query(
      `INSERT INTO office.provider_requests
       (workspace_id,project_id,requested_by,name,specialty,category,hours,member)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
      [
        ...key,
        user,
        cmd.name,
        cmd.specialty,
        cmd.category,
        cmd.hours,
        cmd.member,
      ],
    );
    if (!result.rowCount) throw new Error("CONFLICT");
    return;
  }
  const decision = await db.query<Office>(
    `UPDATE office.provider_requests SET decision=$5, decided_at=clock_timestamp()
     WHERE ${project} AND requested_by=$3 AND id=$4 AND decision IS NULL
     RETURNING name,specialty,category,hours,member`,
    [...key, user, cmd.proposal, cmd.approve],
  );
  requireAccess(decision.rowCount);
  if (cmd.approve) return decision.rows[0];
}

type RunningItem = {
  title: string;
  worker: string | null;
  state: string;
};
type PendingChange = {
  id: string;
  title: string | null;
  operator: string | null;
  consented: boolean;
};

// La sesión acredita a quien responde. El servidor fija el operador y conserva
// el texto exacto. Ninguna decisión admite texto, permisos o identidad nuevos.
export async function changeDecision(
  { db, key, manager, user }: Context,
  cmd: z.infer<typeof changeCommand>,
  item: RunningItem,
  assigned: string | null,
) {
  requireAccess(cmd.floor > 0 && item.state === "running" && item.worker);
  const target = [...key, cmd.id, cmd.floor, cmd.version, item.worker];
  const active = await db.query(
    `SELECT user_id FROM office.members WHERE ${project} AND active FOR SHARE`,
    key,
  );
  const solo = active.rowCount === 1;
  if (cmd.action === "proposeChange") {
    requireAccess(manager);
    const operator = solo
      ? null
      : item.worker !== user
        ? item.worker
        : (assigned ?? user);
    if (operator && operator !== user) {
      const grant = await db.query(
        `SELECT 1 FROM office.floor_grants WHERE ${project} AND floor=$3
          AND user_id=$4 AND 'work'=ANY(rights) FOR SHARE`,
        [...key, cmd.floor, operator],
      );
      requireAccess(grant.rowCount);
    }
    const nextTitle = cmd.change === "revise" ? cmd.title : null;
    if (nextTitle === item.title) throw new Error("CONFLICT");
    const result = await db.query(
      `INSERT INTO office.floor_changes
       (workspace_id,project_id,item_id,floor,version,worker,manager_id,operator_id,original,title)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
      [...target, user, operator, item.title, nextTitle],
    );
    if (!result.rowCount) throw new Error("CONFLICT");
    return;
  }

  const {
    rows: [change],
  } = await db.query<PendingChange>(
    `SELECT id,title,operator_id AS operator,consented_at IS NOT NULL AS consented
     FROM office.floor_changes WHERE ${project} AND item_id=$3 AND floor=$4
       AND version=$5 AND worker=$6 AND id=$7 AND status='pending' FOR UPDATE`,
    [...target, cmd.proposal],
  );
  requireAccess(change);
  const operator = change.operator === user;
  if (cmd.action === "consent") {
    requireAccess(operator && (!manager || item.worker === user));
    await db.query(
      `UPDATE office.floor_changes SET consented_at=clock_timestamp()
       WHERE ${project} AND id=$3 AND consented_at IS NULL`,
      [...key, change.id],
    );
    return;
  }
  const apply = cmd.action === "confirmChange";
  if (apply)
    requireAccess(
      manager && (change.operator === null ? solo : change.consented),
    );
  else requireAccess(manager || operator);
  await db.query(
    `UPDATE office.floor_changes SET status=$4, decided_at=clock_timestamp()
     WHERE ${project} AND id=$3`,
    [...key, change.id, apply ? "applied" : "rejected"],
  );
  if (apply) return change;
}
