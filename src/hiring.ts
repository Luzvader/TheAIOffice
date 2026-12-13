import type { Policy, Task } from "./office.ts";

type Resource = NonNullable<Policy["staffing"]>["catalog"][number];
type Hire = Pick<Resource, "kind" | "action"> & {
  requestedBy: string;
  taskId: string;
  resourceId: string;
};

function compatible(resource: Resource, task: Task) {
  return (
    resource.trial === "passed" &&
    (!task.localOnly || resource.location === "local") &&
    resource.permissions.every((p) => task.permissions.includes(p))
  );
}

type Vacancy = {
  taskId: string;
  requestedBy: string;
  matches: Resource[];
};

type Request = {
  task: Task;
  requestedBy: string;
  needs: NonNullable<Task["requires"]>;
};

export function planHiring(tasks: Task[], staffing: Policy["staffing"]) {
  const requests: Request[] = [];
  for (const task of tasks) {
    if (task.requires) {
      if (!task.parentId) throw new Error("HIERARCHY");
      requests.push({ task, requestedBy: task.parentId, needs: task.requires });
    }
    if (task.teamRequest) {
      if (task.role !== "leader") throw new Error("HIERARCHY");
      requests.push({ task, requestedBy: task.id, needs: task.teamRequest });
    }
  }
  return selectResources(requests, staffing);
}

// Primero lo instalado, luego lo que está en revisión y por último las altas nuevas.
export function selectResources(
  requests: Request[],
  staffing: Policy["staffing"],
  installed: ReadonlySet<string> = new Set(staffing?.inventory.installed),
  pending: ReadonlySet<string> = new Set(),
) {
  const resources = new Map<string, string[]>();
  const hires: Hire[] = [];
  const coverage = new Map<Resource, Set<Vacancy>>();

  function assign(taskId: string, resourceId: string) {
    const ids = resources.get(taskId) ?? [];
    if (!ids.includes(resourceId)) ids.push(resourceId);
    resources.set(taskId, ids);
  }

  for (const { task, requestedBy, needs } of requests) {
    if (!staffing) throw new Error("NO_CAPABILITY");
    const candidates = staffing.catalog.filter((r) => compatible(r, task));
    for (const { capability, kind } of needs) {
      const matches = candidates.filter(
        (r) =>
          (!kind || kind === r.kind) && r.capabilities.includes(capability),
      );
      if (!matches.length) throw new Error("NO_CAPABILITY");
      const existing =
        matches.find((r) => installed.has(r.id)) ??
        matches.find((r) => pending.has(r.id));
      if (existing) {
        assign(task.id, existing.id);
        continue;
      }
      const vacancy = { taskId: task.id, requestedBy, matches };
      for (const match of matches) {
        if (!coverage.has(match)) coverage.set(match, new Set());
        coverage.get(match)!.add(vacancy);
      }
    }
  }

  // Cada alta cuesta lo mismo. Priorizar la que cubre más requisitos pendientes.
  while (coverage.size) {
    const [resource, needs] = [...coverage].sort(
      (a, b) => b[1].size - a[1].size,
    )[0]!;
    const { taskId, requestedBy } = needs.values().next().value!;
    hires.push({
      taskId,
      requestedBy,
      resourceId: resource.id,
      kind: resource.kind,
      action: resource.action,
    });
    for (const need of needs) {
      assign(need.taskId, resource.id);
      for (const option of need.matches) {
        const remaining = coverage.get(option)!;
        remaining.delete(need);
        if (!remaining.size) coverage.delete(option);
      }
    }
  }
  return { resources, hires };
}

export function hiringTask(
  ceoId: string,
  ids: Set<string>,
  cost: number,
): Task {
  let id = "hr";
  for (let i = 1; ids.has(id); i++) id = "hr-" + i;
  return {
    id,
    parentId: ceoId,
    role: "hr",
    goal: "Cubrir las vacantes del equipo creando perfiles o incorporando recursos del catálogo autorizado.",
    acceptance:
      "Aportar la prueba de cada incorporación al CEO para revisión y delegación.",
    permissions: [],
    effort: "low",
    localOnly: true,
    tokens: cost,
    limit: cost,
  };
}
