import type { PoolClient } from "pg";
import { z } from "zod";
import { createSessions } from "./sessions.ts";
import { accessId } from "./access.ts";
import { agentLimit, agentTeams, capacity } from "./capacity.ts";

import {
  changeDecision,
  matchOffice,
  project,
  providerDecision,
  requireAccess,
} from "./delegation.ts";

export { migrateFloors } from "./floor-schema.ts";

const right = z.enum(["create", "work", "review"]);
type Right = z.infer<typeof right>;
const baseStaff = 8;
const floor = z.int32().nonnegative();
const text = z.string().normalize("NFKC").trim().min(1).max(160);
const ref = { floor, id: z.uuidv4() };
const current = { ...ref, version: z.int32().positive() };
const kind = z.enum(["task", "todo", "directive"]);
const profile = {
  name: text.max(50),
  member: accessId.optional(),
  specialty: text.max(50).optional(),
};
const provider = z.strictObject({
  action: z.literal("proposeProvider"),
  ...profile,
  specialty: text.max(50),
  category: z.enum(["supplier", "subcontractor"]),
  hours: z.int32().min(1).max(8760),
});
type Provider = z.infer<typeof provider>;
export type Office = Omit<
  Provider,
  "action" | "specialty" | "category" | "hours"
> &
  Partial<Pick<Provider, "specialty" | "category" | "hours">>;

const providerCommand = z.union([
  provider,
  z.strictObject({
    action: z.literal("decideProvider"),
    proposal: z.uuidv4(),
    approve: z.boolean(),
  }),
]);

const changeCommand = z.union([
  z.strictObject({
    ...current,
    action: z.literal("proposeChange"),
    change: z.literal("revise"),
    title: text,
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

export type ChangeCommand = z.infer<typeof changeCommand>;
export type ProviderCommand = z.infer<typeof providerCommand>;
const command = z.union([
  z.strictObject({ action: z.literal("open"), ...profile }),
  z.strictObject({
    action: z.literal("staffing"),
    floor,
    agentLimit,
    agentTeams,
    expected: z
      .strictObject({ agentLimit: z.int(), agents: z.int() })
      .optional(),
  }),
  providerCommand,
  changeCommand,
  z.strictObject({ action: z.literal("suggestDestination"), title: text }),
  z.strictObject({
    action: z.literal("route"),
    id: ref.id,
    title: text,
    kind,
    target: floor.optional(),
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
    kind: kind.default("task"),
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
  kind: z.infer<typeof kind>;
  worker: string | null;
  reviewer: string | null;
  note: string | null;
  state: "pending" | "running" | "review" | "done";
  version: number;
};
type Grant = { floor: number; member: string; rights: Right[] };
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
      requireAccess(
        !item.floor && item.state === "running" && (working || manager),
      );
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
    agentLimit: number;
    agentTeams: string[];
    specialty: string | null;
    operator: string | null;
    category: string | null;
    expiresAt: Date | null;
    expired: boolean;
    available: boolean;
  }>(
    `
    SELECT f.floor, f.name, g.rights, f.specialty, f.operator_id AS operator,
      f.category, f.expires_at AS "expiresAt",
      f.agent_limit AS "agentLimit", f.agent_teams AS "agentTeams",
      COALESCE(f.expires_at <= clock_timestamp(),false) AS expired,
      (f.operator_id IS NULL OR EXISTS (
        SELECT 1 FROM office.floor_grants op
        WHERE (op.workspace_id,op.project_id,op.floor,op.user_id)
          = (f.workspace_id,f.project_id,f.floor,f.operator_id)
          AND 'work'=ANY(op.rights)
      )) AS available
    FROM office.floors f
    LEFT JOIN office.floor_grants g ON (g.workspace_id,g.project_id,g.floor,g.user_id)
      = (f.workspace_id,f.project_id,f.floor,$3)
    WHERE f.workspace_id=$1 AND f.project_id=$2 AND ($4 OR f.floor=0 OR g.user_id IS NOT NULL)
    ORDER BY f.floor`,
    [...key, user, manager],
  );
  const visible = new Map(
    levels.map((f) => [f.floor, manager ? right.options : (f.rights ?? [])]),
  );

  async function checkMember(member: string) {
    requireAccess(manager && member !== user);
    const active = await db.query(
      `SELECT 1 FROM office.members WHERE ${project}
      AND user_id=$3 AND active FOR SHARE`,
      [...key, member],
    );
    requireAccess(active.rowCount);
  }
  async function grant(number: number, member: string, rights: Right[] | null) {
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

  const context = { db, key, user, manager };
  async function open(office: Office) {
    requireAccess(manager);
    if (office.member) await checkMember(office.member);
    const number = levels.length;
    const created = await db.query(
      `INSERT INTO office.floors
       (workspace_id,project_id,floor,name,specialty,operator_id,category,expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,clock_timestamp()+$8 * interval '1 hour')
       ON CONFLICT DO NOTHING`,
      [
        ...key,
        number,
        office.name,
        office.specialty,
        office.member,
        office.category,
        office.hours,
      ],
    );
    if (!created.rowCount) throw new Error("CONFLICT");
    if (office.member) await grant(number, office.member, ["create", "work"]);
  }

  async function change(
    action: Exclude<Command, { action: "route" | "suggestDestination" }>,
  ) {
    if (action.action === "open") return open(action);
    if (
      action.action === "proposeProvider" ||
      action.action === "decideProvider"
    ) {
      if (
        action.action === "proposeProvider" &&
        manager &&
        levels.some((f) => f.name === action.name)
      )
        throw new Error("CONFLICT");
      const office = await providerDecision(context, action);
      if (office) await open(office);
      return;
    }
    const level = levels.find((f) => f.floor === action.floor);
    const rights = visible.get(action.floor);
    requireAccess(level && rights);
    if (action.action === "staffing") {
      requireAccess(manager && !level.expired);
      // El bloqueo del proyecto precede a la lectura de la plantilla. Cada
      // alta debe conservar todas las plazas de la última escritura confirmada.
      let next;
      try {
        next = capacity(baseStaff, action, level);
      } catch (error) {
        if (
          !(error instanceof RangeError && error.message === "INVALID_STAFFING")
        )
          throw error;
        // Solo dos plantillas válidas por separado pueden discrepar en el prefijo.
        capacity(baseStaff, level);
        capacity(baseStaff, action);
        return "CONFLICT" as const;
      }
      const { expected } = action;
      if (
        expected &&
        (expected.agentLimit !== level.agentLimit ||
          expected.agents !== baseStaff + level.agentTeams.length)
      )
        return "CONFLICT" as const;
      const updated = await db.query(
        `UPDATE office.floors SET agent_limit=$4, agent_teams=$5
         WHERE ${project} AND floor=$3 AND (expires_at IS NULL OR expires_at>clock_timestamp())`,
        [...key, level.floor, next.agentLimit, next.agentTeams],
      );
      requireAccess(updated.rowCount);
      return;
    }
    if (action.action === "grant") {
      requireAccess(!level.expired || action.rights === null);
      await checkMember(action.member);
      return grant(action.floor, action.member, action.rights);
    }
    if (!("version" in action)) {
      const objective = action.action === "delegate";
      requireAccess(
        !level.expired &&
          (objective
            ? manager && level.available
            : rights.includes("create") && action.kind !== "directive"),
      );
      const scopeKey = await checkScope(
        action.title,
        [...visible.keys()],
        action.id,
      );
      const added = await db.query(
        `INSERT INTO office.floor_items
        (workspace_id,project_id,floor,id,title,scope,objective,author,kind)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
        [
          ...key,
          action.floor,
          action.id,
          action.title,
          scopeKey,
          objective,
          user,
          action.kind,
        ],
      );
      if (!added.rowCount) {
        const same = await db.query(
          `SELECT 1 FROM office.floor_items WHERE ${project}
          AND floor=$3 AND id=$4 AND title=$5 AND objective=$6 AND author=$7 AND kind=$8`,
          [
            ...key,
            action.floor,
            action.id,
            action.title,
            objective,
            user,
            action.kind,
          ],
        );
        if (!same.rowCount) throw new Error("CONFLICT");
      }
      return;
    }
    if (action.action === "transfer")
      requireAccess(
        levels.some(
          (f) => f.floor === action.target && !f.expired && f.available,
        ),
      );
    const {
      rows: [item],
    } = await db.query<Item>(
      `SELECT floor,title,state,worker,reviewer,note,version
      FROM office.floor_items WHERE ${project} AND floor=$3 AND id=$4`,
      [...key, action.floor, action.id],
    );
    requireAccess(item);
    if (action.version !== item.version) throw new Error("CONFLICT");
    if (action.action === "proposeChange" || "proposal" in action) {
      const approved = await changeDecision(
        context,
        action,
        item,
        level.operator,
        level.expired,
      );
      if (!approved) return;
      if (approved.title !== null) {
        const scopeKey = await checkScope(
          approved.title,
          [...visible.keys()],
          action.id,
        );
        await db.query(
          `UPDATE office.floor_items SET title=$4,scope=$5,version=version+1
           WHERE ${project} AND id=$3`,
          [...key, action.id, approved.title, scopeKey],
        );
        return;
      }
      item.worker = null;
      item.state = "pending";
    } else {
      // Se pueden concluir entregas anteriores y sus correcciones tras caducar.
      if (action.action === "start") requireAccess(!level.expired || item.note);
      advance(item, action, user, manager, rights);
      if (action.action === "transfer")
        await checkScope(item.title, [action.target], action.id);
      if (item.floor)
        await db.query(
          `UPDATE office.floor_changes SET status='stale', decided_at=clock_timestamp()
         WHERE ${project} AND item_id=$3 AND status='pending'`,
          [...key, action.id],
        );
    }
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
  if (cmd?.action === "route" || cmd?.action === "suggestDestination") {
    requireAccess(manager);
    const destination = matchOffice(
      cmd.title,
      levels.filter((f) => f.available),
    );
    if (cmd.action === "suggestDestination")
      return { floor: destination ?? null };
    if (cmd.target !== undefined && cmd.target !== destination)
      throw new Error("CONFLICT");
    if (destination === undefined) return { changed: false };
    await change({ ...cmd, action: "delegate", floor: destination });
    return { changed: true, floor: destination };
  }
  if (cmd) return (await change(cmd)) ?? { changed: true };

  const { rows: items } = await db.query<Item>(
    `SELECT i.id,i.floor,i.title,i.author,i.objective,i.kind,i.worker,i.reviewer,i.note,i.state,i.version,
       CASE WHEN c.id IS NOT NULL THEN json_build_object(
         'id',c.id,'title',c.title,'operator',c.operator_id,'consented',c.consented_at IS NOT NULL
       ) END AS proposal
    FROM office.floor_items i
    LEFT JOIN office.floor_changes c ON (c.workspace_id,c.project_id,c.item_id,c.version) =
      (i.workspace_id,i.project_id,i.id,i.version) AND c.status='pending'
      AND ($4 OR c.operator_id=$5)
    WHERE i.workspace_id=$1 AND i.project_id=$2 AND i.floor=ANY($3::int[]) ORDER BY i.position`,
    [...key, [...visible.keys()], manager, user],
  );
  const floors = levels.map(
    ({
      floor: number,
      name,
      category,
      specialty,
      expiresAt,
      expired,
      available,
      agentLimit,
      agentTeams,
    }) => ({
      ...capacity(baseStaff, { agentLimit, agentTeams }),
      ...(manager ? { available } : {}),
      number,
      name,
      category,
      specialty,
      expiresAt: expiresAt?.toISOString() ?? null,
      expired,
      ceo: number ? "sub-ceo-" + number : "ceo",
      reportsTo: number ? "ceo" : null,
      rights: visible.get(number),
      items: items.filter((i) => i.floor === number),
    }),
  );
  const common = { project: key[1], user, manager, floors };
  if (!manager) return common;
  const providers = await db.query(
    `SELECT id,name,category,specialty,member,hours FROM office.provider_requests
     WHERE ${project} AND decision IS NULL ORDER BY name`,
    key,
  );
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
    providers: providers.rows,
    suggestion: pending >= 3 ? { pending } : null,
  };
}

export function createFloorSessions(
  ...args: Parameters<typeof createSessions>
) {
  const sessions = createSessions(...args);
  async function floors(token: string, project: string, input?: unknown) {
    const result = await sessions.authorized(
      token,
      accessId.parse(project),
      async (db, scope, role, verifyRole) => {
        const board = await projectFloors(db, scope, role, input);
        await verifyRole();
        return board;
      },
    );
    // No revelar un conflicto de plantilla si el rol o la sesión han caducado.
    if (result === "CONFLICT") throw new Error("CONFLICT");
    return result;
  }
  return { ...sessions, floors };
}
