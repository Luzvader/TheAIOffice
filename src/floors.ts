import type { PoolClient } from "pg";
import { z } from "zod";
import { createSessions } from "./sessions.ts";
import { accessId } from "./access.ts";

export { migrateFloors } from "./floor-schema.ts";

const right = z.enum(["create", "work", "review"]);
type Right = z.infer<typeof right>;
const floor = z.int32().nonnegative();
const text = z.string().normalize("NFKC").trim().min(1).max(160);
const ref = { floor, id: z.uuidv4() };
const current = { ...ref, version: z.int32().positive() };
const command = z.union([
  z.strictObject({
    action: z.literal("open"),
    name: text.max(50),
    member: accessId.optional(),
  }),
  z.strictObject({
    action: z.literal("grant"),
    floor,
    member: accessId,
    rights: z.array(right).max(3).nullable(),
  }),
  z.strictObject({
    action: z.enum(["create", "delegate"]),
    ...ref,
    title: text,
  }),
  z.strictObject({ action: z.literal("transfer"), ...current, target: floor }),
  z.strictObject({
    action: z.enum(["start", "accept", "release", "withdraw"]),
    ...current,
  }),
  z.strictObject({
    action: z.enum(["submit", "correct", "finish"]),
    ...current,
    note: z.string().trim().min(1).max(500),
  }),
]);
type Command = z.infer<typeof command>;
type Item = {
  id: string;
  floor: number;
  title: string;
  author: string;
  objective: boolean;
  worker: string | null;
  reviewer: string | null;
  note: string | null;
  state: "pending" | "running" | "review" | "done";
  version: number;
};
type Grant = { floor: number; member: string; rights: Right[] };
const project = "workspace_id = $1 AND project_id = $2";

function requireAccess(ok: unknown): asserts ok {
  if (!ok) throw new Error("DENIED");
}

function advance(
  item: Pick<
    Item,
    "floor" | "worker" | "reviewer" | "state" | "note" | "version"
  >,
  cmd: Extract<Command, { version: number }>,
  user: string,
  manager: boolean,
  rights: Right[],
) {
  if (cmd.version !== item.version) throw new Error("CONFLICT");
  const working =
    item.state === "running" && item.worker === user && rights.includes("work");
  const reviewing =
    item.state === "review" &&
    item.worker !== user &&
    rights.includes("review");
  switch (cmd.action) {
    case "transfer":
      // Solo un encargo aún sin iniciar puede cambiar de audiencia.
      requireAccess(
        manager &&
          item.state === "pending" &&
          !item.note &&
          cmd.target !== item.floor,
      );
      item.floor = cmd.target;
      break;
    case "start":
      requireAccess(rights.includes("work") && item.state === "pending");
      item.worker = user;
      item.state = "running";
      break;
    case "release":
      requireAccess(item.state === "running" && (working || manager));
      item.worker = null;
      item.state = "pending";
      break;
    case "submit":
    case "finish":
      // Cerrar un pendiente propio no equivale a certificar su resultado.
      requireAccess(working && (cmd.action === "submit" || manager));
      item.state = cmd.action === "submit" ? "review" : "done";
      item.note = cmd.note;
      break;
    case "withdraw":
      requireAccess(
        item.state === "review" &&
          item.worker === user &&
          rights.includes("work"),
      );
      item.state = "running";
      break;
    case "accept":
      requireAccess(reviewing);
      item.state = "done";
      item.reviewer = user;
      break;
    case "correct":
      requireAccess(reviewing);
      item.state = "pending";
      item.worker = null;
      item.note = cmd.note;
      break;
  }
}

// Se ejecuta dentro de la transacción autenticada. El cliente solo aporta la orden.
async function projectFloors(
  db: PoolClient,
  scope: string[],
  role: string,
  input?: unknown,
) {
  const key = scope.slice(0, 2);
  const user = scope[2]!;
  const cmd = input === undefined ? undefined : command.parse(input);
  // Serializar altas, cambios de permisos y traslados sin bloquear otros proyectos.
  // El trabajo de las personas sucede entre transacciones, nunca bajo el bloqueo.
  const owner = await db.query(
    `SELECT manager_id FROM office.projects WHERE ${project}
    ${cmd ? "FOR NO KEY UPDATE" : "FOR SHARE"}`,
    key,
  );
  const manager = role === "manager" && owner.rows[0].manager_id === user;
  const { rows: levels } = await db.query<{
    floor: number;
    name: string;
    rights: Right[] | null;
  }>(
    `
    SELECT f.floor, f.name, g.rights FROM office.floors f
    LEFT JOIN office.floor_grants g ON (g.workspace_id,g.project_id,g.floor,g.user_id)
      = (f.workspace_id,f.project_id,f.floor,$3)
    WHERE f.workspace_id=$1 AND f.project_id=$2 AND ($4 OR f.floor=0 OR g.user_id IS NOT NULL)
    ORDER BY f.floor`,
    [...key, user, manager],
  );
  const visible = new Map(
    levels.map((f) => [f.floor, manager ? right.options : (f.rights ?? [])]),
  );

  async function grant(number: number, member: string, rights: Right[] | null) {
    requireAccess(manager && member !== user);
    const active = await db.query(
      `SELECT 1 FROM office.members WHERE ${project}
      AND user_id=$3 AND active FOR SHARE`,
      [...key, member],
    );
    requireAccess(active.rowCount);
    const args = [...key, number, member];
    if (rights === null) {
      await db.query(
        `DELETE FROM office.floor_grants WHERE ${project} AND floor=$3 AND user_id=$4`,
        args,
      );
    } else {
      await db.query(
        `INSERT INTO office.floor_grants VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (workspace_id,project_id,floor,user_id)
        DO UPDATE SET rights=EXCLUDED.rights`,
        [...args, [...new Set(rights)]],
      );
    }
  }

  // Una coincidencia nunca debe confirmar la existencia de un título oculto.
  async function checkScope(title: string, numbers: number[], id: string) {
    const normalized = title.replace(/\s+/gu, " ").toLowerCase();
    const duplicate = await db.query(
      `SELECT 1 FROM office.floor_items WHERE ${project}
      AND floor=ANY($3::int[]) AND scope=$4 AND id<>$5 AND state<>'done'`,
      [...key, numbers, normalized, id],
    );
    if (duplicate.rowCount) throw new Error("CONFLICT");
    return normalized;
  }

  async function change(action: Command) {
    if (action.action === "open") {
      requireAccess(manager);
      const number = levels.length;
      const created = await db.query(
        `INSERT INTO office.floors VALUES ($1,$2,$3,$4)
        ON CONFLICT DO NOTHING`,
        [...key, number, action.name],
      );
      if (!created.rowCount) throw new Error("CONFLICT");
      if (action.member) await grant(number, action.member, ["create", "work"]);
      return;
    }
    const rights = visible.get(action.floor);
    requireAccess(rights);
    if (action.action === "grant")
      return grant(action.floor, action.member, action.rights);
    if (!("version" in action)) {
      const objective = action.action === "delegate";
      requireAccess(objective ? manager : rights.includes("create"));
      const scopeKey = await checkScope(
        action.title,
        [...visible.keys()],
        action.id,
      );
      const added = await db.query(
        `INSERT INTO office.floor_items
        (workspace_id,project_id,floor,id,title,scope,objective,author)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
        [
          ...key,
          action.floor,
          action.id,
          action.title,
          scopeKey,
          objective,
          user,
        ],
      );
      if (!added.rowCount) {
        const same = await db.query(
          `SELECT 1 FROM office.floor_items WHERE ${project}
          AND floor=$3 AND id=$4 AND title=$5 AND objective=$6 AND author=$7`,
          [...key, action.floor, action.id, action.title, objective, user],
        );
        if (!same.rowCount) throw new Error("CONFLICT");
      }
      return;
    }
    if (action.action === "transfer") requireAccess(visible.has(action.target));
    const {
      rows: [item],
    } = await db.query<Omit<Item, "author" | "id" | "objective">>(
      `SELECT floor,title,state,worker,reviewer,note,version
      FROM office.floor_items WHERE ${project} AND floor=$3 AND id=$4`,
      [...key, action.floor, action.id],
    );
    requireAccess(item);
    advance(item, action, user, manager, rights);
    if (action.action === "transfer")
      await checkScope(item.title, [action.target], action.id);
    await db.query(
      `UPDATE office.floor_items SET floor=$4,state=$5,worker=$6,reviewer=$7,
      note=$8,objective=objective OR $9,version=version+1
      WHERE ${project} AND id=$3`,
      [
        ...key,
        action.id,
        item.floor,
        item.state,
        item.worker,
        item.reviewer,
        item.note,
        action.action === "transfer",
      ],
    );
  }
  if (cmd) {
    await change(cmd);
    return { changed: true };
  }

  const { rows: items } = await db.query<Item>(
    `SELECT id,floor,title,author,objective,worker,reviewer,note,state,version
    FROM office.floor_items WHERE ${project} AND floor=ANY($3::int[]) ORDER BY position`,
    [...key, [...visible.keys()]],
  );
  const floors = levels.map(({ floor: number, name }) => ({
    number,
    name,
    ceo: number ? "sub-ceo-" + number : "ceo",
    reportsTo: number ? "ceo" : null,
    rights: visible.get(number),
    items: items.filter((i) => i.floor === number),
  }));
  const common = { project: key[1], user, manager, floors };
  if (!manager) return common;
  const members = await db.query(
    `SELECT user_id FROM office.members WHERE ${project}
    AND active AND user_id<>$3 ORDER BY user_id`,
    [...key, user],
  );
  const grants = await db.query<Grant>(
    `SELECT floor,user_id AS member,rights FROM office.floor_grants
    WHERE ${project} ORDER BY floor,user_id`,
    key,
  );
  const pending = items.filter(
    (i) => !i.floor && i.state === "pending" && !i.note,
  ).length;
  return {
    ...common,
    members: members.rows.map((m) => m.user_id),
    grants: grants.rows,
    suggestion: pending >= 3 ? { pending } : null,
  };
}

export function createFloorSessions(
  ...args: Parameters<typeof createSessions>
) {
  const sessions = createSessions(...args);
  function floors(token: string, project: string, input?: unknown) {
    return sessions.authorized(
      token,
      accessId.parse(project),
      async (db, scope, role, verifyRole) => {
        const result = await projectFloors(db, scope, role, input);
        if (role === "manager") await verifyRole();
        return result;
      },
    );
  }
  return { ...sessions, floors };
}
