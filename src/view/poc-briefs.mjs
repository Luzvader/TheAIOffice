const briefs = {
  dev: {
    title: "Reservas de hotel desde el móvil",
    feature: "CI/CD y pruebas de regresión",
    lesson:
      "Prueba el alta, pide la corrección y decide si autorizas el despliegue.",
    prompt:
      "Desarrolla el alta de huéspedes para reservar un hotel desde el móvil. Usa correo obligatorio, conserva el nombre si falta el correo y aplica el flujo CI/CD con autorización antes de publicar.",
  },
  sysadmin: {
    title: "Mantenimiento de bases de datos",
    feature: "Creación dinámica de equipos",
    lesson:
      "Sistemas crea equipos según las tareas y los coordina en paralelo durante el cambio.",
    prompt:
      "Actualiza las bases de datos de reservas en Windows Server sin interrumpir el servicio. Valida 120 registros, aplica el parche, reinicia por turnos y vigila los Event Logs durante la actualización.",
  },
  soc: {
    title: "SOC agéntico ante una alerta",
    feature: "Respuesta a incidentes",
    lesson:
      "Cruza evidencias, autoriza la contención y revisa cómo se previene otra alerta.",
    prompt:
      "Investiga una alerta del SIEM con 12 eventos. Coordina la contención del equipo, la limpieza y la prevención. Entrega al siguiente turno un parte sin referencia.",
  },
  finance: {
    title: "Cartera ante un cambio de mercado",
    feature: "Estrategia y reacción",
    lesson:
      "Sigue las señales del mercado y comprueba qué órdenes genera la estrategia.",
    prompt:
      "Gestiona una cartera con 12.000 € en acciones, 8.000 € en bonos y 4.000 € en efectivo. Cierre previo de 23.000 €. Reacciona a cambios del mercado y audita el saldo.",
  },
  personal: {
    title: "Presupuesto de un hogar",
    feature: "Objetivo mensual recordado",
    lesson:
      "Compara gastos con el objetivo que puedes guardar después en tu cuaderno.",
    prompt:
      "Compara el presupuesto de mayo con un objetivo mensual de 1.600 €. Hay 2.100 € de ingresos y gastos de 900 €, 440 € y 200 €.",
  },
  web: {
    title: "Del primer mensaje al soporte",
    feature: "Agencia web automatizada",
    lesson:
      "Llama a RRHH, prueba el pago, aprueba el prototipo y sigue el soporte.",
    prompt:
      "WhatsApp de la panadería Miga de Alba: «Queremos una tienda en migadealba.example para vender pan de la primera hornada con una pasarela de pagos. ¿Podéis publicarla y darnos soporte?»",
  },
  consulting: {
    title: "Una cadena hotelera abre su portal",
    feature: "Coordinación de suboficinas",
    lesson:
      "Sigue al CEO, amplía Desarrollo y reúne las cuatro entregas para decidir el lanzamiento.",
    prompt:
      "Como CEO, coordina el portal de reservas del Hotel Norte. Amplía Desarrollo para probar la web, pide a Sistemas y al SOC que validen el servicio y revisa con Finanzas el límite de 1.800 €.",
  },
};

const integerFormat = new Intl.NumberFormat("es-ES");
const wholeNumber = /^(?:\d+|\d{1,3}(?:\.\d{3})+)$/;
const numberToken = String.raw`(?:[+\-−]\s*)?\d(?:[\d.,]*\d)?(?:[eE][+\-]?\d+)?(?:[ \t\u00a0\u202f]+\d(?:[\d.,]*\d)?)*`;
const afterValue = new RegExp(
  String.raw`^\s*(?:(?:sera|es|son|de(?: hasta)?|hasta|por|total de|asciende a)\s+|[:=]\s*)?(${numberToken})(?!\w)`,
  "d",
);
const beforeValue = new RegExp(
  String.raw`(?<![\w.,+−-])(${numberToken})(?:\s*(?:€|euros?))?(?:\s+(?:en|de))?\s+$`,
  "d",
);
const currency = /^\s*(?:€|euros?\b)/;
const alternative = /^\s*(?:o\b|u\b|\/)/;
const rangeEnd = /^\s*(?:a\b|[–-])\s*[+\-−]?\d/;
const invalidSuffix = /^\s*(?:[.,][.,\d]|[€$%]|usd\b|dolares\b)/;
const precedingNegation = /\b(?:no|nunca|jamas|sin)\b(?:\s+\p{L}+){0,6}\s*$/u;
const maxMoney = 1_000_000;

function invalidAmountTail(tail) {
  const remaining = tail.replace(currency, "");
  return (
    alternative.test(remaining) ||
    rangeEnd.test(remaining) ||
    invalidSuffix.test(remaining) ||
    /^\s*en (?:vez|lugar) de\b/.test(remaining)
  );
}

function invalidAmountPrefix(prefix) {
  return precedingNegation.test(prefix) || /[+\-−]\s*$/.test(prefix);
}

function readInteger(literal, minimum, maximum) {
  if (!wholeNumber.test(literal)) return null;
  const value = Number(literal.replaceAll(".", ""));
  return value >= minimum && value <= maximum ? value : null;
}

function recordAmount(match, offset, used) {
  const [start, end] = match.indices[1];
  used.push([start + offset, end + offset]);
}

function hasUnassignedDigits(prompt, used, annotations) {
  const text = annotations
    ? prompt.replace(annotations, (annotation) => " ".repeat(annotation.length))
    : prompt;
  // Every remaining digit belongs to exactly one recognized amount.
  for (const { index } of text.matchAll(/\p{Decimal_Number}/gu)) {
    if (
      used.filter(([start, end]) => start <= index && index < end).length !== 1
    )
      return true;
  }
  return false;
}

function readAmount(
  prompt,
  label,
  used,
  { minimum = 0, maximum = maxMoney } = {},
) {
  const values = [];
  let mentioned = false;
  for (const match of prompt.matchAll(new RegExp(label, "g"))) {
    mentioned = true;
    const before = prompt.slice(0, match.index);
    const labelEnd = match.index + match[0].length;
    const after = prompt.slice(labelEnd);
    const following = after.match(afterValue);
    if (following) {
      if (
        precedingNegation.test(before) ||
        invalidAmountTail(after.slice(following[0].length))
      ) {
        return { invalid: true };
      }
      recordAmount(following, labelEnd, used);
      values.push(following[1]);
      continue;
    }
    const preceding = before.match(beforeValue);
    if (preceding) {
      if (invalidAmountPrefix(before.slice(0, preceding.index)))
        return { invalid: true };
      recordAmount(preceding, 0, used);
      values.push(preceding[1]);
    } else if (/^\s*[:=]/.test(after)) {
      return { invalid: true };
    }
  }

  if (values.length === 0)
    return mentioned ? { invalid: true } : { value: undefined };
  if (values.length > 1) return { invalid: true };
  const value = readInteger(values[0], minimum, maximum);
  return value === null ? { invalid: true } : { value };
}

function extractFields(prompt, used, fields) {
  const values = {};
  for (const [name, label, message, options] of fields) {
    const result = readAmount(prompt, label, used, options);
    if (result.invalid || (result.value === undefined && options?.required)) {
      return { error: message };
    }
    values[name] = result.value;
  }
  return values;
}

function readChoice(prompt, options, unresolved) {
  const choices = new Set();
  let remainder = prompt;
  let invalid = false;
  for (const [choice, pattern] of options) {
    remainder = remainder.replace(pattern, (match, offset, source) => {
      const prefix = source.slice(0, offset);
      const suffix = source.slice(offset + match.length);
      if (
        precedingNegation.test(prefix) ||
        /(?:\b(?:o|u)\b|\/)\s*$/.test(prefix) ||
        alternative.test(suffix)
      ) {
        invalid = true;
      }
      choices.add(choice);
      return " ".repeat(match.length);
    });
  }
  if (invalid || choices.size > 1 || unresolved.test(remainder))
    return { invalid: true };
  return { choice: choices.values().next().value };
}

function number(value) {
  return integerFormat.format(value);
}

function euros(value) {
  return number(value) + " €";
}

function stage(
  label,
  title,
  action,
  actor,
  frame,
  artifact,
  rows,
  details = {},
) {
  return { label, title, action, actor, frame, artifact, rows, ...details };
}

function decision(question, approve, reason) {
  return { gate: { question, approve, reason } };
}

function requiredAction(question, approve, reason) {
  return { gate: { question, approve, reason, required: true } };
}

function result(id, summary, outcome, steps, status = "done") {
  return { id, summary, outcome, status, steps };
}

function development(prompt) {
  const email = String.raw`correo(?: electronico)?`;
  const choice = readChoice(
    prompt,
    [
      [
        "optional",
        new RegExp(
          String.raw`\bno\s+(?:(?:es|sera|sea)\s+(?:obligatorio|requerido)|(?:se\s+)?(?:requiere|exige|pide))\s+(?:el\s+)?${email}\b`,
          "g",
        ),
      ],
      [
        "optional",
        new RegExp(
          String.raw`\b${email}\s+no\s+(?:(?:(?:es|sera|sea)\s+)?(?:obligatorio|requerido|necesario)|(?:se\s+)?(?:requiere|exige))\b`,
          "g",
        ),
      ],
      [
        "optional",
        new RegExp(
          String.raw`\b(?:${email}\s+(?:(?:sera|es|sea)\s+)?(?:opcional|facultativo)|(?:opcional|sin exigir el)\s+${email})\b`,
          "g",
        ),
      ],
      [
        "required",
        new RegExp(
          String.raw`\b(?:${email}\s+(?:(?:sera|es|sea)\s+)?(?:obligatorio|requerido)|(?:exige|pide|requiere|obligatorio)\s+(?:el\s+)?${email})\b`,
          "g",
        ),
      ],
    ],
    /\b(?:obligatorio|requerido|opcional|facultativo)\b/,
  );
  const legacy =
    /\b(?:falta|sin) el correo\b/.test(prompt) &&
    /conserva(?:r)? el nombre/.test(prompt) &&
    /(?:aviso|avisar)/.test(prompt);
  if (choice.invalid || (!choice.choice && !legacy)) {
    return {
      error:
        "Indica una sola opción para el alta, correo obligatorio o correo opcional.",
    };
  }
  const required = choice.choice !== "optional";
  const requirement = required ? "Correo obligatorio" : "Correo opcional";
  const behavior = required
    ? "Muestra aviso y conserva el nombre"
    : "Acepta el alta y conserva el nombre";
  const preview = (version) => ({
    preview: { type: "signup", version, required },
  });
  return result("dev", requirement + " en el alta móvil.", behavior + ".", [
    stage(
      "Encargo",
      "Alta de huéspedes desde el móvil",
      "Encargo a Nico, Team Leader de Desarrollo, el alta de huéspedes del hotel y le entrego los criterios de aceptación.",
      1,
      1,
      "CEO → Team Leader",
      [
        ["Campo de correo", requirement],
        ["Nombre escrito", "Debe conservarse"],
      ],
    ),
    stage(
      "Reparto",
      "Delego el trabajo en mis agentes",
      "Delego el formulario en Lía y las pruebas en Omar para que la rama de alta pase los controles de CI/CD.",
      2,
      2,
      "Team Leader → Agentes",
      [
        ["Lía", "Implementar el formulario de alta"],
        ["Omar", "Automatizar las pruebas con y sin correo"],
        ["Sin correo", "Conservar el nombre"],
        ["Con correo", "Completar el alta de prueba"],
      ],
    ),
    stage(
      "Versión inicial",
      "La integración continua compila la v1",
      "Abro la solicitud de integración y la CI prueba el formulario móvil con y sin correo.",
      3,
      3,
      "Formulario v1",
      [
        ["Nombre de prueba", "Alex Ejemplo"],
        ["Correo", requirement],
      ],
      preview(1),
    ),
    stage(
      "Devolución",
      "La CI bloquea la integración",
      "Veo que el nombre se borra al enviar sin correo y devuelvo el defecto a Lía con la prueba.",
      4,
      4,
      "Defecto reproducido",
      [
        ["Sin correo", "Nombre borrado"],
        ["Veredicto", "Versión rechazada"],
      ],
      {
        ...preview(1),
        ...decision(
          "¿Devuelves el defecto para corregirlo?",
          "Pedir la corrección",
          "Se pierde el nombre si el correo está vacío.",
        ),
      },
    ),
    stage(
      "Corrección",
      "Conservo el nombre al enviar",
      "Mantengo el nombre, aplico la regla del correo y devuelvo a Omar la segunda versión.",
      3,
      3,
      "Formulario v2",
      [
        ["Sin correo", behavior],
        ["Con correo", "Alta aceptada"],
      ],
      preview(2),
    ),
    stage(
      "Verificación",
      "Repito las dos pruebas en móvil",
      "La CI repite las dos pruebas en verde y habilita el despliegue de la v2 al entorno de ensayo.",
      4,
      4,
      "Pruebas repetidas",
      [
        ["Sin correo", behavior],
        ["Con correo", "Alta aceptada"],
      ],
      {
        ...preview(2),
        ...decision(
          "¿Autorizas el despliegue en producción?",
          "Autorizar despliegue",
          "La versión corregida supera las dos pruebas. Si la dejas en espera, seguirá en ensayo.",
        ),
      },
    ),
    stage(
      "Aceptación",
      "Publico el alta en la app del hotel",
      "Tras probar una reserva en ensayo, promuevo la misma versión a producción y verifico el alta.",
      5,
      5,
      "Acta de aceptación",
      [
        ["Correo", requirement],
        ["Pruebas", "2 de 2 superadas"],
      ],
      preview(2),
    ),
  ]);
}

function maintenance(database, server, logs) {
  function assign(actor, team, names, [task, ...tasks]) {
    const agents = tasks.map((job, i) => ({ name: names[i], task: job }));
    return { actor, team, task, agents };
  }
  return {
    assignments: [
      assign(3, "BBDD", ["Inés", "Leo"], database),
      assign(4, "Servidores", ["Sol", "Teo"], server),
      assign(5, "Logs", ["Eva", "Raúl"], logs),
    ],
  };
}

function recovery(prompt) {
  const used = [];
  const count = readAmount(prompt, "\\bregistros?\\b", used, {
    minimum: 2,
    maximum: 1_000_000,
  });
  const clockTimes = /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g;
  if (
    count.invalid ||
    count.value === undefined ||
    hasUnassignedDigits(prompt, used, clockTimes)
  ) {
    return {
      error:
        "Indica un único recuento esperado de 2 a 1.000.000 registros, sin decimales.",
    };
  }
  const expected = number(count.value);
  const partial = number(count.value - 1);
  return result(
    "sysadmin",
    "Actualizar dos nodos y validar " + expected + " registros.",
    "Ambos nodos actualizados con " +
      expected +
      " registros y vigilancia activa.",
    [
      stage(
        "Inventario",
        "Planifico el cambio por turnos",
        "Separo el trabajo en tres tareas para mantener las reservas activas mientras actualizamos un nodo cada vez.",
        2,
        1,
        "Plan de mantenimiento",
        [
          ["BD-A", "Primario · atiende reservas"],
          ["BD-B", "Réplica · primer turno"],
          ["Objetivo", expected + " registros"],
          [
            "Tareas",
            "Actualizar el motor, parchear Windows Server y vigilar eventos",
          ],
        ],
      ),
      stage(
        "Respaldo",
        "Pruebo la copia fuera del servicio",
        "Restauro una copia parcial en el laboratorio y comparo su contenido con el inventario antes de tocar los nodos.",
        4,
        2,
        "Ensayo de recuperación",
        [
          ["Esperados", expected],
          ["Recuperados", partial],
        ],
      ),
      stage(
        "Parada",
        "Falta una reserva en la copia",
        "Bloqueo el cambio hasta verificar una copia íntegra y la posibilidad de volver a la versión anterior.",
        5,
        4,
        "Control previo",
        [
          ["Diferencia", "1 registro"],
          ["Nodos modificados", "Ninguno"],
        ],
        decision(
          "¿Reintentas con la copia íntegra y autorizas el cambio si coincide?",
          "Validar y actualizar",
          "Si falla la verificación, ambos nodos conservan su versión.",
        ),
      ),
      stage(
        "Respaldo válido",
        "Copia validada y equipos formados",
        "Valido la copia íntegra y Sistemas crea tres equipos en paralelo, cada uno con un Team Leader y dos agentes.",
        3,
        3,
        "Punto de recuperación",
        [
          ["Recuperados", expected],
          ["Diferencia", "0"],
        ],
        maintenance(
          [
            "Valida los " + expected + " registros y prepara el motor",
            "Cuenta reservas",
            "Revisa la copia",
          ],
          [
            "Prepara el parche de Windows Server",
            "Revisa el parche",
            "Planifica reinicios",
          ],
          [
            "Abre los Event Logs de ambos nodos",
            "Abre el registro",
            "Activa alertas",
          ],
        ),
      ),
      stage(
        "Réplica",
        "Actualizamos y reiniciamos BD-B",
        "Coordino el reinicio con BBDD mientras BD-A atiende las reservas y Logs detecta un retraso en la réplica.",
        4,
        3,
        "Primer turno",
        [
          ["Motor", "v4 → v5"],
          ["Windows Server", "Parche aplicado"],
          ["Event Log", "Aviso · réplica retrasada"],
        ],
        maintenance(
          ["Actualiza el motor de BD-B a v5", "Instala v5", "Prueba consultas"],
          [
            "Aplica el parche y reinicia BD-B",
            "Aplica el parche",
            "Reinicia BD-B",
          ],
          [
            "Detecta un retraso en BD-B tras el reinicio",
            "Sigue el arranque",
            "Avisa del retraso",
          ],
        ),
      ),
      stage(
        "Supervisión",
        "Espero a que la réplica se sincronice",
        "Aviso a Servidores para que no reinicie BD-A hasta que BBDD confirme el recuento y el Event Log indique sincronización.",
        5,
        4,
        "Dos lecturas de BD-B",
        [
          ["09:07", "Retraso de réplica · no rotar"],
          ["09:09", "Sincronizada · " + expected + " registros"],
        ],
        maintenance(
          [
            "Comprueba los " + expected + " registros en BD-B",
            "Coteja reservas",
            "Mide el retraso",
          ],
          [
            "Espera la confirmación antes de tocar BD-A",
            "Mantiene BD-A",
            "Comprueba BD-B",
          ],
          [
            "Confirma la sincronización de BD-B a las 09:09",
            "Sigue la réplica",
            "Confirma la recuperación",
          ],
        ),
      ),
      stage(
        "Rotación",
        "Paso las reservas a BD-B",
        "Paso las consultas a la réplica sincronizada y actualizo el motor de BD-A mientras Servidores y Logs coordinan el reinicio.",
        3,
        3,
        "Segundo turno",
        [
          ["BD-A", "v5 · parche aplicado"],
          ["Consulta en BD-B", "Correcta"],
        ],
        maintenance(
          [
            "Actualiza el motor de BD-A y valida los datos",
            "Instala v5",
            "Valida reservas",
          ],
          [
            "Aplica el parche y reinicia BD-A",
            "Aplica el parche",
            "Reinicia BD-A",
          ],
          [
            "Vigila el reinicio de BD-A en los Event Logs",
            "Vigila el arranque",
            "Comprueba errores",
          ],
        ),
      ),
      stage(
        "Guardia",
        "La vigilancia continúa tras el cambio",
        "Los tres equipos terminan su trabajo y el turno de guardia sigue vigilando los Event Logs de ambos nodos.",
        2,
        5,
        "Monitor de eventos",
        [
          ["09:12 · BD-A", "Servicio iniciado tras el reinicio"],
          ["09:13 · BD-B", "Sin errores de replicación"],
          ["Registros por nodo", expected],
          ["Siguiente ronda", "09:15 · buscar nuevos fallos"],
        ],
      ),
    ],
  );
}

function securityReport(prompt) {
  const choice = readChoice(
    prompt,
    [
      [
        "private",
        /\b(?:sin (?:una )?(?:referencia|identificadores?)|omite (?:la )?referencia|no (?:incluyas|incluye|compartas) (?:la )?referencia)\b/g,
      ],
      ["reference", /\bcon (?:una )?referencia\b/g],
    ],
    /\b(?:referencias?|(?:con|sin)\s+(?:ella|la misma))\b/,
  );
  const minimal = /\b(?:parte|resumen) minimo\b/.test(prompt);
  const legacy = /\bev-\d+\b/.test(prompt) && /revision humana/.test(prompt);
  if (choice.invalid || (!choice.choice && !minimal && !legacy)) {
    return {
      error:
        "Elige un resumen sin referencia o con referencia interna de caso.",
    };
  }
  const used = [];
  const count = readAmount(prompt, "\\beventos?\\b", used, {
    minimum: 1,
    maximum: 1_000,
  });
  const syntheticIds = /\b[a-z][a-z0-9_]*-\d+\b/g;
  if (count.invalid || hasUnassignedDigits(prompt, used, syntheticIds))
    return { error: "Indica un único total de 1 a 1000 eventos." };
  const total = count.value ?? 12;
  const include =
    choice.choice === "reference" || (!choice.choice && !minimal && legacy);
  const mode = include ? "Con referencia interna" : "Sin referencia";
  const rows = [
    ["Eventos clasificados", number(total)],
    ["Para revisión humana", "1"],
    ["Referencia", include ? "Caso de ensayo A" : "Omitida"],
  ];
  return result(
    "soc",
    "Parte de " + number(total) + " eventos " + mode.toLowerCase() + ".",
    "Incidente contenido en el ensayo y relevo " + mode.toLowerCase() + ".",
    [
      stage(
        "Alerta",
        "Abro el incidente del equipo de reservas",
        "Recibo la alerta del SIEM en TheHive y asigno al triaje el lote de eventos de la sede.",
        2,
        1,
        "Caso de entrenamiento",
        [
          [
            "Entrada",
            /thehive/.test(prompt)
              ? "TheHive · caso asignado"
              : "SIEM · alerta automática",
          ],
          ["Eventos", number(total)],
          ["Señal", "Conexión saliente inesperada"],
        ],
      ),
      stage(
        "Investigación",
        "Cruzo tres fuentes de evidencia",
        "Consulto trazas del SIEM y del EDR por API y comparo por SSH el registro del firewall con la misma franja.",
        3,
        2,
        "Cronología correlacionada",
        [
          ["10:01 · EDR", "Proceso no reconocido"],
          ["10:02 · Firewall", "Conexión al destino señalado"],
          ["10:03 · SIEM", "Coinciden equipo y hora"],
        ],
      ),
      stage(
        "Diagnóstico",
        "Delimito el alcance del incidente",
        "Identifico un solo equipo afectado y preparo el traspaso sin nombres ni datos de conexión.",
        4,
        3,
        "Parte provisional",
        rows,
      ),
      stage(
        "Autorización",
        "Propongo contener el equipo afectado",
        "Compruebo que la recepción del hotel dispone de un puesto alternativo antes de pedir el aislamiento.",
        5,
        4,
        "Parte revisado",
        rows,
        decision(
          "¿Autorizas la respuesta y el parte de relevo?",
          "Autorizar respuesta",
          "El aislamiento dejaría el puesto sin servicio durante la intervención.",
        ),
      ),
      stage(
        "Contención",
        "Aíslo el puesto afectado",
        "El aislamiento de red detiene las conexiones del equipo y el EDR conserva la evidencia.",
        4,
        3,
        "Contención verificada",
        [
          ["Equipo", "Aislado"],
          ["Otros puestos", "Operativos"],
        ],
      ),
      stage(
        "Erradicación",
        "Verifico la retirada de la amenaza",
        "La escena representa la limpieza con CrowdStrike RTR y una comprobación posterior del EDR.",
        4,
        3,
        "Resultado de la limpieza",
        [
          ["Artefacto", "Retirado"],
          ["Nueva revisión", "Sin detecciones"],
        ],
      ),
      stage(
        "Prevención",
        "Ensayo una política de bloqueo",
        "Bloqueo el destino en el firewall y compruebo que las reservas legítimas siguen funcionando.",
        2,
        4,
        "Pruebas de la política",
        [
          ["Conexión de prueba", "Bloqueada"],
          ["Portal de reservas", "Accesible"],
        ],
      ),
      stage(
        "Relevo",
        "Dejo el seguimiento al próximo turno",
        "Tras verificar la recuperación, entrego el parte mínimo con una revisión pendiente por si reaparece la señal.",
        5,
        5,
        "Parte del relevo",
        rows,
      ),
    ],
  );
}

function audit(prompt) {
  const used = [];
  const values = extractFields(prompt, used, [
    [
      "equity",
      "\\bacciones\\b",
      "Indica un único importe entero para acciones, de 0 a 1.000.000 €.",
      { required: true },
    ],
    [
      "bonds",
      "\\bbonos\\b",
      "Indica un único importe entero para bonos, de 0 a 1.000.000 €.",
      { required: true },
    ],
    [
      "cash",
      "\\befectivo\\b",
      "Indica un único importe entero para efectivo, de 0 a 1.000.000 €.",
      { required: true },
    ],
    [
      "previous",
      "\\b(?:cierre|corte) (?:previo|anterior)\\b",
      "Indica un único cierre anterior, de 0 a 1.000.000 €.",
    ],
  ]);
  if (values.error) return values;
  if (hasUnassignedDigits(prompt, used)) {
    return {
      error:
        "Asocia cada importe con acciones, bonos, efectivo o cierre anterior.",
    };
  }
  const { equity, bonds, cash, previous } = values;
  const total = equity + bonds + cash;
  // Rotación entre dos posiciones al precio ya reflejado en el inventario.
  const rotation = Math.min(equity, 600);
  const duplicate = 250;
  const stated = total + duplicate;
  const closingRows = [
    ["Saldo conciliado", euros(total)],
    ["Discrepancia residual", euros(0)],
  ];
  if (previous !== undefined)
    closingRows.push([
      "Variación frente al cierre previo",
      euros(total - previous),
    ]);
  const composition =
    "Acciones " +
    euros(equity) +
    ", bonos " +
    euros(bonds) +
    ", efectivo " +
    euros(cash);
  const summary =
    previous === undefined
      ? composition
      : composition + ". Previo " + euros(previous) + ".";
  const closing =
    previous === undefined
      ? "Duplicado corregido de " + euros(duplicate)
      : "Variación frente al cierre previo de " + euros(total - previous);
  return result(
    "finance",
    summary,
    "Cierre firmado por " + euros(total) + ". " + closing + ".",
    [
      stage(
        "Encargo",
        "Investigo el mercado antes de operar",
        "El boletín anuncia volatilidad y encargo a Análisis revisar la cartera antes de activar la estrategia.",
        1,
        1,
        "Alcance de conciliación",
        [
          ["Libro", euros(stated)],
          ["Fuente de contraste", "Inventario de posiciones"],
          ["Estrategia", "Si el índice baja de 100, rotar hasta 600 € a bonos"],
        ],
      ),
      stage(
        "Cálculo",
        "Sumo las tres posiciones",
        "Sumo acciones, bonos y efectivo de la ficha y paso el resultado y sus fuentes a Control financiero.",
        3,
        2,
        "Inventario valorado",
        [
          ["Acciones", euros(equity)],
          ["Bonos", euros(bonds)],
          ["Efectivo", euros(cash)],
          ["Total", euros(total)],
        ],
      ),
      stage(
        "Auditoría",
        "Encuentro un apunte duplicado",
        "Comparo el inventario con el libro, aíslo el apunte duplicado y solicito al responsable de cartera que lo corrija.",
        4,
        4,
        "Hallazgo independiente",
        [
          ["Libro", euros(stated)],
          ["Inventario", euros(total)],
          ["Diferencia", euros(duplicate)],
        ],
        decision(
          "¿Corriges el duplicado y activas la estrategia?",
          "Corregir y activar",
          "El libro supera el inventario por un apunte contado dos veces.",
        ),
      ),
      stage(
        "Corrección",
        "Corrijo el libro del ejemplo",
        "Retiro la segunda anotación del libro y envío el ajuste a Control para que repita la conciliación.",
        2,
        3,
        "Libro corregido",
        [
          ["Apunte retirado", euros(duplicate)],
          ["Total corregido", euros(total)],
        ],
      ),
      stage(
        "Señal · 10:15",
        "El índice cruza el umbral",
        "Recibo una cotización y calculo la venta de acciones sin superar la posición disponible.",
        3,
        3,
        "Señal de mercado",
        [
          ["10:14 · índice", "102 · mantener"],
          ["10:15 · índice", "98 · umbral cruzado"],
          ["Venta prevista", euros(rotation)],
        ],
      ),
      stage(
        "Órdenes",
        "Proceso las órdenes de prueba",
        rotation
          ? "Vendo acciones y compro bonos por el mismo importe, sin comisiones ni conexión a un bróker."
          : "Sin acciones disponibles, descarto la venta y la compra para evitar un saldo negativo.",
        2,
        3,
        "Cartera tras la señal",
        [
          ["Venta y compra", euros(rotation) + " por operación"],
          ["Acciones", euros(equity - rotation)],
          ["Bonos", euros(bonds + rotation)],
          ["Efectivo", euros(cash)],
        ],
      ),
      stage(
        "Verificación",
        "Compruebo el ajuste antes de firmar",
        "Reconcilio los importes de nuevo y paso a Edición los saldos y la evidencia del ajuste.",
        4,
        4,
        "Conciliación independiente",
        closingRows,
      ),
      stage(
        "Firma",
        "Entrego el informe conciliado",
        "Firmo el informe con la evidencia de Control y dejo documentado el saldo final de la cartera.",
        5,
        5,
        "Informe de cierre",
        closingRows,
      ),
    ],
  );
}

function sumExpenses(prompt, used) {
  const labels =
    /\b(?:gastos?(?: (?:total(?:es)?|del mes|mensuales?))?|costes domesticos)\b/g;
  const nextAmount = new RegExp(
    String.raw`^\s*(?:€|euros?)?\s*(?:,\s+(?:(?:y|e)\s+)?|(?:y|e)\s+|\+\s*)(${numberToken})(?!\w)`,
    "d",
  );
  const totals = [];
  for (const label of prompt.matchAll(labels)) {
    const prefix = prompt.slice(0, label.index);
    if (/\bobjetivo(?: mensual)? de $/.test(prefix)) continue;
    let offset = label.index + label[0].length;
    let rest = prompt.slice(offset);
    const withoutExpense = prefix.match(/\bsin\s+$/);
    if (withoutExpense && /^\s*(?:[.!?;]|$)/.test(rest)) {
      if (precedingNegation.test(prefix.slice(0, withoutExpense.index)))
        return { invalid: true };
      totals.push(0);
      continue;
    }
    if (precedingNegation.test(prefix)) return { invalid: true };
    const first = rest.match(afterValue);
    if (!first) {
      const preceding = prefix.match(beforeValue);
      if (preceding) {
        const value = readInteger(preceding[1], 0, maxMoney);
        if (
          value === null ||
          invalidAmountPrefix(prefix.slice(0, preceding.index))
        )
          return { invalid: true };
        recordAmount(preceding, 0, used);
        totals.push(value);
      } else if (/^\s*(?:[:=]|(?:de|son)\b)/.test(rest)) {
        return { invalid: true };
      }
      continue;
    }
    const entries = [];
    let item = first;
    while (item) {
      entries.push(readInteger(item[1], 0, maxMoney));
      recordAmount(item, offset, used);
      offset += item[0].length;
      rest = prompt.slice(offset);
      item = rest.match(nextAmount);
    }
    const truncatedList =
      /^\s*(?:\+|,\s*(?:€|(?:y|e)\b|$)|[ye]\b\s*(?:[€.,;:!?]|euros?\b|$))/.test(
        rest.replace(currency, ""),
      );
    if (entries.includes(null) || invalidAmountTail(rest) || truncatedList)
      return { invalid: true };
    totals.push(entries.reduce((total, entry) => total + entry, 0));
  }
  if (totals.length > 1 || totals[0] > maxMoney) return { invalid: true };
  return { value: totals[0] };
}

function household(prompt) {
  const used = [];
  const values = extractFields(prompt, used, [
    [
      "target",
      "\\b(?:objetivo(?: mensual)?(?: de gasto)?|tope mensual|previstos?|presupuesto objetivo)\\b",
      "Indica un único objetivo mensual entero de 0 a 1.000.000 €.",
      { required: true },
    ],
    [
      "income",
      "\\bingresos(?: mensuales)?\\b",
      "Indica un único importe entero de ingresos de 0 a 1.000.000 €.",
    ],
  ]);
  if (values.error) return values;
  const expenses = sumExpenses(prompt, used);
  if (expenses.invalid || hasUnassignedDigits(prompt, used))
    return {
      error:
        "Escribe «sin gastos», un total o una lista completa de importes enteros que sumen hasta 1.000.000 €.",
    };
  const { target, income = 2100 } = values;
  const spent = expenses.value ?? 1540;
  const difference = target - spent;
  const comparison =
    difference === 0
      ? "Gasto igual al objetivo"
      : euros(Math.abs(difference)) +
        (difference > 0
          ? " por debajo del objetivo"
          : " por encima del objetivo");
  const rows = [
    ["Objetivo mensual", euros(target)],
    ["Gasto real", euros(spent)],
    ["Saldo del mes", euros(income - spent)],
  ];
  return result(
    "personal",
    "Comparar " +
      euros(spent) +
      " de gasto con el objetivo mensual de " +
      euros(target) +
      ".",
    comparison + ". Saldo del mes " + euros(income - spent) + ".",
    [
      stage(
        "Encargo",
        "Recupero el objetivo para el ejemplo",
        "Leo el objetivo anotado en el encargo y lo comparto con Presupuesto para comparar el mes.",
        1,
        1,
        "Objetivo mensual",
        [
          ["Objetivo", euros(target)],
          ["Origen", "Objetivo del encargo"],
        ],
      ),
      stage(
        "Registro",
        "Levanto el resumen del mes",
        "Recojo ingresos y gastos del ejercicio y paso los importes a Análisis para que calcule el saldo.",
        3,
        2,
        "Resumen del mes",
        [
          ["Ingresos", euros(income)],
          ["Gastos", euros(spent)],
        ],
      ),
      stage(
        "Cálculo",
        "Comparo gasto, saldo y objetivo",
        "Calculo el saldo con los ingresos y comparo por separado el gasto con el objetivo mensual.",
        4,
        3,
        "Comparación de presupuesto",
        [...rows, ["Comparación", comparison]],
      ),
      stage(
        "Revisión",
        "Verifico el objetivo de comparación",
        "Repito las dos restas y confirmo contigo que el objetivo de la ficha es el que quieres usar para este mes.",
        5,
        4,
        "Revisión del objetivo",
        rows,
        decision(
          "¿Confirmas el objetivo para este presupuesto?",
          "Confirmar objetivo",
          "La diferencia depende del objetivo mensual que confirme el usuario.",
        ),
      ),
      stage(
        "Entrega",
        "Cierro el presupuesto mensual",
        "Entrego el balance con el objetivo confirmado, preparado para que puedas llevarlo al cuaderno si lo eliges.",
        2,
        5,
        "Presupuesto comparado",
        [...rows, ["Comparación", comparison]],
      ),
    ],
  );
}

function webDelivery(prompt) {
  const bakery = /\b(?:panaderia|miga de alba)\b/.test(prompt);
  const studio = /\b(?:arquitectura|estudio umbral)\b/.test(prompt);
  if (bakery === studio)
    return {
      error:
        "Elige un único encargo para la portada, panadería o arquitectura.",
    };
  const variant = bakery ? "bakery" : "studio";
  const domain = bakery ? "migadealba.example" : "estudioumbral.example";
  const channel = /chatbot/.test(prompt)
    ? "Chatbot"
    : /correo/.test(prompt)
      ? "Correo"
      : "WhatsApp";
  const client = bakery ? "Miga de Alba" : "Estudio Umbral";
  const hero = bakery
    ? "Masa madre y primera hornada"
    : "Casa Patio y servicios";
  const preview = (version) => ({
    preview: { type: "site", variant, version },
  });
  return result(
    "web",
    "Crear la tienda de " + client + " con una pasarela de pagos.",
    "Tienda de " + client + " con pago de prueba y HTML descargable.",
    [
      stage(
        "Recepción",
        "Respondo al primer mensaje",
        "«Te enviaremos por aquí el boceto de la tienda y una prueba de pago antes de publicar».",
        2,
        1,
        "Ficha del encargo",
        [
          ["Cliente", client],
          ["Destacado", hero],
          ["Canal", channel],
          ["Atención", "Chatbot, WhatsApp o correo"],
        ],
      ),
      stage(
        "Contenido",
        "Preparo el contenido para móvil",
        "Ordeno la presentación, los productos y el contacto para que el cliente pueda revisar la tienda desde el móvil.",
        3,
        2,
        "Guion de portada",
        [
          ["Destacado", hero],
          ["Pie de página", "Contacto y atención al cliente"],
        ],
      ),
      stage(
        "Boceto",
        "Creo el escaparate de la tienda",
        "Preparo el catálogo y el resumen del pedido, pero nadie del equipo sabe integrar una pasarela de pagos.",
        4,
        3,
        "Prototipo de tienda",
        [
          ["Cliente", client],
          ["Catálogo", hero],
          ["Pago en línea", "Falta la habilidad de integración"],
        ],
        preview(1),
      ),
      stage(
        "Equipo",
        "Falta una especialidad para poder cobrar",
        "Reviso las habilidades disponibles y propongo llamar a Clara para que el equipo pueda completar el pedido.",
        5,
        4,
        "Revisión del boceto",
        [
          ["Diseño", "Boceto pendiente de aprobación"],
          ["Pasarela de pagos", "Sin especialista disponible"],
        ],
        {
          ...preview(1),
          ...requiredAction(
            "¿Llamas a RRHH para crear la habilidad de pagos?",
            "Llamar a RRHH",
            "Llama a Clara para que cree la habilidad y la asigne a Desarrollo web antes de presentar la tienda.",
          ),
        },
      ),
      stage(
        "RRHH",
        "Creo la habilidad «Integración de pagos»",
        "Creo la habilidad para conectar la pasarela de pagos y se la asigno al agente de desarrollo web.",
        "hr",
        3,
        "Ficha de la nueva habilidad",
        [
          ["Responsable", "Clara · RRHH"],
          ["Asignada a", "Desarrollo web"],
          ["Alcance", "Pagos de prueba sin datos bancarios"],
        ],
        preview(1),
      ),
      stage(
        "Prueba de pago",
        "Compruebo la pasarela en la tienda",
        "Uso la nueva habilidad para probar un rechazo y un pago aceptado, y verifico que solo el segundo confirma el pedido.",
        4,
        3,
        "Pedido de prueba",
        [
          ["Primer intento", "Rechazado · Pedido pendiente"],
          ["Segundo intento", "Aceptado · Pedido confirmado"],
          ["Cargos reales", "Ninguno"],
        ],
        preview(2),
      ),
      stage(
        "Revisión",
        "Presento el prototipo al cliente",
        "Verifico la navegación móvil, el contacto y el pedido de prueba, y envío el prototipo al cliente por el mismo canal.",
        5,
        4,
        "Revisión del prototipo",
        [
          ["Cliente", client],
          ["Canal", channel],
          ["Pruebas", "Diseño móvil y pago verificados"],
        ],
        {
          ...preview(2),
          ...decision(
            "¿Apruebas el prototipo para lanzar la tienda?",
            "Aprobar el prototipo",
            "El dominio, la infraestructura y la publicación quedan pendientes hasta que el cliente dé su aprobación.",
          ),
        },
      ),
      stage(
        "Acabado",
        "Preparo la web para el lanzamiento",
        "Aplico el diseño aprobado y empaqueto la tienda en HTML para que Calidad valide el contenido antes de publicar.",
        4,
        3,
        "Versión final",
        [
          ["Entrega", "HTML autónomo"],
          ["Calidad", "Catálogo y contacto revisados"],
        ],
        preview(2),
      ),
      stage(
        "Dominio",
        "Registro el dominio solicitado",
        "Registro el dominio del cliente y preparo el alojamiento y el certificado mediante scripts.",
        4,
        3,
        "Infraestructura de prueba",
        [
          ["Dominio", domain],
          ["Servicio", "Alojamiento y certificado listos"],
        ],
        preview(2),
      ),
      stage(
        "Despliegue",
        "Publico la tienda y aviso al cliente",
        "El flujo CI/CD ejecuta las pruebas y despliega la tienda en producción, y Cuentas envía el enlace al cliente.",
        4,
        3,
        "Producción",
        [
          ["Dominio", domain],
          ["Validación", "Portada y pedido disponibles"],
          ["Canal", channel],
        ],
        preview(2),
      ),
      stage(
        "Soporte",
        "Vuelvo al hilo del cliente",
        "El cliente escribe «mi dominio no abre» y recupero su proyecto tras verificar su identidad.",
        2,
        4,
        "Incidencia · una semana después",
        [
          ["Canal", channel],
          ["Cliente", client],
          ["Sitio", domain],
          ["Diagnóstico", "El dominio apunta al servidor anterior"],
        ],
        preview(2),
      ),
      stage(
        "Entrega",
        "Resuelvo el aviso y entrego la web",
        "Corrijo el destino del dominio y respondo en el mismo hilo tras verificar que el dominio vuelve a mostrar la portada.",
        1,
        5,
        "Entrega de la portada",
        [
          ["Cliente", client],
          ["Respuesta", "Tu dominio ya muestra la portada."],
          ["Archivo", "HTML listo para descargar"],
        ],
        preview(2),
      ),
    ],
  );
}

function consultingPilot(prompt) {
  const negatedBudget = /\bsin (?:un )?(?:techo|limite|presupuesto)\b/.test(
    prompt,
  );
  const used = [];
  const budget = readAmount(
    prompt,
    "\\b(?:techo(?: de costes?)?|limite(?: de (?:costes?|presupuesto))?|presupuesto(?: maximo)?)\\b",
    used,
  );
  if (
    negatedBudget ||
    budget.invalid ||
    budget.value === undefined ||
    hasUnassignedDigits(prompt, used)
  ) {
    return {
      error:
        "Indica un único límite o techo de coste de 0 a 1.000.000 € enteros.",
    };
  }
  const departmentCosts = [480, 420, 360, 240];
  const total = departmentCosts.reduce((sum, amount) => sum + amount, 0);
  const remaining = budget.value - total;
  const held = remaining < 0;
  const balanceRow = held
    ? ["Exceso", euros(-remaining)]
    : ["Saldo disponible", euros(remaining)];
  const budgetRows = [
    ["Coste total", euros(total)],
    ["Límite", euros(budget.value)],
    balanceRow,
  ];
  const close = held
    ? stage(
        "En espera",
        "Dejo el piloto pendiente por coste",
        "Dejo el expediente en espera y traslado a Dirección el exceso para que revise el techo o el alcance.",
        5,
        4,
        "Cierre pendiente",
        budgetRows,
      )
    : stage(
        "Cierre",
        "Acepto el piloto y cierro el coste",
        "Acepto el acta conjunta y archivo las cuatro entregas tras verificar que el coste respeta el límite.",
        1,
        5,
        "Piloto aceptado",
        budgetRows,
      );
  return result(
    "consulting",
    "Integrar cuatro entregas con un techo de " + euros(budget.value) + ".",
    held
      ? "Piloto en espera. Supera el techo en " + euros(-remaining) + "."
      : "Piloto aceptado por " +
          euros(total) +
          " con " +
          euros(remaining) +
          " de saldo.",
    [
      stage(
        "Encargo",
        "Fijo un encargo común para el piloto",
        "Como CEO, encargo a las cuatro suboficinas abrir el portal de reservas del hotel dentro del presupuesto.",
        1,
        1,
        "Orden del piloto",
        [
          ["Proyecto", "Hotel Norte · Reserva R-17"],
          ["Límite", euros(budget.value)],
        ],
      ),
      stage(
        "Reparto",
        "Reparto el trabajo entre cuatro plantas",
        "Encargo el formulario a Desarrollo, la recuperación a Sistemas, la alerta al SOC y el presupuesto a Finanzas.",
        1,
        2,
        "Plan de visitas",
        [
          ["Oficinas", "Desarrollo, Sistemas, SOC y Finanzas"],
          ["Revisión", "Una sola acta conjunta"],
          ["Objetivo", "Validar R-17 de extremo a extremo"],
        ],
      ),
      stage(
        "Desarrollo",
        "Entrego el formulario del piloto",
        "La CI/CD publica el formulario en pruebas y confirmo la primera reserva R-17 antes del ensayo de carga.",
        3,
        3,
        "Formulario v1",
        [
          ["Prueba", "Reserva R-17 confirmada"],
          ["Coste", euros(departmentCosts[0])],
        ],
        { floor: 0 },
      ),
      stage(
        "Capacidad",
        "Los 12 puestos de Desarrollo están ocupados",
        "Los 12 agentes prueban las reservas y la disponibilidad, pero faltan seis puestos para comprobar los picos de demanda.",
        1,
        2,
        "Ocupación de Desarrollo",
        [
          ["Desarrollo", "12 plazas · 2 salas de reuniones · 1 de descanso"],
          ["Cambio", "Incorporar 6 agentes de pruebas de carga"],
          ["Otras plantas", "Conservan su configuración"],
        ],
        {
          floor: 0,
          demoLimit: 12,
          ...requiredAction(
            "¿Amplías Desarrollo para las pruebas de carga?",
            "Ampliar a 18 plazas",
            "Los seis refuerzos se incorporarán a Desarrollo durante la prueba. Tus ajustes de plantilla se conservan.",
          ),
        },
      ),
      stage(
        "Ampliación",
        "18 agentes trabajan en paralelo",
        "Seis agentes generan reservas simultáneas mientras el equipo verifica que R-17 se confirma una sola vez.",
        3,
        3,
        "Resultado del ensayo",
        [
          ["Desarrollo", "18 plazas · 3 salas de reuniones · 2 de descanso"],
          ["Agentes activos", "12 → 18 · 6 refuerzos en pruebas de carga"],
          ["Sede y otras suboficinas", "Sin cambios"],
          ["Reserva", "R-17 confirmada sin duplicados"],
        ],
        { floor: 0, demoLimit: 18 },
      ),
      stage(
        "Sistemas",
        "Compruebo la reserva tras el reinicio",
        "Parcheo el nodo de reservas, lo reinicio y paso al SOC un aviso del registro de eventos junto al acta.",
        4,
        3,
        "Acta de recuperación",
        [
          ["Registro", "R-17 disponible en ambos nodos"],
          ["Coste", euros(departmentCosts[1])],
        ],
        { floor: 1 },
      ),
      stage(
        "SOC",
        "Entrego la ficha de alerta",
        "Cruzo el aviso con el SIEM y confirmo que coincide con la ventana de mantenimiento de R-17.",
        3,
        3,
        "Ficha de alerta",
        [
          ["Resultado", "Reinicio autorizado · sin bloqueo"],
          ["Coste", euros(departmentCosts[2])],
        ],
        { floor: 2 },
      ),
      stage(
        "Finanzas",
        "Concilio el coste de las cuatro plantas",
        "Concilio los costes por equipo y devuelvo a Dirección la hoja con el total y la comparación con el techo.",
        3,
        3,
        "Hoja de costes",
        [["Finanzas", euros(departmentCosts[3])], ...budgetRows],
        { floor: 3 },
      ),
      stage(
        "Integración",
        "Reviso el expediente con los equipos",
        "Compruebo que el formulario, el acta, la ficha y los costes corresponden al mismo piloto y registro el resultado.",
        5,
        4,
        "Acta conjunta del piloto",
        [["Entregas verificadas", "4 de 4"], ...budgetRows],
        decision(
          held
            ? "¿Registras la revisión y dejas el piloto pendiente?"
            : "¿Aceptas el piloto integrado y el coste?",
          held ? "Registrar el bloqueo" : "Aceptar piloto integrado",
          held
            ? "El coste supera el límite y requiere que Dirección revise el presupuesto o el alcance."
            : "Las cuatro entregas y el coste necesitan quedar aprobados en la misma acta.",
        ),
      ),
      close,
    ],
    held ? "hold" : "done",
  );
}

const planners = {
  dev: development,
  sysadmin: recovery,
  soc: securityReport,
  finance: audit,
  personal: household,
  web: webDelivery,
  consulting: consultingPilot,
};

function checkId(id) {
  if (typeof id !== "string" || !Object.hasOwn(briefs, id)) {
    throw new RangeError("El proyecto solicitado no existe.");
  }
}

export function briefFor(id) {
  checkId(id);
  return { ...briefs[id] };
}

export function planProject(id, prompt) {
  checkId(id);
  if (
    typeof prompt !== "string" ||
    !prompt.isWellFormed() ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(prompt)
  ) {
    return { error: "Escribe un encargo de texto válido." };
  }
  if ([...prompt].length > 2000)
    return { error: "Reduce el encargo a un máximo de 2000 caracteres." };
  if (!prompt.trim())
    return {
      error: "Escribe el requisito del encargo antes de iniciar el proyecto.",
    };
  const normalized = prompt
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  return planners[id](normalized);
}
