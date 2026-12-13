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

// El catálogo y el resultado de las pruebas sintéticas proceden de la política.
// Una vacante nunca desplaza a un recurso ya disponible en el proyecto.
export function planHiring(tasks: Task[], staffing: Policy["staffing"]) {
  const installed = new Set(staffing?.inventory.installed);
  const resources = new Map<string, string[]>();
  const hires: Hire[] = [];
  const coverage = new Map<Resource, Set<Vacancy>>();

  function assign(taskId: string, resourceId: string) {
    const ids = resources.get(taskId) ?? [];
    if (!ids.includes(resourceId)) ids.push(resourceId);
    resources.set(taskId, ids);
  }

  for (const task of tasks) {
    if (!task.requires && !task.teamRequest) continue;
    if (!task.parentId || (task.teamRequest && task.role !== "leader"))
      throw new Error("HIERARCHY");
    if (!staffing) throw new Error("NO_CAPABILITY");

    const candidates = staffing.catalog.filter((r) => compatible(r, task));
    // El CEO o el líder reparte el encargo. El líder también puede pedir
    // refuerzo para su propio equipo antes de tener especialistas a cargo.
    for (const [requestedBy, needs] of [
      [task.parentId, task.requires],
      [task.id, task.teamRequest],
    ] as const) {
      for (const { capability, kind } of needs ?? []) {
        const matches = candidates.filter(
          (r) =>
            (!kind || kind === r.kind) && r.capabilities.includes(capability),
        );
        if (!matches.length) throw new Error("NO_CAPABILITY");
        const ready = matches.find((r) => installed.has(r.id));
        if (ready) {
          assign(task.id, ready.id);
          continue;
        }
        const vacancy = { taskId: task.id, requestedBy, matches };
        for (const match of matches) {
          if (!coverage.has(match)) coverage.set(match, new Set());
          coverage.get(match)!.add(vacancy);
        }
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
