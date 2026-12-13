import { randomUUID } from "node:crypto";
import { z } from "zod";
import { prepareWork, requirements, type resourceProfile } from "./office.ts";

const id = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);
const scope = { workspaceId: id, projectId: id };
const principal = z.object({ ...scope, userId: id });
const project = z.object({ ...scope, members: z.array(id) });
const common = {
  schemaVersion: z.literal(1),
  commandId: id,
  taskId: id,
  expectedVersion: z.int().positive(),
};
export const taskCommand = z.union([
  z.strictObject({
    ...common,
    action: z.literal("request-hire"),
    attemptId: id,
    targetId: id.optional(),
    requires: requirements,
  }),
  z.strictObject({
    ...common,
    action: z.enum([
      "plan",
      "block",
      "unblock",
      "queue",
      "accept",
      "correct",
      "cancel",
    ]),
  }),
  z.strictObject({
    ...common,
    action: z.enum(["start", "lost", "fail", "confirm-cancel"]),
    attemptId: id,
  }),
  z.strictObject({
    ...common,
    action: z.enum(["submit", "no-effect"]),
    attemptId: id,
    evidenceId: id,
  }),
]);

type Command = z.infer<typeof taskCommand>;
type Assignment = ReturnType<typeof prepareWork>["plan"]["assignments"][number];
type State =
  | "draft"
  | "planned"
  | "blocked"
  | "queued"
  | "running"
  | "review"
  | "uncertain"
  | "accepted"
  | "failed"
  | "cancelled"
  | "cancelling";
type View = {
  desk: number;
  role: Assignment["role"];
  state: State;
  version: number;
};
type Task = View & {
  assignment: Assignment;
  needs: z.infer<typeof requirements>;
  id: string;
  parentId: string | null;
  attempts: number;
  attemptId?: string;
  worker?: string;
  pendingCancel: boolean;
  afterCancel: "cancelled" | "failed";
};

export type TaskEvent = Readonly<
  View & {
    schemaVersion: 1;
    workspaceId: string;
    projectId: string;
    correlationId: string;
    taskId: string;
    authorId: string;
    commandId: string;
    action: Command["action"] | "created" | "late-result";
    attemptId?: string;
    evidenceId?: string;
  }
>;

// El adaptador solo puede persistir los perfiles vinculados a una aceptación
// auténtica del motor. No viajan en la proyección ni en el evento serializado.
const approvals = new WeakMap<TaskEvent, z.infer<typeof resourceProfile>[]>();
export function acceptedProfiles(event: TaskEvent) {
  const profiles = approvals.get(event);
  return profiles && structuredClone(profiles);
}

type Options = {
  policy: unknown;
  proposal: unknown;
  sessionId: string;
  resolveSession: (sessionId: string) => unknown;
  maxAttempts?: number;
};

function projectView({ desk, role, state, version }: View): View {
  return { desk, role, state, version };
}

function closed({ state }: Task) {
  return state === "accepted" || state === "failed" || state === "cancelled";
}

// Una instancia por plan. El adaptador de confianza comprueba la afiliación vigente.
export function createTaskRun({
  policy,
  proposal,
  sessionId,
  resolveSession,
  maxAttempts = 3,
}: Options) {
  const checked = project.safeParse(policy);
  if (!checked.success || !Number.isSafeInteger(maxAttempts) || maxAttempts < 1)
    throw new Error("INVALID_POLICY");
  const { workspaceId, projectId, members } = checked.data;

  function identify(session: string) {
    const actor = principal.safeParse(resolveSession(session));
    if (
      !actor.success ||
      actor.data.workspaceId !== workspaceId ||
      actor.data.projectId !== projectId ||
      !members.includes(actor.data.userId)
    )
      throw new Error("FORBIDDEN");
    return actor.data.userId;
  }
  const creator = identify(sessionId);
  const { plan, requestHire, installedResources, profilesFor } = prepareWork(
    policy,
    creator,
    proposal,
  );
  const initialHr = plan.assignments.find((a) => a.role === "hr");
  const hires = plan.hires.map((h) => ({ ...h, hiringId: initialHr!.id }));
  const installed = new Set(plan.inventory?.installed);
  const correlationId = randomUUID();
  const events: TaskEvent[] = [];
  const tasks = new Map<string, Task>();
  const attempts = new Set<string>();
  const receipts = new Map<
    string,
    { fingerprint: string; events: TaskEvent[] }
  >();

  function record(
    task: Task,
    state: State,
    action: TaskEvent["action"],
    authorId: string,
    commandId: string,
    evidenceId?: string,
  ) {
    task.state = state;
    task.version++;
    events.push(
      Object.freeze({
        ...projectView(task),
        schemaVersion: 1,
        workspaceId,
        projectId,
        correlationId,
        authorId,
        commandId,
        taskId: task.id,
        action,
        ...(task.attemptId && { attemptId: task.attemptId }),
        ...(evidenceId && { evidenceId }),
      }),
    );
  }

  function initialNeeds(assignment: Assignment) {
    return [...(assignment.requires ?? []), ...(assignment.teamRequest ?? [])];
  }

  function addTask(assignment: Assignment) {
    const { id, parentId, role } = assignment;
    const task: Task = {
      assignment,
      needs: initialNeeds(assignment),
      id,
      parentId,
      role,
      desk: tasks.size + 1,
      state: "draft",
      version: 0,
      attempts: 0,
      pendingCancel: false,
      afterCancel: "cancelled",
    };
    tasks.set(id, task);
    record(task, "draft", "created", creator, correlationId);
  }
  plan.assignments.forEach(addTask);

  function requireResources(task: Task) {
    // Solo se heredan las necesidades iniciales del superior. Los refuerzos
    // posteriores de un equipo no detienen los demás encargos ni a RRHH.
    let current: Task | undefined = task;
    while (current) {
      const needs =
        current === task ? task.needs : initialNeeds(current.assignment);
      if (!installedResources(current.assignment, needs, installed))
        throw new Error("HIRING_PENDING");
      current = current.parentId ? tasks.get(current.parentId) : undefined;
    }
  }

  function activateHiring(id: string) {
    const activated = new Set<string>();
    for (const hire of hires) {
      if (hire.hiringId !== id) continue;
      const needed = [...tasks.values()].some(
        (t) =>
          !closed(t) &&
          t.state !== "cancelling" &&
          t.assignment.resources?.includes(hire.resourceId),
      );
      if (needed && !installed.has(hire.resourceId)) {
        installed.add(hire.resourceId);
        activated.add(hire.resourceId);
      }
    }
    for (const t of tasks.values()) {
      if (
        closed(t) ||
        t.state === "cancelling" ||
        !t.assignment.resources?.some((key) => !installed.has(key))
      )
        continue;
      const replacement = installedResources(t.assignment, t.needs, installed);
      if (replacement) t.assignment.resources = replacement;
    }
    return profilesFor(activated);
  }
  const children = (task: Task) =>
    [...tasks.values()].filter((item) => item.parentId === task.id);

  function cancel(task: Task, author: string, commandId: string) {
    if (closed(task) || task.state === "cancelling") return;
    const subtree = children(task);
    for (const child of subtree) cancel(child, author, commandId);
    task.pendingCancel = task.state === "running" || task.state === "uncertain";
    const waiting =
      task.pendingCancel || subtree.some((child) => !closed(child));
    record(
      task,
      waiting ? "cancelling" : "cancelled",
      "cancel",
      author,
      commandId,
    );
  }

  function settle(task: Task, author: string, commandId: string) {
    if (task.pendingCancel || children(task).some((child) => !closed(child)))
      return;
    record(task, task.afterCancel, "confirm-cancel", author, commandId);
    const parent = task.parentId && tasks.get(task.parentId);
    if (parent && parent.state === "cancelling")
      settle(parent, author, commandId);
  }

  function apply(task: Task, cmd: Command, author: string) {
    const { action, commandId, expectedVersion } = cmd;
    const late =
      action === "submit" &&
      (task.state === "cancelled" || task.state === "cancelling");
    if (
      expectedVersion !== task.version &&
      !(late && expectedVersion < task.version)
    )
      throw new Error("VERSION_CONFLICT");
    if ("attemptId" in cmd && action !== "start") {
      if (task.attemptId !== cmd.attemptId) throw new Error("ATTEMPT");
      if (task.worker !== author) throw new Error("FORBIDDEN");
    } else if (
      action !== "accept" &&
      action !== "correct" &&
      author !== creator
    ) {
      throw new Error("FORBIDDEN");
    }
    // El bloqueo detiene nuevas asignaciones, sin impedir la conciliación.
    if (
      action === "plan" ||
      action === "queue" ||
      action === "start" ||
      action === "request-hire"
    ) {
      let ancestorId = task.parentId;
      while (ancestorId) {
        const ancestor = tasks.get(ancestorId);
        if (!ancestor || ancestor.state === "draft") throw new Error("PARENT");
        if (ancestor.state === "blocked") throw new Error("ANCESTOR_BLOCKED");
        ancestorId = ancestor.parentId;
      }
    }
    const emit = (state: State) =>
      record(
        task,
        state,
        action,
        author,
        commandId,
        "evidenceId" in cmd ? cmd.evidenceId : undefined,
      );
    if (late)
      return record(
        task,
        task.state,
        "late-result",
        author,
        commandId,
        cmd.evidenceId,
      );
    if (closed(task)) throw new Error("TRANSITION");
    const requireState = (...allowed: State[]) => {
      if (!allowed.includes(task.state)) throw new Error("TRANSITION");
    };

    switch (action) {
      case "request-hire": {
        requireState("running");
        const target = tasks.get(cmd.targetId ?? task.id);
        if (
          (task.role !== "ceo" && task.role !== "leader") ||
          !target ||
          target.role === "hr" ||
          (target !== task && target.parentId !== task.id)
        )
          throw new Error("HIERARCHY");
        if (
          closed(target) ||
          target.state === "queued" ||
          target.state === "cancelling" ||
          target.state === "uncertain" ||
          target.state === "review"
        )
          throw new Error("TRANSITION");

        const pending = new Set<string>();
        for (const hire of hires) {
          const batch = tasks.get(hire.hiringId)!;
          if (!closed(batch) && batch.state !== "cancelling")
            pending.add(hire.resourceId);
        }
        const addition = requestHire(
          target.assignment,
          task.id,
          cmd.requires,
          installed,
          pending,
        );
        for (const need of cmd.requires) {
          if (
            !target.needs.some(
              (n) => n.kind === need.kind && n.capability === need.capability,
            )
          )
            target.needs.push(need);
        }
        target.assignment.resources = [
          ...new Set([
            ...(target.assignment.resources ?? []),
            ...addition.resources,
          ]),
        ];
        emit("running");
        if (addition.hr) {
          const hiringId = addition.hr.id;
          for (const hire of addition.hires) hires.push({ ...hire, hiringId });
          addTask(addition.hr);
        }
        return;
      }
      case "plan":
        requireState("draft");
        return emit("planned");
      case "block":
        requireState("planned");
        return emit("blocked");
      case "unblock":
        requireState("blocked");
        return emit("planned");
      case "queue":
        requireState("planned");
        requireResources(task);
        return emit("queued");
      case "start":
        requireState("queued");
        requireResources(task);
        if (attempts.has(cmd.attemptId)) throw new Error("ATTEMPT");
        attempts.add(cmd.attemptId);
        task.attempts++;
        task.attemptId = cmd.attemptId;
        task.worker = author;
        return emit("running");
      case "lost":
        requireState("running");
        return emit("uncertain");
      case "submit":
        requireState("running", "uncertain");
        requireResources(task);
        return emit("review");
      case "accept":
      case "correct":
        requireState("review");
        if (task.worker === author) throw new Error("SELF_REVIEW");
        if (action === "accept") {
          // Un alta cancelada se puede sustituir. El destinatario aún tiene
          // que demostrar que dispone del recurso antes de entregar.
          if (
            children(task).some((child) =>
              child.role === "hr" ? !closed(child) : child.state !== "accepted",
            )
          )
            throw new Error("CHILDREN");
          const activated =
            task.role === "hr" ? activateHiring(task.id) : undefined;
          emit("accepted");
          if (activated) approvals.set(events.at(-1)!, activated);
          return;
        }
        break;
      case "no-effect":
        requireState("uncertain");
        break;
      case "fail":
        requireState("running");
        break;
      case "cancel":
        if (task.state === "cancelling") throw new Error("TRANSITION");
        return cancel(task, author, commandId);
      case "confirm-cancel":
        requireState("cancelling");
        if (!task.pendingCancel) throw new Error("TRANSITION");
        task.pendingCancel = false;
        if (children(task).every(closed))
          return settle(task, author, commandId);
        return emit("cancelling");
    }

    if (task.attempts >= maxAttempts) {
      const subtree = children(task);
      for (const child of subtree) cancel(child, author, commandId);
      task.afterCancel = "failed";
      return emit(subtree.every(closed) ? "failed" : "cancelling");
    }
    emit("planned");
    delete task.attemptId;
    delete task.worker;
  }

  // Operación síncrona. Cada comando válido se aplica una sola vez en esta ejecución.
  function dispatch(session: string, input: unknown) {
    const author = identify(session);
    const parsed = taskCommand.safeParse(input);
    if (!parsed.success) throw new Error("INVALID_COMMAND");
    const cmd = parsed.data;
    const fingerprint = JSON.stringify([author, cmd]);
    const receipt = receipts.get(cmd.commandId);
    if (receipt) {
      if (receipt.fingerprint !== fingerprint)
        throw new Error("IDEMPOTENCY_CONFLICT");
      return receipt.events.slice();
    }
    const task = tasks.get(cmd.taskId);
    if (!task) throw new Error("UNKNOWN_TASK");
    const offset = events.length;
    apply(task, cmd, author);
    const result = events.slice(offset);
    receipts.set(cmd.commandId, { fingerprint, events: result });
    return result.slice();
  }

  // Solo scene y changes son proyecciones públicas. El cursor cuenta eventos ya recibidos.
  return {
    dispatch,
    staffing(session: string) {
      if (identify(session) !== creator) throw new Error("FORBIDDEN");
      const current = [...tasks.values()];
      const assignments = current.map((t) => t.assignment);
      const hrActive = current.some((t) => t.role === "hr" && !closed(t));
      return structuredClone({
        activeAgents:
          current.filter((t) => t.role !== "hr").length + Number(hrActive),
        assignments,
        hires,
        reservedTokens: assignments.reduce((sum, a) => sum + a.tokens, 0),
      });
    },
    inventory(session: string) {
      if (identify(session) !== creator) throw new Error("FORBIDDEN");
      return { workspaceId, projectId, installed: [...installed] };
    },
    history(session: string) {
      identify(session);
      return events.slice();
    },
    scene(session: string) {
      identify(session);
      return [...tasks.values()].map(projectView);
    },
    changes(session: string, cursor = 0) {
      identify(session);
      if (!Number.isSafeInteger(cursor) || cursor < 0 || cursor > events.length)
        throw new Error("INVALID_CURSOR");
      return events.slice(cursor).map(projectView);
    },
  };
}
