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

// El catálogo y el resultado de las pruebas sintéticas proceden de la política.
// El plan solo propone necesidades. La activación espera la revisión de RRHH.
export function planHiring(tasks: Task[], staffing: Policy["staffing"]) {
  const available = new Set(staffing?.inventory.installed);
  const resources = new Map<string, string[]>();
  const hires: Hire[] = [];
  for (const task of tasks) {
    if (!task.requires) continue;
    if (!task.parentId) throw new Error("HIERARCHY");
    if (!staffing) throw new Error("NO_CAPABILITY");

    const candidates = staffing.catalog.filter((r) => compatible(r, task));
    const selected = new Set<string>();
    for (const { capability, kind } of task.requires) {
      const matches = candidates.filter(
        (r) =>
          (!kind || kind === r.kind) && r.capabilities.includes(capability),
      );
      const resource = matches.find((r) => available.has(r.id)) ?? matches[0];
      if (!resource) throw new Error("NO_CAPABILITY");
      selected.add(resource.id);
      if (available.has(resource.id)) continue;

      // El superior que reparte el trabajo eleva la vacante al CEO.
      hires.push({
        requestedBy: task.parentId,
        taskId: task.id,
        resourceId: resource.id,
        kind: resource.kind,
        action: resource.action,
      });
      available.add(resource.id);
    }
    resources.set(task.id, [...selected]);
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
