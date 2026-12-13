const briefs = {
  dev: {
    title: "Alta móvil sin perder el nombre",
    feature: "Devolución y corrección",
    lesson:
      "Comprueba cómo un fallo reproducido por QA vuelve al equipo y se corrige.",
    prompt:
      "Mejora un formulario de alta móvil con correo obligatorio. Si alguien intenta enviarlo sin correo, conserva el nombre escrito y avisa de lo que falta.",
    alternative:
      "Prepara el alta móvil con correo opcional. Al pulsar enviar sin correo, la pantalla debe conservar el nombre escrito y completar el alta de prueba.",
    hint: "Escribe correo obligatorio o correo opcional.",
    change: "Hacer opcional el correo",
  },
  sysadmin: {
    title: "Recuperación del inventario",
    feature: "Reintento verificado",
    lesson:
      "Observa cómo un recuento incompleto impide cerrar el ensayo y activa un reintento.",
    prompt:
      "Ensaya la recuperación de un inventario ficticio de 120 registros. Prueba primero la copia parcial y verifica el recuento con la copia íntegra antes de cerrar.",
    alternative:
      "Repite el ensayo con un inventario ficticio de 240 registros. Comprueba el fallo de la copia parcial y valida todo el recuento tras reintentar.",
    hint: "Cambia el número de registros esperados, entre 2 y 1.000.000.",
    change: "Probar con 240 registros",
  },
  soc: {
    title: "Parte de relevo del SOC",
    feature: "Traspaso con privacidad",
    lesson:
      "Revisa qué datos sintéticos puede recibir el turno siguiente y aprueba el parte.",
    prompt:
      "Prepara un parte defensivo de 12 eventos ficticios. El turno entrante debe recibir un resumen sin referencia de caso y el estado de la revisión humana.",
    alternative:
      "Prepara el parte defensivo de 12 eventos ficticios con referencia interna de caso. El analista debe revisar el resumen antes del relevo de turno.",
    hint: "Indica con referencia o sin referencia. Puedes cambiar el número de eventos.",
    change: "Incluir referencia",
  },
  finance: {
    title: "Cierre de cartera ficticia",
    feature: "Auditoría independiente",
    lesson:
      "Contrasta el libro con el inventario de posiciones y corrige un apunte duplicado.",
    prompt:
      "Concilia una cartera ficticia con 12.000 € en acciones, 8.000 € en bonos y 4.000 € en efectivo. Compárala con el cierre previo de 23.000 €.",
    alternative:
      "Concilia una cartera ficticia con 10.000 € en acciones, 8.000 € en bonos y 5.000 € en efectivo. Compárala con el cierre previo de 23.000 €.",
    hint: "Cambia los importes enteros de acciones, bonos, efectivo o cierre previo.",
    change: "Cambiar la composición",
  },
  personal: {
    title: "Presupuesto de un hogar ficticio",
    feature: "Objetivo mensual recordado",
    lesson:
      "Compara gastos sintéticos con el objetivo que puedes guardar después en tu cuaderno.",
    prompt:
      "Compara el presupuesto de mayo con un objetivo mensual de 1.600 €. Hay 2.100 € de ingresos y gastos de 900 €, 440 € y 200 €.",
    alternative:
      "Repite el presupuesto de mayo con un objetivo mensual de 1.450 €. Conserva los 2.100 € de ingresos y los gastos de 900 €, 440 € y 200 €.",
    hint: "Cambia el objetivo mensual entero y, si quieres, los gastos o los ingresos.",
    change: "Bajar el objetivo a 1450 €",
  },
  web: {
    title: "Portada lista para descargar",
    feature: "Cadena de agentes",
    lesson:
      "Sigue el encargo desde la recepción hasta el boceto, la revisión y el HTML final.",
    prompt:
      "Prepara una portada para la panadería ficticia Miga de Alba. Destaca la masa madre y el horario de la primera hornada, con una revisión en móvil.",
    alternative:
      "Prepara una portada para el estudio de arquitectura ficticio Estudio Umbral. Destaca Casa Patio y la forma de contactar, con una revisión en móvil.",
    hint: "Elige panadería o arquitectura para cambiar la página.",
    change: "Probar con arquitectura",
  },
  consulting: {
    title: "Piloto del portal de incidencias",
    feature: "Traspaso entre suboficinas",
    lesson:
      "Visita cuatro plantas, reúne sus entregas y comprueba si el coste permite cerrar.",
    prompt:
      "Reparte el piloto ficticio del portal de incidencias entre Desarrollo, Sistemas, SOC y Finanzas. Reúne sus entregas con un límite de 1.800 €.",
    alternative:
      "Repite el piloto del portal de incidencias con las cuatro suboficinas y un límite de 1.350 €. Detén el cierre si las entregas superan el presupuesto.",
    hint: "Cambia el límite de coste en euros enteros. El piloto cuesta 1500 €.",
    change: "Bajar el límite a 1350 €",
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
      "Defino el alta móvil",
      "Fijo la regla del correo y encargo a Nico comprobar que el formulario conserva el nombre.",
      1,
      1,
      "Criterios del alta",
      [
        ["Campo de correo", requirement],
        ["Nombre escrito", "Debe conservarse"],
      ],
    ),
    stage(
      "Reparto",
      "Reparto prototipo y pruebas",
      "Pido a Lía el formulario y a Omar que pruebe el envío con y sin correo.",
      2,
      2,
      "Casos de aceptación",
      [
        ["Sin correo", "Conservar el nombre"],
        ["Con correo", "Completar el alta de prueba"],
      ],
    ),
    stage(
      "Versión inicial",
      "Entrego el primer formulario",
      "Paso a Omar el formulario móvil para que pruebe ambos envíos en la primera versión.",
      3,
      3,
      "Formulario v1",
      [
        ["Nombre de prueba", "Luz"],
        ["Correo", requirement],
      ],
      preview(1),
    ),
    stage(
      "Devolución",
      "Rechazo el envío que borra el nombre",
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
      "Repito los envíos, confirmo que el nombre se conserva y paso el resultado a Ada.",
      4,
      4,
      "Pruebas repetidas",
      [
        ["Sin correo", behavior],
        ["Con correo", "Alta aceptada"],
      ],
      preview(2),
    ),
    stage(
      "Aceptación",
      "Acepto la segunda versión",
      "Contrasto la versión final con el defecto y las dos pruebas antes de cerrar el alta móvil.",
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
    "Restaurar " + expected + " registros en el laboratorio.",
    expected + " registros verificados tras el reintento con la copia íntegra.",
    [
      stage(
        "Encargo",
        "Fijo el criterio de recuperación",
        "Encargo a Sistemas el ensayo y le doy el recuento que debe comprobar para cerrar.",
        1,
        1,
        "Ficha del ensayo",
        [
          ["Entorno", "Laboratorio ficticio"],
          ["Registros esperados", expected],
        ],
      ),
      stage(
        "Preparación",
        "Identifico las dos copias",
        "Entrego a Administración el catálogo de copias para que registre qué versión prueba en cada intento.",
        4,
        2,
        "Catálogo de copias",
        [
          ["Primer intento", "Copia parcial"],
          ["Reintento disponible", "Copia íntegra"],
        ],
      ),
      stage(
        "Primer intento",
        "Restauro la copia parcial",
        "Recupero los registros disponibles con la primera copia y paso el resultado a Control de calidad.",
        3,
        3,
        "Restauración parcial",
        [
          ["Copia aplicada", "Parcial"],
          ["Registros recuperados", partial],
        ],
      ),
      stage(
        "Parada",
        "El recuento parcial falla",
        "Cuento un registro menos de lo acordado y pido a Administración repetir el ensayo con la copia íntegra.",
        5,
        4,
        "Resultado del primer intento",
        [
          ["Restaurados", partial],
          ["Esperados", expected],
          ["Resultado", "Ensayo incompleto"],
        ],
        decision(
          "¿Reintentas con la copia íntegra?",
          "Reintentar restauración",
          "El recuento de la copia parcial queda un registro por debajo del esperado.",
        ),
      ),
      stage(
        "Reintento",
        "Restauro la copia íntegra",
        "Recupero el inventario en el mismo laboratorio y paso la instancia a Control de calidad.",
        3,
        3,
        "Segundo intento",
        [
          ["Copia aplicada", "Íntegra"],
          ["Registros restaurados", expected],
        ],
      ),
      stage(
        "Verificación",
        "Verifico el inventario recuperado",
        "Abro el listado, verifico el total y entrego a Sistemas la evidencia de ambos intentos.",
        5,
        4,
        "Recuento verificado",
        [
          ["Observados", expected],
          ["Esperados", expected],
          ["Diferencia", "0"],
        ],
      ),
      stage(
        "Aceptación",
        "Cierro el ensayo de recuperación",
        "Compruebo que los dos intentos constan en el acta y doy por aceptado el ensayo.",
        2,
        5,
        "Acta de recuperación",
        [
          ["Cierre", "Recuperación verificada"],
          ["Intentos", "2"],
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
    return { error: "Indica un único total de 1 a 1000 eventos ficticios." };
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
    "Relevo confirmado " + mode.toLowerCase() + ", con 1 evento pendiente.",
    [
      stage(
        "Encargo",
        "Acoto el parte defensivo",
        "Encargo al SOC un relevo sintético con la información mínima para que el siguiente turno continúe.",
        1,
        1,
        "Regla de divulgación",
        [
          ["Modo", mode],
          ["Lectura", "Turno entrante"],
        ],
      ),
      stage(
        "Triaje",
        "Separo el evento que requiere atención",
        "Separo el evento pendiente del resto del lote y paso al responsable solo los datos del ejercicio.",
        3,
        2,
        "Ficha de triaje",
        [
          ["Rutinarios o previstos", number(total - 1)],
          ["Pendiente", "1"],
        ],
      ),
      stage(
        "Redacción",
        "Retiro los detalles de identidad",
        "Retiro nombres, contactos e identificadores del evento y entrego al analista el borrador para revisión.",
        2,
        3,
        "Borrador mínimo",
        rows,
      ),
      stage(
        "Revisión",
        "Reviso lo que verá el siguiente turno",
        "Compruebo que el turno pueda continuar sin datos de identidad y dejo el parte para tu aprobación.",
        4,
        4,
        "Parte revisado",
        rows,
        decision(
          "¿Autorizas el traspaso de este parte?",
          "Aprobar parte mínimo",
          "El relevo necesita una revisión humana antes de compartir el resumen.",
        ),
      ),
      stage(
        "Relevo",
        "Registro la recepción del parte",
        "Recibo el parte aprobado y me hago cargo de que la revisión del evento continúe en el próximo turno.",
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
        "Defino el cierre de cartera",
        "Pido a Análisis reunir las posiciones y a Control revisar el libro por separado antes de la firma.",
        1,
        1,
        "Alcance de conciliación",
        [
          ["Libro sintético", euros(stated)],
          ["Fuente de contraste", "Inventario de posiciones"],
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
          "¿Apruebas corregir el apunte duplicado?",
          "Corregir el duplicado",
          "El libro supera el inventario por un apunte contado dos veces.",
        ),
      ),
      stage(
        "Corrección",
        "Corrijo el libro del ejemplo",
        "Retiro la segunda anotación del libro sintético y regreso el ajuste a Control para que repita la conciliación.",
        2,
        3,
        "Libro corregido",
        [
          ["Apunte retirado", euros(duplicate)],
          ["Total corregido", euros(total)],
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
        "Firmo el informe con la evidencia de Control y dejo documentado el saldo final de la cartera ficticia.",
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
        "Leo el objetivo anotado en el encargo y lo comparto con Presupuesto para comparar el mes ficticio.",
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
  const client = bakery ? "Miga de Alba" : "Estudio Umbral";
  const hero = bakery
    ? "Masa madre y primera hornada"
    : "Casa Patio y servicios";
  const preview = (version) => ({
    preview: { type: "site", variant, version },
  });
  return result(
    "web",
    "Crear una portada para " + client + " con revisión móvil.",
    "Portada de " + client + " aprobada en HTML descargable.",
    [
      stage(
        "Recepción",
        "Registro el encargo de portada",
        "Recojo la ficha del cliente ficticio, confirmo la sección principal y paso el encargo a Contenidos.",
        2,
        1,
        "Ficha del encargo",
        [
          ["Cliente", client],
          ["Destacado", hero],
        ],
      ),
      stage(
        "Contenido",
        "Preparo los textos de la portada",
        "Escribo la presentación, ordeno el contenido destacado y paso el guion a Desarrollo.",
        3,
        2,
        "Guion de portada",
        [
          ["Destacado", hero],
          ["Cierre", "Contacto del ejemplo"],
        ],
      ),
      stage(
        "Boceto",
        "Convierto el guion en un boceto",
        "Monto el esquema con titular, destacados y contacto, y lo entrego a Calidad para revisar la navegación.",
        4,
        3,
        "Portada v1",
        [
          ["Vista", "Boceto esquemático"],
          ["Cliente", client],
        ],
        preview(1),
      ),
      stage(
        "Revisión",
        "Reviso el contacto y el orden móvil",
        "Compruebo el orden de lectura y la posición del contacto, y pido tu aprobación para el acabado.",
        5,
        4,
        "Revisión del boceto",
        [
          ["Orden", "Titular, destacados, contacto"],
          ["Decisión", "Validar el guion visual"],
        ],
        {
          ...preview(1),
          ...decision(
            "¿Pasas el boceto a la versión final?",
            "Aprobar el boceto",
            "La jerarquía aprobada guiará el acabado de la portada.",
          ),
        },
      ),
      stage(
        "Acabado",
        "Preparo la portada terminada",
        "Aplico el acabado al esquema aprobado y paso a Calidad la portada en HTML para la comprobación final.",
        4,
        3,
        "Portada v2",
        [
          ["Cliente", client],
          ["Entrega", "HTML autónomo"],
        ],
        preview(2),
      ),
      stage(
        "Entrega",
        "Acepto la portada descargable",
        "Confirmo que la revisión móvil y el contacto están resueltos, y entrego la versión final para descargar.",
        1,
        5,
        "Entrega de la portada",
        [
          ["Cliente", client],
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
        "Defino el portal de incidencias y pido que las cuatro suboficinas aporten evidencias al mismo piloto.",
        1,
        1,
        "Orden del piloto",
        [
          ["Proyecto", "Portal de incidencias ficticio"],
          ["Límite", euros(budget.value)],
        ],
      ),
      stage(
        "Reparto",
        "Reparto el trabajo entre cuatro plantas",
        "Asigno formulario, restauración, alertas y costes para que cada equipo devuelva un entregable verificable.",
        1,
        2,
        "Plan de visitas",
        [
          ["Oficinas", "Desarrollo, Sistemas, SOC y Finanzas"],
          ["Revisión", "Una sola acta conjunta"],
        ],
      ),
      stage(
        "Desarrollo",
        "Entrego el formulario del piloto",
        "Pruebo el alta de un ticket con categoría y prioridad y paso el registro a Sistemas para el ensayo.",
        3,
        3,
        "Formulario v1",
        [
          ["Prueba", "Ticket con categoría y prioridad"],
          ["Coste", euros(departmentCosts[0])],
        ],
        { floor: 0 },
      ),
      stage(
        "Sistemas",
        "Verifico que reaparece el ticket",
        "Restauro el entorno de prueba, compruebo el ticket y entrego el acta con el intervalo del ensayo al SOC.",
        4,
        3,
        "Acta de recuperación",
        [
          ["Registro", "Ticket recuperado"],
          ["Coste", euros(departmentCosts[1])],
        ],
        { floor: 1 },
      ),
      stage(
        "SOC",
        "Entrego la ficha de alerta simulada",
        "Clasifico el aviso sintético durante el ensayo y paso la ficha al expediente compartido para la revisión.",
        3,
        3,
        "Ficha de alerta",
        [
          ["Resultado", "Aviso sintético clasificado"],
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
