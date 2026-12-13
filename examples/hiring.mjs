import { planWork } from "../src/office.ts";
import { createTaskRun } from "../src/tasks.ts";
import project from "./project.json" with { type: "json" };
import plan from "./plan.json" with { type: "json" };

const { workspaceId, projectId } = project;
const proposal = structuredClone(plan);
const [ceo, ux, design] = proposal.tasks;
ux.requires = [{ capability: "contraste", kind: "skill" }];
ux.teamRequest = [{ capability: "vista-movil", kind: "plugin" }];
design.requires = [{ capability: "prototipos", kind: "agent" }];

function entry(id, kind, capability, action) {
  return {
    id,
    kind,
    action,
    capabilities: [capability],
    permissions: ["read"],
    location: "local",
    trial: "passed",
  };
}

const staffing = {
  inventory: { workspaceId, projectId, installed: [] },
  tokensPerHire: 125,
  catalog: [
    entry("contraste-v1", "skill", "contraste", "install"),
    entry("visor-v1", "plugin", "vista-movil", "install"),
    entry("diseno-movil-v1", "agent", "prototipos", "create"),
    entry("teclado-v1", "skill", "navegacion-teclado", "install"),
  ],
};
const policy = { ...project, staffing };
const { hires, assignments } = planWork(policy, "ines", proposal);
const hr = assignments.find((a) => a.role === "hr");

console.log(
  "Clara · RRHH · Simulación local sin descargas ni instalaciones reales",
);
for (const hire of hires) {
  const route = hire.requestedBy === ceo.id ? "CEO → RRHH" : "UX → CEO → RRHH";
  const action = hire.action === "create" ? "crear" : "instalar";
  const kind = { agent: "agente", skill: "skill", plugin: "plugin" };
  console.log(route, "·", action, kind[hire.kind], hire.resourceId);
}
console.log("Reserva de RRHH", hr.tokens, "tokens del presupuesto del CEO");

const run = createTaskRun({
  policy,
  proposal,
  sessionId: "ines",
  resolveSession: (userId) => ({ workspaceId, projectId, userId }),
});
let sequence = 0;
function send(taskId, action, fields = {}, user = "ines") {
  const last = run.history(user).findLast((e) => e.taskId === taskId);
  return run.dispatch(user, {
    schemaVersion: 1,
    taskId,
    action,
    commandId: "step-" + ++sequence,
    expectedVersion: last.version,
    ...fields,
  });
}

for (const task of [ceo, hr, ux, design]) send(task.id, "plan");
send(hr.id, "queue");
send(hr.id, "start", { attemptId: "prueba" });
send(hr.id, "submit", { attemptId: "prueba", evidenceId: "pruebas-ux" });
send(hr.id, "accept", {}, "leo");
staffing.inventory = run.inventory("ines");
console.log(
  "Leo valida las incorporaciones ·",
  staffing.inventory.installed.join(", "),
);
send(ux.id, "queue");
send(design.id, "queue");
console.log(
  "CEO → UX → Diseño en cola con",
  assignments.find((a) => a.id === design.id).resources.join(", "),
);

const active = { attemptId: "ux-en-curso" };
send(ux.id, "start", active);
const [, vacancy] = send(ux.id, "request-hire", {
  ...active,
  requires: [{ capability: "navegacion-teclado" }],
});
console.log("UX en curso → CEO → RRHH · Solicitud de navegación por teclado");
send(vacancy.taskId, "plan");
send(vacancy.taskId, "queue");
send(vacancy.taskId, "start", { attemptId: "prueba-teclado" });
send(vacancy.taskId, "submit", {
  attemptId: "prueba-teclado",
  evidenceId: "teclado-ok",
});
send(vacancy.taskId, "accept", {}, "leo");
const [result] = send(ux.id, "submit", { ...active, evidenceId: "ux-ok" });
console.log("UX entrega con el mismo intento", result.attemptId);
staffing.inventory = run.inventory("ines");
console.log(
  "Siguiente encargo ·",
  planWork(policy, "ines", proposal).hires.length,
  "nuevas incorporaciones",
);
