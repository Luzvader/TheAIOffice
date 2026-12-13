import { z } from "zod";
import {
  agentLimit,
  DEFAULT_AGENT_LIMIT,
  MAX_AGENT_LIMIT,
} from "./capacity.ts";
import { hiringTask, planHiring, selectResources } from "./hiring.ts";

const id = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const tokens = z.int().positive().max(1_000_000_000);
const effort = z.enum(["low", "medium", "high"]);
const permissions = z.array(z.enum(["read", "draft", "review"])).max(3);
const scope = { workspaceId: id, projectId: id };
const kind = z.enum(["agent", "skill", "plugin"]);
export const resourceProfile = z.strictObject({
  id,
  kind,
  revision: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,128}$/)
    .optional(),
  capabilities: z.array(id).min(1).max(100),
  action: z.enum(["create", "install"]),
  permissions,
  location: z.enum(["local", "cloud"]),
  trial: z.enum(["passed", "failed"]),
});
export const staffingOptions = z.strictObject({
  inventory: z.strictObject({ ...scope, installed: z.array(id).max(500) }),
  tokensPerHire: tokens.optional(),
  catalog: z.array(resourceProfile).max(500),
});
const staffing = staffingOptions.refine(({ catalog, inventory }) => {
  const ids = new Set(catalog.map((r) => r.id));
  return (
    ids.size === catalog.length &&
    new Set(inventory.installed).size === inventory.installed.length &&
    inventory.installed.every((key) => ids.has(key))
  );
});

const model = z.strictObject({
  id,
  location: z.enum(["local", "cloud"]),
  efforts: z.array(effort).min(1),
  costPerMillion: z.number().nonnegative(),
});

export const policySchema = z.strictObject({
  ...scope,
  members: z.array(id),
  agentLimit: agentLimit.default(DEFAULT_AGENT_LIMIT),
  tokenLimit: tokens,
  staffing: staffing.optional(),
  permissions,
  localOnly: z.boolean(),
  models: z
    .array(model)
    .max(100)
    .refine(
      (models) => new Set(models.map((m) => m.id)).size === models.length,
    ),
});

export const taskRole = z.enum([
  "ceo",
  "hr",
  "leader",
  "infrastructure",
  "ciso",
  "specialist",
  "auditor",
]);
export const requirements = z
  .array(z.strictObject({ capability: id, kind: kind.optional() }))
  .min(1)
  .max(20);
const taskSchema = z.strictObject({
  id,
  parentId: id.nullable(),
  role: taskRole.exclude(["hr"]),
  requires: requirements.optional(),
  teamRequest: requirements.optional(),
  goal: z.string().trim().min(1).max(500),
  acceptance: z.string().trim().min(1).max(500),
  permissions,
  effort,
  localOnly: z.boolean(),
  tokens,
  limit: tokens,
});

// Comprobar el ámbito y la longitud antes de recorrer los encargos.
const planHeader = z.strictObject({
  ...scope,
  tasks: z.custom<unknown[]>(Array.isArray),
});
const planTasks = z.array(taskSchema).min(1);

type Role = z.infer<typeof taskRole>;
export type Task = Omit<z.infer<typeof taskSchema>, "role"> & { role: Role };
export type Policy = z.input<typeof policySchema>;

const reports: Record<Role, Role[]> = {
  ceo: ["leader", "infrastructure", "ciso", "auditor", "hr"],
  hr: [],
  leader: ["specialist"],
  infrastructure: ["specialist"],
  ciso: ["specialist"],
  specialist: [],
  auditor: [],
};

function route(task: Task, models: Policy["models"]) {
  const match = models
    .filter((m) => !task.localOnly || m.location === "local")
    .filter((m) => m.efforts.includes(task.effort))
    .sort((a, b) => a.costPerMillion - b.costPerMillion)[0];
  if (!match) throw new Error("NO_MODEL");
  return match.id;
}

type Allocation = { task: Task; parent?: Allocation; available: number };

// La identidad y la política proceden del servidor. La propuesta solo contiene trabajo compartido.
export function planWork(policy: unknown, actor: string, proposal: unknown) {
  return prepareWork(policy, actor, proposal).plan;
}

// Una ejecución conserva su política validada y las reservas de los subárboles.
export function prepareWork(policy: unknown, actor: string, proposal: unknown) {
  const config = policySchema.safeParse(policy);
  if (!config.success) throw new Error("INVALID_POLICY");
  const project = config.data;
  const parsed = planHeader.safeParse(proposal);
  if (!parsed.success) throw new Error("INVALID_PLAN");
  const plan = parsed.data;
  const inventory = project.staffing?.inventory;
  if (
    !project.members.includes(actor) ||
    (inventory &&
      (inventory.projectId !== project.projectId ||
        inventory.workspaceId !== project.workspaceId)) ||
    project.workspaceId !== plan.workspaceId ||
    project.projectId !== plan.projectId
  )
    throw new Error("FORBIDDEN");
  if (plan.tasks.length > project.agentLimit) throw new Error("AGENT_LIMIT");
  const checked = planTasks.safeParse(plan.tasks);
  if (!checked.success) throw new Error("INVALID_PLAN");
  const tasks = checked.data;

  const allocations = new Map<string, Allocation>();
  function authorize(task: Task): Allocation {
    if (allocations.has(task.id)) throw new Error("DUPLICATE");
    const parent =
      task.parentId === null ? undefined : allocations.get(task.parentId);
    if (allocations.size === 0) {
      if (task.role !== "ceo" || task.parentId !== null)
        throw new Error("HIERARCHY");
    } else if (!parent || !reports[parent.task.role].includes(task.role)) {
      throw new Error("HIERARCHY");
    }

    const authority = parent?.task ?? project;
    if (authority.localOnly && !task.localOnly) throw new Error("LOCAL_ONLY");
    if (
      task.permissions.some((p) => !authority.permissions.includes(p)) ||
      (task.role === "auditor" && task.permissions.includes("draft"))
    )
      throw new Error("PERMISSION");
    return { task, parent, available: task.limit };
  }

  // El catálogo solo puede intervenir cuando se ha autorizado todo el plan.
  for (const task of tasks) allocations.set(task.id, authorize(task));
  const atLimit =
    allocations.size === project.agentLimit
      ? planHiring(tasks, project.staffing)
      : undefined;
  if (atLimit?.hires.length) throw new Error("AGENT_LIMIT");

  function allocate(slot: Allocation) {
    const { task, parent } = slot;
    // El límite de un hijo incluye todo su subárbol. No puede gastarse en otro hermano.
    if (
      task.tokens > task.limit ||
      task.limit > (parent?.available ?? project.tokenLimit)
    ) {
      throw new Error("BUDGET");
    }
    const model = route(task, project.models);
    if (parent) parent.available -= task.limit;
    slot.available -= task.tokens;
    return { ...task, model };
  }
  const planned = [...allocations.values()].map(allocate);
  function reserveHiring(count: number) {
    if (!count) return;
    // Los encargos de RRHH comparten un residente. Cada lote conserva su
    // propia clave de evento, incluso después de cerrar la consulta.
    if (
      tasks.length >= project.agentLimit ||
      allocations.size >= MAX_AGENT_LIMIT
    )
      throw new Error("AGENT_LIMIT");
    if (!project.staffing?.tokensPerHire) throw new Error("BUDGET");
    const slot = authorize(
      hiringTask(
        planned[0]!.id,
        new Set(allocations.keys()),
        count * project.staffing.tokensPerHire,
      ),
    );
    const assignment = allocate(slot);
    allocations.set(slot.task.id, slot);
    return assignment;
  }
  const { resources, hires } = atLimit ?? planHiring(tasks, project.staffing);
  const hr = reserveHiring(hires.length);
  if (hr) planned.splice(1, 0, hr);
  const assignments = planned.map((task) => ({
    ...task,
    ...(resources.has(task.id) && { resources: resources.get(task.id) }),
  }));

  const initial = {
    assignments,
    hires,
    inventory,
    reservedTokens: assignments.reduce((total, task) => total + task.tokens, 0),
    scene: assignments.map(({ role }, i) => ({
      desk: i + 1,
      role,
      state: "planned",
    })),
  };

  function requestHire(
    task: Task,
    requestedBy: string,
    needs: z.infer<typeof requirements>,
    installed: ReadonlySet<string>,
    pending: ReadonlySet<string>,
  ) {
    const selection = selectResources(
      [{ task, requestedBy, needs }],
      project.staffing,
      installed,
      pending,
    );
    return {
      resources: selection.resources.get(task.id)!,
      hires: selection.hires,
      hr: reserveHiring(selection.hires.length),
    };
  }
  // Una alternativa aceptada puede cubrir una necesidad cuya primera alta se canceló.
  function installedResources(
    task: Task,
    needs: z.infer<typeof requirements>,
    installed: ReadonlySet<string>,
  ) {
    if (!needs.length) return [];
    const selection = selectResources(
      [{ task, requestedBy: task.id, needs }],
      project.staffing,
      installed,
    );
    if (!selection.hires.length) return selection.resources.get(task.id);
  }
  function profilesFor(ids: ReadonlySet<string>) {
    return (
      project.staffing?.catalog.filter((profile) => ids.has(profile.id)) ?? []
    );
  }
  return { plan: initial, requestHire, installedResources, profilesFor };
}
