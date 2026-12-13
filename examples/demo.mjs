import { planWork } from "../src/office.ts";
import project from "./project.json" with { type: "json" };
import plan from "./plan.json" with { type: "json" };

const { assignments, reservedTokens } = planWork(project, "ines", plan);
console.log("Simulación local · Sin llamadas a modelos");
console.table(
  assignments.map(({ id, parentId, role, model, effort, tokens }) => ({
    encargo: id,
    dependeDe: parentId ?? "—",
    rol: role,
    modelo: model,
    esfuerzo: effort,
    tokens,
  })),
);
console.log("Tokens asignados", reservedTokens, "de", project.tokenLimit);
