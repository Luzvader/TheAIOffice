# TheAIOffice

Una oficina virtual 3D de agentes para personas y equipos. La idea es poder instalarla en un PC o servidor propio, hablar en privado con un CEO y compartir encargos concretos con un equipo de especialistas.

**Estado actual · Simulación local con datos ficticios.** Puedes recorrer una oficina 3D en el navegador o probar la asignación de trabajo desde la terminal.

## Probar la oficina

Con Git, Node.js 22.18 o posterior de la rama 22, o Node.js 24, y npm, ejecuta desde la raíz del clon

```sh
npm ci --ignore-scripts
npm run office
```

Abre [la oficina local](http://127.0.0.1:4173/). El servidor solo escucha en este equipo y sirve los recursos de la demo, incluido Three.js. Para detenerlo pulsa Ctrl+C.

- Elige una sala o arrastra la vista. Acerca la cámara con la rueda, con dos dedos o con los botones de zoom. Pulsa **General** para volver al plano completo.
- Pulsa un personaje o selecciónalo en **Equipo** para seguirlo. Usa Tab y Enter para recorrer los controles y Escape para volver.
- Puedes pausar, cambiar la velocidad entre 0,5× y 2× y saltar a la siguiente escena. Si el dispositivo pide movimiento reducido, la jornada empieza en pausa.
- En **Encargo** puedes probar el recorrido de Portal con sus cinco puestos. Sus estados aparecen también en **Equipo**. Los otros tres personajes representan a un segundo equipo ficticio. La animación se repite de forma independiente y nunca ejecuta ni aprueba tareas.

La vista 3D necesita WebGL 2. Si el navegador no puede iniciarla, se muestran directamente la lista y el encargo. Para la simulación de terminal ejecuta `npm run demo`.

La demo no necesita cuentas, claves de API ni acceso a modelos.

## Probar las sesiones web

Con PostgreSQL 16 y OpenSSL 3 en el PATH, ejecuta `node --test tests/identity.test.mjs`. Las pruebas crean un servidor HTTPS de bucle local con un certificado efímero y un proveedor simulado. Dos clientes recuperan sus propios hilos tras reiniciar el servidor. También se ensayan caducidad, cierre de sesión, pérdida de acceso y restauración en una base aislada.

El [adaptador HTTPS](src/identity.ts) es independiente de la demo. Ejecuta `await migrateIdentity(pool)` y pasa `createIdentityHandler(pool, config)` a `https.createServer`. Configura `workspaceId`, un `origin` HTTPS exacto sin barra final y dos funciones de servidor. `exchange(code)` debe validar y consumir un código de un solo uso y devolver `{ workspaceId, userId, mfa }`. `resolveRole(workspaceId, userId, signal)` devuelve el rol vigente o `null` para denegar acceso. El adaptador debe cancelar su consulta al recibir la señal de aborto. El servidor espera un máximo de dos segundos por el rol, fuera de la transacción. El rol `admin` exige `mfa: true`, incluso tras un cambio de rol. No hay un proveedor real incluido.

- Usa POST con el mismo origen, `Content-Type: application/json` y la cabecera `X-Office-CSRF`. Para `/login` envía `{ code }` y el valor de cabecera `login`. Conserva la cookie y usa el campo `csrf` de la respuesta en las siguientes mutaciones. Recupera ese campo con `GET /session`.
- En `/projects/{projectId}/threads`, POST con `{ text }` crea un hilo y devuelve `{ threadId }`. GET lista los hilos de esa sesión. Añade `/{threadId}` para leer los mensajes o `/{threadId}/messages` para enviar otro con POST.
- `GET /projects/{projectId}/runs/{correlationId}/events` emite instantáneas SSE de puesto, rol, estado y versión. El servidor revalida el acceso en cada sondeo, con una pausa de 250 ms entre ellos. Una actualización de la afiliación puede exigir reconectar.
- `POST /logout` con `{}` revoca la sesión. En el servidor, `revokeSessions(pool, workspaceId, userId)` revoca todas las de una persona en esa instalación. La sesión dura una hora por defecto (`ttlSeconds`). Otra sesión de la misma persona no puede abrir esos hilos.

Las copias de la base incluyen sesiones y mensajes. Una restauración puede recuperar sesiones revocadas después de la copia. Mantén los ensayos aislados y usa solo datos ficticios.

## Probar la persistencia

Para `npm run check` y `npm test` necesitas PostgreSQL 16 con sus herramientas de servidor y cliente en Linux o macOS. Ejecuta las pruebas con un usuario sin privilegios de root. Comprueba que `pg_config --bindir` apunta al directorio de los binarios de la versión 16. Si usas Homebrew, puedes seleccionarlo con `export PATH="$(brew --prefix postgresql@16)/bin:$PATH"`.

Una vez instalado PostgreSQL, ejecuta `npm run check` para compilar TypeScript, comprobar el formato, ejecutar las pruebas con cobertura y repetir la demo.

La prueba de integración `node --test tests/postgres.test.mjs` crea un clúster temporal con un socket Unix privado, sin TCP. Verifica las migraciones, el aislamiento y una copia con `pg_dump -Fc` y `pg_restore -1` en otra base vacía. El clúster se elimina al terminar. No hace falta arrancar un servicio ni configurar credenciales.

El [adaptador de PostgreSQL](src/postgres.ts) es independiente de la demo. En el servidor, ejecuta `await migrate(pool)` con un `Pool` de `pg` y crea `createPostgresOffice(pool, config)` con los mismos adaptadores de identidad de [acceso](src/access.ts). Las operaciones de proyecto y miembros son asíncronas. La baja corta el acceso y conserva la autoría.

Usa `appendEvents(sessionId, projectId, events)` solo con los eventos nuevos de [createTaskRun](src/tasks.ts) para una misma ejecución y autor. El motor decide las transiciones. No aceptes eventos enviados por clientes. `history(sessionId, projectId, correlationId)` devuelve el historial interno en orden. El motor sigue en memoria y no se reanuda automáticamente a partir de ese historial.

## Probar la cola de trabajo

Ejecuta `node --test tests/queue.test.mjs` con PostgreSQL 16. Las pruebas usan datos ficticios, varios consumidores y una restauración en otra base. No se conecta a modelos ni se procesa dinero.

En el servidor, ejecuta `await migrateQueue(pool)` y crea la [cola](src/queue.ts) con `createQueue(pool, { ...config, tokensFor })`. Además de la identidad, el servidor aporta `tokensFor`, una función síncrona que comprueba el plan autorizado para esa instalación, proyecto, usuario, ejecución, tarea, versión e intento. Debe devolver el límite positivo en tokens o denegar la operación. Se consulta al reservar y justo antes de adjudicar.

1. Un administrador inicializa las cuotas con `provision(sessionId, { projectId, userId, workspaceTokens, projectTokens, userTokens })`. Repetirlo conserva los saldos. La cuota de usuario se comparte entre sus proyectos.
2. Una vez guardado el evento `queue` del motor, su autor llama a `enqueue(sessionId, projectId, { correlationId, taskId, version, attemptId })`. Usa un identificador de intento único en el proyecto. La reserva en las tres cuotas y la incorporación a la cola se confirman juntas.
3. `claim(sessionId, projectId)` devuelve un pendiente del mismo autor o `null`. Solo la adjudicación devuelve `leaseId`. El ejecutor simulado dispone de 60 segundos para confirmar con `settle(sessionId, projectId, { attemptId, leaseId, used, evidenceId })`. El gasto debe estar entre cero y la reserva. Repetir la misma confirmación conserva el saldo.
4. Si se pierde el resultado, usa `lost(sessionId, projectId, { attemptId, leaseId })`. Al caducar el plazo también se considera incierto. Se mantiene la reserva hasta que el gestor del proyecto compruebe el resultado y llame a `reconcile(sessionId, projectId, { attemptId, used, evidenceId })`. Para liberar pendientes sin ejecutar usa `cancel(sessionId, projectId, attemptId)`. Dar de baja a un miembro invalida sus pendientes y deja en conciliación los intentos en curso.

Si el límite autorizado para el primer pendiente ha cambiado, `claim` devuelve un error de política y mantiene su reserva. El gestor debe revisar y cancelar el pendiente que ya no procede para que puedan avanzar los siguientes.

Al reiniciar, `list(sessionId, projectId)` permite consultar los intentos propios o los del proyecto para su gestor. Vuelve a llamar a `claim` para recoger pendientes. La cola conserva sus intentos por separado del motor en memoria. El servidor sigue siendo responsable de las transiciones del plan, de validar evidencias y de persistir sus eventos. Un nuevo intento exige una nueva versión en cola y una nueva reserva.

## Delegar en suboficinas

Con las dependencias instaladas, PostgreSQL 16 y OpenSSL 3 en el PATH, ejecuta `npm run office:floors`. Abre la dirección HTTPS local que aparece en la consola en dos perfiles de navegador independientes. Usa los datos ficticios de **Portal** para probar el trabajo en equipo y **Atlas** para probar el caso individual. Al parar la demo se elimina la base de pruebas.

Elige una planta y pulsa un personaje o su nombre para ver sus encargos. **Ver todas** recupera el tablero de esa planta. La lista funciona también por teclado y sin WebGL. Puedes acercar la cámara, enfocar una sala o pausar la animación mientras el tablero sigue actualizándose.

Cada planta muestra los estados de sus tareas autorizadas. La demo distribuye los encargos entre personajes de forma ilustrativa y estable por identificador. El CEO o sub-CEO ve el conjunto de su planta y Auditoría muestra los encargos en revisión. La tarjeta identifica a la persona responsable. Las acciones se validan en el servidor con los permisos de la sesión.

1. Entra como Inés en Portal. En **Asignar objetivo** escribe «Diseño del buscador», elige **TODO** y pulsa **Sugerir destino**. Revisa la planta propuesta antes de asignar. El CEO compara el texto compartido con el nombre o la especialidad de las suboficinas disponibles. Si no encuentra una coincidencia única de palabras completas, elige el destino manualmente.
2. En la otra sesión, Leo puede empezar el TODO en Diseño. Inés puede añadir tareas, TODOs y directrices sin alterar su trabajo. Solo las personas con acceso a Diseño ven esas tarjetas.
3. Para modificar el objetivo en curso o devolverlo a pendientes, Inés usa **Proponer cambio**. Leo revisa la propuesta y pulsa **Dar conformidad**. Solo entonces Inés puede **Confirmar cambio**. Cualquiera de los dos puede rechazarlo. Si el trabajo avanza o cambia el permiso del operador, la propuesta queda invalidada.
4. Para un refuerzo temporal, pulsa **Proveedor o subcontrata**, indica la especialidad, las horas y el acceso inicial. Revisa la propuesta y autoriza el alta. El plazo empieza con la autorización. Al vencer se conservan el historial y las entregas en curso. Los pendientes sin empezar pueden trasladarse a otra planta.

El operador es quien lleva la tarea. Si la empezó el manager en una planta personal ajena, la conformidad corresponde a la persona asignada al abrirla. Conceder acceso a otra persona no transfiere la titularidad. En una planta propia de un proyecto individual, el manager debe confirmar expresamente cada cambio. Dar de baja a otra persona no permite sustituir su trabajo.

El [tablero](src/floors.ts) utiliza `migrateFloors(pool)` después de la migración de identidad y el recurso HTTPS `/projects/{projectId}/floors`. Las órdenes de decisión usan la referencia de la propuesta guardada. Para cambios de trabajo también se comprueban planta, tarea y versión. Ejecuta `node --test tests/floors.test.mjs` para repetir los escenarios. El reparto es una simulación local con reglas deterministas. No se envían conversaciones ni se contratan servicios externos.

## Un encargo de ejemplo

El CEO recibe el encargo de mejorar el alta de clientes. La responsable de UX lo divide entre diseño y QA. Una auditora independiente revisará el resultado. La simulación se detiene al asignar el trabajo.

| Encargo         | Depende de | Esfuerzo | Modelo ficticio | Tokens propios |
| --------------- | ---------- | -------- | --------------- | -------------: |
| Plan del CEO    | —          | Alto     | api-pro         |          1.500 |
| Coordinación UX | CEO        | Alto     | local-pro       |          1.200 |
| Diseño móvil    | UX         | Medio    | local-base      |          2.300 |
| Casos de QA     | UX         | Bajo     | local-base      |          1.500 |
| Auditoría       | CEO        | Alto     | local-pro       |          2.000 |

El plan asigna **8.500 de 10.000 tokens**. El límite de 5.000 de UX ya incluye el trabajo de sus dos especialistas. Son cifras de planificación, sin gasto real.

El [proyecto ficticio](examples/project.json) define miembros, permisos y modelos disponibles. El [plan de ejemplo](examples/plan.json) incluye el objetivo, el criterio de aceptación y el esfuerzo de cada puesto. Para cada encargo se elige la tarifa más baja que respeta el esfuerzo y la restricción local. El plan completo se rechaza si una tarea excede su autoridad o carece de modelo compatible.

## Límites de privacidad

- El plan solo admite encargos para compartir. Todo texto escrito en sus objetivos o criterios se considera compartido. La proyección de Portal para la oficina solo incluye puesto, rol, estado y versión.
- Las pruebas de claves de API emplean valores aleatorios efímeros y cifrado autenticado AES-256-GCM. Un usuario ordinario solo ve sus propias claves. El acceso global requiere administración de la instalación, permiso explícito o prueba de la clave de recuperación. Revelar un valor requiere además una sesión reautenticada.
- La recuperación de este ejemplo autoriza el acceso mientras el servicio conserva su clave de cifrado. No permite reconstruir una clave de cifrado perdida. Las pruebas simulan la identidad del usuario.

**Usa únicamente datos ficticios.** No guardes credenciales ni datos de clientes en los ejemplos, el código, los registros o Git.

[Licencia MIT](LICENSE)
