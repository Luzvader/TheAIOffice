import { z } from "zod";

const id = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const tokens = z.int().positive().max(1_000_000_000);
const effort = z.enum(["low", "medium", "high"]);
const permissions = z.array(z.enum(["read", "draft", "review"])).max(3);
const scope = { workspaceId: id, projectId: id };

const model = z.strictObject({
  id,
  location: z.enum(["local", "cloud"]),
  efforts: z.array(effort).min(1),
  costPerMillion: z.number().nonnegative(),
});

const policySchema = z.strictObject({
  ...scope,
  members: z.array(id),
  tokenLimit: tokens,
  permissions,
  localOnly: z.boolean(),
  models: z
    .array(model)
    .max(100)
    .refine(
      (models) => new Set(models.map((m) => m.id)).size === models.length,
    ),
});

const taskSchema = z.strictObject({
  id,
  parentId: id.nullable(),
  role: z.enum([
    "ceo",
    "leader",
    "infrastructure",
    "ciso",
    "specialist",
    "auditor",
  ]),
  goal: z.string().trim().min(1).max(500),
  acceptance: z.string().trim().min(1).max(500),
  permissions,
  effort,
  localOnly: z.boolean(),
  tokens,
  limit: tokens,
});

const planSchema = z.strictObject({
  ...scope,
  tasks: z.array(taskSchema).min(1).max(100),
});

type Task = z.infer<typeof taskSchema>;
type Policy = z.infer<typeof policySchema>;
type Role = Task["role"];

const reports: Record<Role, Role[]> = {
  ceo: ["leader", "infrastructure", "ciso", "auditor"],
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

type Allocation = { task: Task; available: number };

// La identidad y la política proceden del servidor. La propuesta solo contiene trabajo compartido.
export function planWork(policy: unknown, actor: string, proposal: unknown) {
  const config = policySchema.safeParse(policy);
  if (!config.success) throw new Error("INVALID_POLICY");
  const project = config.data;
  const parsed = planSchema.safeParse(proposal);
  if (!parsed.success) throw new Error("INVALID_PLAN");
  const plan = parsed.data;
  if (
    !project.members.includes(actor) ||
    project.workspaceId !== plan.workspaceId ||
    project.projectId !== plan.projectId
  )
    throw new Error("FORBIDDEN");

  // Un padre debe existir antes que sus hijos. El mapa es local y se descarta al fallar.
  const allocations = new Map<string, Allocation>();
  const assignments = plan.tasks.map((task, index) => {
    if (allocations.has(task.id)) throw new Error("DUPLICATE");
    const parent =
      task.parentId === null ? undefined : allocations.get(task.parentId);
    if (index === 0) {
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

    // El límite de un hijo incluye todo su subárbol. No puede gastarse en otro hermano.
    if (
      task.tokens > task.limit ||
      task.limit > (parent?.available ?? project.tokenLimit)
    ) {
      throw new Error("BUDGET");
    }
    if (parent) parent.available -= task.limit;
    allocations.set(task.id, { task, available: task.limit - task.tokens });
    return { ...task, model: route(task, project.models) };
  });

  return {
    assignments,
    reservedTokens: assignments.reduce((total, task) => total + task.tokens, 0),
    scene: assignments.map(({ role }, i) => ({
      desk: i + 1,
      role,
      state: "planned",
    })),
  };
}
