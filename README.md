# TheAIOffice

Una oficina virtual 3D de agentes para personas y equipos. La idea es poder instalarla en un PC o servidor propio, hablar en privado con un CEO y compartir encargos concretos con un equipo de especialistas.

**Oficina 3D con actividad en directo.** Puedes explorar una jornada de ejemplo, probar el motor con un encargo ficticio o seguir una ejecución desde un servidor HTTPS con sesión iniciada.

## Probar la oficina

Con Git, Node.js 22.18 o posterior de la rama 22, o Node.js 24, y npm, ejecuta desde la raíz del clon

```sh
npm ci --ignore-scripts
npm run office
```

Abre [la oficina local](http://127.0.0.1:4173/). El servidor solo escucha en este equipo. Sirve la vista, Three.js y un encargo en memoria que comparten las pestañas abiertas en el mismo puerto. Para detenerlo pulsa Ctrl+C.

- Elige una sala o arrastra la vista. Acerca la cámara con la rueda, con dos dedos o con los botones de zoom. Pulsa **General** para volver al plano completo.
- Pulsa un personaje o selecciónalo en **Equipo** para seguirlo. Usa Tab y Enter para recorrer los controles y Escape para volver.
- Puedes pausar, cambiar la velocidad entre 0,5× y 2× y saltar a la siguiente escena. Si el dispositivo pide movimiento reducido, la jornada empieza en pausa.
- En **Oficina → Diseño** elige mesas cuadradas, rectangulares o circulares por equipo. Ajusta la madera, las sillas, el sofá, la pared y la decoración. **Crear oficina** guarda el primer diseño. Los cambios se guardan por proyecto y planta en el navegador. Cerrar el panel sin guardar descarta la vista previa.
- En **Oficina → Plantas** añade una suboficina y elige escalera, ascensor o ambos. Para ver una visita de prueba pulsa **Convocar al SubCEO**. La cámara sigue al visitante hasta el despacho principal y de vuelta. Si hay ambas conexiones, baja en ascensor y sube por la escalera. En pausa se muestra la entrega.
- En **Oficina → Actividad → Probar el motor de tareas** o en [el ejemplo con eventos](http://127.0.0.1:4173/#local), avanza con el botón verde. Puedes abrir otra pestaña para ver el mismo encargo. Cada paso envía acciones al motor local. El ejemplo empieza de nuevo al reiniciar el servidor. **Encargo** conserva el recorrido de texto de Portal y refleja los cinco estados en la maqueta al volver.

En **Sonido** puedes activar efectos y música por separado. La oficina se abre en silencio. Los efectos siguen la actividad visible y se detienen al pausar la animación. Al ocultar la pestaña, salir de la vista o perder el acceso se silencian ambos canales.

| Para probar | Comando |
| --- | --- |
| [Tablero compartido y visitas entre plantas](#delegar-en-suboficinas) con dos perfiles de navegador | `npm run office:floors` |
| Solicitudes a RRHH, revisión independiente y reutilización del equipo en la terminal | `npm run office:hiring` |
| Vista previa, aplicación y retirada del paquete Mediterráneo en la terminal | `npm run office:designs` |

Los ejemplos de RRHH y diseño trabajan en memoria. Las incorporaciones son simuladas y el paquete de ejemplo no modifica el diseño guardado en tu navegador.

## Seguir una ejecución

Para servir los recursos en el mismo origen HTTPS de las sesiones, pasa `withOffice(createIdentityHandler(pool, config))` como manejador de peticiones. Importa `withOffice` desde [el servidor de la vista](examples/office.mjs). Este adaptador delega las peticiones de la API al servidor de sesiones. Los controles del ejemplo local solo se habilitan con `npm run office`.

Tras iniciar sesión, abre **Oficina → Actividad** e indica el proyecto y el identificador de ejecución, o usa `/#project=portal&run=<UUIDv4>`. El navegador se suscribe a los estados públicos. La planificación y la cola se representan con reuniones y reparto de tareas, la ejecución con trabajo, la revisión con comprobaciones y la inactividad con descanso. Las conversaciones y los gestos son ilustrativos. La pausa detiene el movimiento y sigue mostrando los estados recibidos. Si se corta la conexión, la escena se vacía hasta volver a conectar.

La proyección identifica puestos y roles. Sin un identificador de equipo, la vista asigna los especialistas por orden de puesto al último líder con sitio. Hay dos grupos de tres puestos, Dirección y Auditoría. El resto de puestos aparece en la lista **Equipo**.

En servidores que también ofrecen `GET /projects/{projectId}/floors` con cabecera de sesión `X-Office-CSRF`, marca **Seguir delegaciones entre plantas** o añade `&floors=1`. La vista consulta el tablero autorizado cada segundo. Una nueva delegación a una planta visible activa el viaje si el usuario también tiene acceso a Dirección. Los objetivos anteriores a la conexión se omiten. Para preparar la base del ejemplo de sesiones con plantas, ejecuta en orden `migrate(pool)` de `src/postgres.ts`, `migrateIdentity(pool)` y `migrateFloors(pool)`.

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

## Probar las oficinas por proyecto

Con los requisitos de sesiones web y persistencia, ejecuta `node --test tests/floor-plan.test.mjs tests/product.test.mjs`. Las pruebas crean instalaciones, proyectos y personas ficticias en PostgreSQL temporal. Comprueban los planos, los permisos, el recorrido de alta móvil y la recuperación tras una objeción. El ejecutor simula únicamente ese ejemplo de alta, aunque cambie el resumen. No utiliza modelos ni servicios externos.

Para usar el [adaptador de producto](src/product.ts) en tu servidor de pruebas, ejecuta `await migrateProduct(pool)` y pasa `createProductHandler(pool, config)` a `https.createServer`. Incluye las migraciones de sesiones y de cola y usa la configuración y las protecciones de las sesiones web. Crea los proyectos con `createPostgresOffice`, añade a quien revisará el encargo y prepara las tres cuotas del autor con `provision` en la cola. Para reproducir el ejemplo asigna 100 tokens en cada nivel.

Estas rutas se añaden a `/projects/{projectId}` y requieren afiliación vigente.

- `GET /office` devuelve el plano y el equipo. `GET /office.svg` muestra el dibujo. La primera consulta o encargo genera la oficina con una semilla aleatoria que se conserva al reiniciar. Cada proyecto tiene sus propios identificadores de oficina y agente.
- `POST /office` actualiza los campos indicados y conserva los demás, también al editar cada puesto. Solo puede hacerlo el manager del proyecto. Antes de confirmar el cambio se vuelve a consultar su rol, con un plazo de 250 ms para esta segunda comprobación. Por ejemplo, `{"name":"Estudio","theme":"sea","agents":[{"desk":3,"name":"Mar","look":2}]}`. Los temas son `sea`, `sun`, `grove` e `iris`. Los puestos van del 1 al 5 y los estilos del 0 al 7. Enviar `{"reset":true}` restaura los valores iniciales. La distribución y las identidades permanecen intactas.
- `POST /previews` con `{ threadId, summary, reviewerId }` prepara una vista privada en la sesión propietaria del hilo. Escribe el resumen por separado. Revisa su texto, el destino local, los recursos vacíos, la persona revisora y el límite de 60 tokens. Cada edición requiere una nueva vista previa.
- `POST /tasks` con `{ previewId, approved: true }` comparte esa versión en los siguientes 15 minutos. El equipo recibe el resumen aprobado. Los mensajes se quedan en el hilo. Repetir la aprobación recupera el encargo sin duplicar el gasto.
- `GET /tasks` lista los encargos compartidos. Usa el `correlationId` para consultar `GET /tasks/{correlationId}` y el canal de eventos de la sesión web.

El CEO delega en UX y la líder abre puestos de diseño y QA. La persona designada para revisar debe ser otro miembro del proyecto. Con POST bajo `/tasks/{correlationId}`, esa persona envía `{ "version": 1 }` a `/object` porque falta la prueba sin correo. El autor envía `{ "version": 2 }` a `/correct` para repetir QA. La persona revisora comprueba la evidencia y envía `{ "version": 3 }` a `/accept`. La entrega conserva las pruebas por agente y los 45 tokens de gasto simulado. Dar de baja a cualquiera de los participantes invalida el trabajo pendiente incluso si se le vuelve a dar acceso.

Cada etapa se confirma en una transacción. Si falta saldo o el historial y los justificantes difieren del informe, se rechaza la operación y la cola conserva su estado inicial. El ejecutor indica el identificador de su propio intento al llamar a `claim` para dejar intactos los demás pendientes. Esta simulación ejecuta cada intento en la petición HTTPS. Solo reanuda las etapas de este ejemplo.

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

La consola imprime dos enlaces. Abre primero el tablero como Inés y después la escena de Portal en otra pestaña del mismo perfil. En **Equipo** selecciona el puesto de RRHH. La escena muestra un encargo ficticio en curso con seis puestos. Deja abierta la escena mientras asignas un objetivo nuevo a Diseño en el tablero para ver la visita del sub-CEO. Las tarjetas del tablero y el encargo de ejemplo son independientes. Al cambiar de perfil en el tablero, vuelve a abrir la escena para iniciar la nueva sesión.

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

## Probar la bóveda de claves API

Con PostgreSQL 16 en el PATH, ejecuta `node --test tests/postgres-vault.test.mjs`. Las [pruebas](tests/postgres-vault.test.mjs) generan claves efímeras y ensayan el acceso de dos personas, revocaciones, firmas concurrentes, rotación y restauración en otra base. Solo usan datos ficticios.

En el servidor, ejecuta `await migrateVault(pool)` y crea la [bóveda](src/postgres-vault.ts) con `createPostgresVault(pool, config)`. La migración incluye las sesiones web. Para cada `workspaceId`, configura estos componentes de confianza.

- `keyFor(workspaceId, version)` devuelve un `KeyObject` secreto de 32 bytes de custodia externa. La versión inicial es 1. Usa una clave aleatoria independiente por instalación y versión.
- `accessFor(workspaceId, userId)` devuelve `{ role, permissions }` vigentes o `null` para denegar el acceso. Ambos adaptadores son síncronos y se ejecutan en el servidor.
- `reauthenticate(code, signal)` valida y consume un código de un uso. Debe devolver `{ workspaceId, userId, mfa, authenticatedAt }` en dos segundos. Expresa el instante de autenticación en milisegundos Unix. La bóveda admite menos de 60 segundos de antigüedad y exige MFA a los administradores.
- `recoveryKey` es la clave pública Ed25519 de la instalación. Mantén la privada fuera del servicio y separada de las claves de cifrado.

Usa el token de sesión web para `seal(token, value)`. El servidor cifra con AES-256-GCM antes de escribir en PostgreSQL y vincula cada valor a instalación, titular, identificador y versión. `list(token)` devuelve solo referencias `{ id, ownerId }`. `reveal(token, id, code)` exige reautenticación incluso al titular. Consultar claves ajenas requiere el rol `admin`, el permiso `api:read-all` o una firma de recuperación. El permiso `api:use` no permite consultar claves ajenas.

Para recuperar el acceso, pide `challenge(token, "list")` o `challenge(token, "reveal", id)`. Verifica el alcance y firma el mensaje UTF-8 fuera del servidor. Pasa `{ message, signature }` como último argumento de `list` o `reveal`, con la firma en un `Buffer`. Cada desafío dura 60 segundos, reemplaza al anterior de esa sesión y sirve una sola vez para la operación solicitada.

El titular o un administrador puede retirar una referencia con `revoke(token, id, code)`. La baja en el proveedor se gestiona aparte. Para cambiar la maestra, prepara la siguiente versión externa y llama como administrador a `rotate(token, code)`. Se vuelven a cifrar todas las entradas de la instalación en una transacción. La auditoría guarda actor, operación, referencia, fecha, vía de acceso y resultado. Si falla el registro, la bóveda deniega la operación.

Conserva fuera de las copias las versiones de clave maestra necesarias para restaurarlas. Tras restaurar en un entorno aislado, revoca las sesiones de la instalación recuperada en `office.web_sessions` y elimina sus desafíos de `office.vault_challenges` antes de reabrir el acceso. Filtra ambas operaciones por `workspace_id`. Comprueba la lectura con sesiones nuevas y la versión de maestra correspondiente. El ejemplo no incluye un gestor de claves real, rutas HTTP para la bóveda ni entrega de claves a agentes.

## Límites de privacidad

- El plan solo admite encargos para compartir. Todo texto escrito en sus objetivos o criterios se considera compartido. La proyección de Portal para la oficina solo incluye puesto, rol, estado y versión.
- Las pruebas de claves de API emplean valores aleatorios efímeros y cifrado autenticado AES-256-GCM. Un usuario ordinario solo ve sus propias claves. El acceso global requiere administración de la instalación, permiso explícito o prueba de la clave de recuperación. Revelar un valor requiere además una sesión reautenticada.
- La recuperación de este ejemplo autoriza el acceso mientras el servicio conserva su clave de cifrado. No permite reconstruir una clave de cifrado perdida. Las pruebas simulan la identidad del usuario.

**Usa únicamente datos ficticios.** No guardes credenciales ni datos de clientes en los ejemplos, el código, los registros o Git.

[Licencia MIT](LICENSE)
