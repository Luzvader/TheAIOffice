import { subscribe, runPath } from "./link.mjs";
import { capacity } from "./staffing.mjs";
import { changeSet } from "./editor.mjs";
import { projectLayout, projectStaff } from "./project.mjs";

const deny = () => {
  throw new Error("DENIED");
};
const post = (body, csrf) => ({
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Office-CSRF": csrf },
  body: JSON.stringify(body),
});
const options = {
  cache: "no-store",
  redirect: "error",
  credentials: "same-origin",
};

export async function login(code, signal) {
  const result = await fetch("/login", {
    ...options,
    ...post({ code }, "login"),
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!result.ok) deny();
}

// No conservar el informe completo en la vista, solo los campos de trabajo compartidos.
function summaries(tasks, project, plan) {
  if (!Array.isArray(tasks)) deny();
  return tasks
    .filter((t) => t.state !== "revoked")
    .map((t) => {
      const { officeId, correlationId, summary, state, evidence } = t;
      if (
        officeId !== plan.id ||
        typeof summary !== "string" ||
        summary.length > 500 ||
        !["review", "changes", "accepted"].includes(state) ||
        !Array.isArray(evidence)
      )
        deny();
      runPath(project, correlationId);
      return {
        correlationId,
        summary,
        state,
        evidence: evidence.map(({ agentId, result }) => {
          if (
            !plan.agents.some((a) => a.id === agentId) ||
            typeof result !== "string" ||
            result.length > 500
          )
            deny();
          return { agentId, result };
        }),
      };
    });
}

export function connectProject(project, publish, transport = {}) {
  return openProject(project, publish, transport);
}

function openProject(project, publish, transport, previous) {
  const {
    request = fetch,
    schedule = setTimeout,
    Source,
    example = false,
  } = transport;
  if (typeof project !== "string" || !/^[a-z][a-z0-9-]{0,47}$/.test(project))
    deny();
  const base = "/projects/" + project,
    office = example ? "/local/studio/" + project : base + "/office";
  const controller = new AbortController();
  const { signal } = controller;
  let { csrf, plan, canEdit = false, run } = previous ?? {};
  let timer,
    stop,
    tasks = [],
    snapshot = [],
    last,
    revision = 0;
  function close() {
    controller.abort();
    clearTimeout(timer);
    stop?.();
    snapshot = tasks = [];
    plan = csrf = run = last = undefined;
    canEdit = false;
  }
  // Una conexión nueva debe confirmar la misma sesión, oficina y permiso.
  // La fuente y el sondeo anteriores no se reutilizan ni publican al volver.
  function suspend() {
    const expected = { csrf, plan, canEdit, run };
    close();
    return () => openProject(project, publish, transport, expected);
  }
  function lost() {
    if (signal.aborted) return;
    close();
    publish(null);
  }
  async function read(path, body) {
    const result = await request(path, {
      ...options,
      ...(body && post(body, csrf)),
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    });
    if (!result.ok || signal.aborted) deny();
    return result.json();
  }
  async function session() {
    if (example) return;
    const value = (await read("/session")).csrf;
    if (
      signal.aborted ||
      typeof value !== "string" ||
      !/^[a-zA-Z0-9_-]{43}$/.test(value) ||
      (csrf && csrf !== value)
    )
      deny();
    csrf = value;
  }
  function send() {
    if (signal.aborted) return;
    const next = { plan, canEdit, tasks, run, snapshot };
    const serialized = JSON.stringify(next);
    if (last === serialized) return;
    last = serialized;
    publish(next);
  }
  function select(id) {
    if (signal.aborted || !tasks.some((t) => t.correlationId === id)) deny();
    stop?.();
    run = id;
    snapshot = [];
    stop = subscribe(
      runPath(project, id),
      (rows) => {
        if (signal.aborted || run !== id) return;
        try {
          if (!rows) deny();
          projectStaff(plan, rows);
          snapshot = rows;
          send();
        } catch {
          lost();
        }
      },
      Source,
    );
    send();
  }
  async function refresh() {
    if (signal.aborted) return;
    const stamp = revision;
    try {
      await session();
      const [next, access, reports] = await Promise.all([
        read(office),
        example ? { canEdit: true } : read(office + "/access"),
        example ? { tasks: [] } : read(base + "/tasks"),
      ]);
      await session();
      if (signal.aborted) return;
      if (
        (plan && plan.id !== next.id) ||
        typeof access.canEdit !== "boolean" ||
        (plan && canEdit !== access.canEdit)
      )
        deny();
      if (stamp === revision) {
        projectLayout(next, plan);
        canEdit = access.canEdit;
        plan = next;
        tasks = summaries(reports.tasks, project, plan);
        if (run && !tasks.some((t) => t.correlationId === run)) deny();
        if (!stop && tasks.length) select(run ?? tasks[0].correlationId);
        else send();
      }
      if (!signal.aborted) timer = schedule(refresh, 2000);
    } catch {
      lost();
    }
  }
  async function save(draft) {
    if (!canEdit || signal.aborted || draft.id !== plan.id) deny();
    return write(changeSet(plan, draft));
  }
  async function saveStaffing(settings) {
    if (!canEdit || signal.aborted) deny();
    const before = capacity(5, plan);
    const next = capacity(5, settings, before);
    const patch = {};
    if (before.agentLimit !== next.agentLimit)
      patch.agentLimit = next.agentLimit;
    if (before.agentTeams.length !== next.agentTeams.length)
      patch.agentTeams = next.agentTeams;
    if (Object.keys(patch).length) await write(patch);
  }
  async function write(body) {
    try {
      await session();
      const saved = await read(office, body);
      await session();
      if (signal.aborted || saved.id !== plan.id) deny();
      projectLayout(saved, plan);
      if (body.agentTeams || body.agentLimit) {
        const confirmed = capacity(5, saved);
        if (
          (body.agentLimit && confirmed.agentLimit !== body.agentLimit) ||
          (body.agentTeams &&
            JSON.stringify(confirmed.agentTeams) !==
              JSON.stringify(body.agentTeams))
        )
          deny();
      }
      revision++;
      plan = saved;
      send();
    } catch {
      lost();
      deny();
    }
  }
  async function logout() {
    const token = csrf;
    close();
    if (example) return;
    const result = await request("/logout", {
      ...options,
      ...post({}, token),
      signal: AbortSignal.timeout(8000),
    });
    if (!result.ok) deny();
  }
  return {
    ready: refresh(),
    select,
    save,
    saveStaffing,
    close,
    logout,
    suspend,
  };
}
