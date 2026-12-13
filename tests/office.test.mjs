import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { planWork, policySchema } from "../src/office.ts";

function fixture(name) {
  return JSON.parse(
    readFileSync(
      new URL("../examples/" + name + ".json", import.meta.url),
      "utf8",
    ),
  );
}

function simulate(change = () => {}, actor = "ines") {
  const policy = fixture("project");
  const plan = fixture("plan");
  change(plan.tasks, policy, plan);
  return planWork(policy, actor, plan);
}

function planWithSeats(count, options = {}) {
  return simulate((tasks, policy) => {
    Object.assign(policy, options);
    const audit = tasks[4];
    tasks.splice(count);
    while (tasks.length < count) {
      tasks.push({
        ...audit,
        id: "audit-" + tasks.length,
        tokens: 1,
        limit: 1,
      });
    }
  });
}

test("doce puestos por defecto incluyen dirección, líderes y auditoría", () => {
  assert.equal(policySchema.parse(fixture("project")).agentLimit, 12);
  const full = planWithSeats(12);
  assert.deepEqual(full.scene.slice(0, 5), simulate().scene);
  assert.equal(full.scene.at(-1).desk, 12);
  assert.throws(() => planWithSeats(13), /AGENT_LIMIT/);
});

test("el máximo de la oficina no genera puestos y admite de uno a cien", () => {
  assert.equal(planWithSeats(1, { agentLimit: 1 }).scene.length, 1);
  assert.equal(planWithSeats(5, { agentLimit: 100 }).scene.length, 5);
  for (const limit of [5, 13, 100]) {
    assert.equal(
      planWithSeats(limit, { agentLimit: limit }).assignments.length,
      limit,
    );
    assert.throws(
      () => planWithSeats(limit + 1, { agentLimit: limit }),
      /AGENT_LIMIT/,
    );
  }
  assert.throws(
    () => planWithSeats(5, { agentLimit: 4, tokenLimit: 1 }),
    /AGENT_LIMIT/,
  );
});

test("se comprueba el ámbito y el número de plazas antes de recorrer un plan excesivo", () => {
  const policy = { ...fixture("project"), agentLimit: 100 };
  const proposal = fixture("plan");
  let reads = 0;
  const sample = proposal.tasks[4];
  while (proposal.tasks.length < 101) {
    proposal.tasks.push({
      ...sample,
      id: "audit-" + proposal.tasks.length,
      get goal() {
        reads++;
        return sample.goal;
      },
    });
  }
  assert.throws(() => planWork(policy, "eva", proposal), /FORBIDDEN/);
  assert.throws(() => planWork(policy, "ines", proposal), /AGENT_LIMIT/);
  assert.equal(reads, 0);
});

test("solo la política del servidor puede fijar un máximo entero válido", () => {
  for (const agentLimit of [0, -1, 101, 2.5, "12", true, null, NaN, Infinity])
    assert.throws(() => planWithSeats(5, { agentLimit }), /INVALID_POLICY/);
  assert.throws(
    () => planWithSeats(5, { agentTeams: ["QA"] }),
    /INVALID_POLICY/,
  );
  assert.throws(
    () =>
      simulate((_, __, plan) => {
        plan.agentLimit = 100;
      }),
    /INVALID_PLAN/,
  );
  assert.throws(
    () =>
      simulate((_, policy) => {
        policy.agentLimit = 1;
      }, "eva"),
    /FORBIDDEN/,
  );
});

test("el CEO reparte cinco encargos sin contar dos veces el presupuesto", () => {
  const result = simulate();
  assert.equal(result.reservedTokens, 8500);
  assert.deepEqual(
    result.assignments.map((a) => [a.id, a.parentId, a.model]),
    [
      ["plan", null, "api-pro"],
      ["ux", "plan", "local-pro"],
      ["design", "ux", "local-base"],
      ["qa", "ux", "local-base"],
      ["audit", "plan", "local-pro"],
    ],
  );
  assert.equal(
    result.assignments[2].acceptance,
    fixture("plan").tasks[2].acceptance,
  );
  assert.deepEqual(simulate(undefined, "leo"), result);
});

test("la escena solo recibe puesto, rol y estado", () => {
  const { scene } = simulate();
  assert.equal(scene.length, 5);
  assert.deepEqual(scene[0], { desk: 1, role: "ceo", state: "planned" });
  for (const event of scene)
    assert.deepEqual(Object.keys(event).sort(), ["desk", "role", "state"]);
});

test("el contrato excluye chat y campos extra, incluso en los errores", () => {
  for (const level of ["plan", "task"]) {
    assert.throws(
      () =>
        simulate((tasks, _, plan) => {
          (level === "plan" ? plan : tasks[1]).privateChat = "CENTINELA";
        }),
      { message: "INVALID_PLAN" },
    );
  }
});

test("un actor ajeno al proyecto queda fuera", () => {
  assert.throws(() => simulate(undefined, "eva"), /FORBIDDEN/);
});

for (const key of ["workspaceId", "projectId"]) {
  test("no permite cambiar " + key, () => {
    assert.throws(
      () =>
        simulate((_, __, plan) => {
          plan[key] = "otro";
        }),
      /FORBIDDEN/,
    );
  });
}

for (const role of ["infrastructure", "ciso"]) {
  test(role + " puede liderar especialistas con los mismos límites", () => {
    const result = simulate((t) => {
      t[1].role = role;
    });
    assert.equal(result.assignments[1].role, role);
  });
}

const rejected = [
  [
    "dos raíces",
    (t) => {
      t[1].parentId = null;
    },
    /HIERARCHY/,
  ],
  [
    "raíz sin CEO",
    (t) => {
      t[0].role = "leader";
    },
    /HIERARCHY/,
  ],
  [
    "ciclo",
    (t) => {
      t[1].parentId = "design";
    },
    /HIERARCHY/,
  ],
  [
    "identificador duplicado",
    (t) => {
      t[3].id = "ux";
    },
    /DUPLICATE/,
  ],
  [
    "un especialista intenta delegar",
    (t) => {
      t[3].parentId = "design";
    },
    /HIERARCHY/,
  ],
  [
    "un líder nombra a su propio auditor",
    (t) => {
      t[4].parentId = "ux";
    },
    /HIERARCHY/,
  ],
  [
    "un auditor pide editar",
    (t) => {
      t[4].permissions.push("draft");
    },
    /PERMISSION/,
  ],
  [
    "permisos por encima del líder",
    (t) => {
      t[3].permissions.push("review");
    },
    /PERMISSION/,
  ],
  [
    "permisos por encima del proyecto",
    (_, p) => {
      p.permissions = ["read"];
    },
    /PERMISSION/,
  ],
  [
    "acción desconocida",
    (t) => {
      t[3].permissions.push("shell");
    },
    /INVALID_PLAN/,
  ],
  [
    "tope del proyecto",
    (_, p) => {
      p.tokenLimit = 8999;
    },
    /BUDGET/,
  ],
  [
    "tope del líder compartido entre hijos",
    (t) => {
      t[1].limit = 4999;
    },
    /BUDGET/,
  ],
  [
    "límites de hijos superiores al saldo aunque gasten menos",
    (t) => {
      t[4].limit = 2501;
    },
    /BUDGET/,
  ],
  [
    "consumo superior al límite propio",
    (t) => {
      t[3].tokens++;
    },
    /BUDGET/,
  ],
  [
    "tokens negativos",
    (t) => {
      t[1].tokens = -1;
    },
    /INVALID_PLAN/,
  ],
  [
    "el proyecto exige ejecución local",
    (_, p) => {
      p.localOnly = true;
    },
    /LOCAL_ONLY/,
  ],
  [
    "el hijo intenta abandonar el equipo local",
    (t) => {
      t[2].localOnly = false;
    },
    /LOCAL_ONLY/,
  ],
  [
    "solo queda una API para esfuerzo alto",
    (_, p) => {
      p.models.splice(1, 1);
    },
    /NO_MODEL/,
  ],
  [
    "id de modelo ambiguo",
    (_, p) => {
      p.models[2].id = "local-pro";
    },
    /INVALID_POLICY/,
  ],
];

for (const [name, change, reason] of rejected) {
  test("bloquea el plan completo cuando hay " + name, () => {
    assert.throws(() => simulate(change), reason);
  });
}

test("la demo se ejecuta sin proveedor ni claves", () => {
  const stdout = execFileSync(process.execPath, ["examples/demo.mjs"], {
    encoding: "utf8",
    env: {},
  });
  assert.match(stdout, /8500/);
  assert.match(stdout, /local-pro/);
  assert.match(stdout, /api-pro/);
});
