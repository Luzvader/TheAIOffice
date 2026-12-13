# TheAIOffice

**Versión 0.2.0 · Oficina 3D y proyectos interactivos.** Prueba un encargo, observa cómo se reparte el trabajo y decide si la entrega puede avanzar. Puedes ampliar cada oficina por equipos, usar un [asistente personal con memoria](#asistente-personal) o trabajar con dos perfiles en el [tablero de suboficinas](#delegar-en-suboficinas).

## Empezar en local

Descomprime el ZIP de fuentes o clona el repositorio. Abre una terminal en la carpeta que contiene `package.json`. Necesitas npm y Node.js 22.18 o posterior de la rama 22, o Node.js 24. La instalación descarga las dependencias fijadas en `package-lock.json`.

```sh
npm ci --ignore-scripts
npm run poc
```

Abre [Desarrollo](http://127.0.0.1:4174/#dev). Si el puerto está ocupado, usa `npm run poc -- 4184` y abre la dirección que aparece en la terminal. Pulsa Ctrl+C para terminar. Este recorrido funciona sin cuentas, claves de API ni base de datos.

1. Lee el **Prompt del proyecto**. Para empezar, déjalo como está. Comprueba el **Requisito detectado** y pulsa **Iniciar proyecto** o Ctrl+Intro.
2. Sigue a cada responsable en la oficina. **Siguiente** permite avanzar a tu ritmo. En **Historial** verás las tareas y las pruebas obtenidas hasta ese momento.
3. En la primera versión del formulario, pulsa **Probar sin correo**. Se pierde el nombre. Revisa la decisión pendiente y autoriza la corrección. La oficina espera tu respuesta incluso con el avance automático activo.
4. Abre la versión corregida y repite la prueba. Compara **v1** y **v2**, descarga el acta y pulsa **Editar prompt**. Prueba **Hacer opcional el correo** y vuelve a iniciar el proyecto. El nombre se conserva y ahora el alta puede completarse sin correo.

Cada caso precarga un encargo editable y un ejemplo alternativo. La simulación reconoce los parámetros que indica la ayuda de cada campo. Usa proyecciones del motor de tareas y reglas locales para las historias. Los ejemplos no acceden a sistemas externos ni necesitan un modelo. Los botones de envío al [asistente](#asistente-personal) abren un borrador en otra pestaña.

| Caso                                                   | Función que puedes probar                                | Qué cambia                                                                                                                     |
| ------------------------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| [Desarrollo](http://127.0.0.1:4174/#dev)               | Devolución de QA y corrección                            | Correo obligatorio u opcional en el alta móvil.                                                                                |
| [Sistemas](http://127.0.0.1:4174/#sysadmin)            | Reintento tras una recuperación incompleta               | Compara las copias con 120 o 240 registros.                                                                                    |
| [SOC](http://127.0.0.1:4174/#soc)                      | Relevo con revisión humana                               | Decide si el parte incluye la referencia interna del aviso ficticio.                                                           |
| [Firma de inversión](http://127.0.0.1:4174/#finance)   | Auditoría independiente                                  | Localiza el apunte duplicado y compara dos composiciones de la cartera ficticia.                                               |
| [Finanzas personales](http://127.0.0.1:4174/#personal) | Memoria de un objetivo mensual                           | Guarda el encargo y repite la comparación al pasar de 1.600 € a 1.450 €.                                                       |
| [Agencia web](http://127.0.0.1:4174/#web)              | Reparto entre recepción, diseño, construcción y revisión | Cambia la panadería por el estudio de arquitectura. Abre el boceto y descarga la página HTML final, que funciona sin conexión. |
| [Consultora TI](http://127.0.0.1:4174/#consulting)     | Coordinación entre cuatro suboficinas                    | Con 1.800 € se puede cerrar el piloto. Con 1.350 € la oficina detiene la entrega de 1.500 €.                                   |

Las páginas y los importes son ejemplos ficticios. El programa no publica sitios ni ejecuta transacciones. Con **Guía** puedes seguir las explicaciones originales y volver al proyecto conservando la fase del mismo caso. Tab recorre los controles, ← y → cambian de paso e Inicio vuelve al encargo. Fin lleva hasta la última fase disponible. Si el dispositivo solicita movimiento reducido, el recorrido empieza en pausa.

## Ampliar una oficina

En [Consultora TI](http://127.0.0.1:4174/#consulting) pulsa **Plano** para ver la sede con cinco puestos ocupados y siete libres. La oficina ya tiene espacio para su máximo inicial de **12 agentes**. Cada sede y suboficina tiene su propio límite y una distribución generada a partir de su identidad y planta. Si vuelves con el mismo límite, encontrarás las salas en su sitio.

1. Pulsa **Ajustar capacidad y equipo** en el plano o **+ Ampliar 5/12** desde la oficina y elige **Desarrollo**. En pantallas estrechas verás el signo **+** y el contador. Escribe 18 en **Máximo de agentes**, pulsa **Guardar límite** y vuelve con **Ver oficina**.
2. Observa cómo se amplía toda la planta. Las cinco personas siguen ahí. Hay 13 plazas libres, tres salas de reuniones y dos de descanso. Se reserva una sala de reuniones por cada seis plazas y una de descanso por cada doce, redondeando hacia arriba. El límite puede bajar hasta la ocupación actual y subir hasta 100.
3. En **Ampliar**, escribe «Web» y pulsa **Añadir agentes** con tres plazas. Añade dos más al equipo «Pruebas». Verás diez puestos ocupados y ocho libres. Las altas ocupan los puestos previstos sin mover las salas ni agrandar el suelo. El primer agente de cada equipo nuevo lo coordina. Pulsa el nombre del equipo para ampliarlo.
4. Abre **Plano**, elige **Descanso 2** y amplía la zona. Con WebGL 2 también puedes ir a esa sala en 3D o seguir a una persona desde **Equipo**. El plano y la lista funcionan sin aceleración gráfica. Elige **Sistemas** y comprueba que sigue con cinco agentes y su propio plano de doce plazas.

La ocupación incluye a quienes dirigen y revisan. Un visitante sigue ocupando su plaza de origen. La demo conserva el límite y los nombres de equipo de cada caso en la pestaña, incluso al recargar. Usa nombres ficticios. **Restablecer esta plantilla** pide confirmación y afecta solo a la planta seleccionada de la demo. Los agentes añadidos quedan disponibles y los ejercicios conservan sus responsables originales.

La demo, la jornada local, el plano de proyecto y el tablero compartido son entornos de prueba independientes. El editor y los proyectos interactivos parten de cinco puestos. La jornada y el tablero parten de ocho. Los nuevos equipos de un proyecto o tablero se guardan por altas sucesivas. Bajar el límite nunca elimina personas.

Las mesas de reunión se adaptan al espacio disponible, con 3, 6, 8 o 10 sillas. En los descansos amplios encontrarás hasta nueve asientos y mesas auxiliares. En **Plano** elige una sala para consultar cuántas personas caben. Las sillas de uso común quedan fuera del límite de agentes.

### Llamar a RRHH

Cada planta tiene un despacho de RRHH. En [Desarrollo](http://127.0.0.1:4174/#dev), pulsa sobre Clara o abre **Ampliar → Ver despacho**. Puedes hacer la misma prueba desde **Equipo** sin 3D.

1. Con la plantilla inicial verás **5/12**. Clara está en su despacho, en espera y sin ocupar plaza.
2. Pulsa **Llamar a RRHH**. El contador cambia a **6/12**. Clara atiende la consulta en su propia mesa. Las demás personas y salas conservan su ubicación.
3. Pulsa **Finalizar consulta**. Vuelves a **5/12** y Clara sigue en su despacho. Si la planta está completa, aumenta el máximo antes de llamarla.

**Guía → Un refuerzo para QA** simula la llamada al entrar en ese paso y libera la plaza al salir. Una llamada manual sigue abierta en su planta hasta que la finalizas o recargas. La simulación se queda en la pestaña, sin enviar solicitudes externas ni instalar recursos.

## Asistente personal

Abre [Asistente](http://127.0.0.1:4174/asistente) desde el recorrido que estés viendo. Puedes cambiar de caso, elegir Dirección, Especialista o Auditoría y pulsar **Usar ejemplo**. El **Planificador local** prepara una lista de pasos o criterios por reglas sin llamar a un modelo. El asistente prepara borradores personales. No ejecuta comandos ni cambia el tablero compartido.

**Probar en la oficina** copia el texto del encargo y el caso seleccionado a otra pestaña de este servidor. Revisa el campo antes de iniciar la simulación. **Abrir prompt en el asistente** hace el recorrido inverso. La transferencia local requiere que el navegador permita abrir una nueva pestaña y admita BroadcastChannel. Las respuestas, notas adjuntas y autorizaciones de conexión se quedan en origen. El texto se confirma tras aplicarlo al formulario. Si la transferencia falla, puedes seguir editando el original.

### Probar Nemotron con la API de NVIDIA

1. En [NVIDIA Build](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b), comprueba que la opción de prototipos sigue disponible para tu cuenta y genera una clave con **Generate API Key**. Verifica las condiciones, cuota y posibles cargos antes de confirmar. Si solo quieres probarlo gratis y no tienes cuota gratuita confirmada, utiliza el planificador local.
2. Detén la guía con Ctrl+C y, desde la carpeta que contiene `package.json`, ejecuta `npm run poc -- --nvidia`. Si todavía no has instalado las dependencias, ejecuta primero `npm ci --ignore-scripts`. Introduce la clave cuando la terminal la solicite. La entrada está oculta. También se admite la variable de proceso `NVIDIA_API_KEY`. Evita escribir la clave como argumento, en el navegador, en un cuaderno, en el historial o en archivos del proyecto.
3. Abre **el enlace privado** de la terminal. Contiene un permiso temporal para este proceso. No lo compartas, publiques ni redirijas a registros. El navegador retira el fragmento al abrir la página. Si recargas, vuelve a entrar con ese enlace.
4. Selecciona **NVIDIA** en **Destino**. Para una primera comprobación, elige Desarrollo y Auditoría, pulsa **Usar ejemplo** y deja las notas sin marcar. Pulsa **Revisar envío**, verifica que aparecen el modelo, el destino y el texto esperado y pulsa **Confirmar envío**. Con **Cancelar** en la revisión, el proveedor no recibe nada.
5. Comprueba el borrador y, si el servidor las comunica, las cifras de consumo. Usa Ctrl+C para terminar el proceso y revocar el enlace. Si usaste una variable de entorno, quítala de tu sesión al terminar. La revocación de la clave se gestiona en NVIDIA.

El destino de la [API de Nemotron 3.5 Lightning](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/apireference) es `https://integrate.api.nvidia.com/v1/chat/completions`, con modelo `nvidia/nemotron-3.5-lightning-30b-a3b`. La clave se usa en el servidor local para la cabecera de autorización. Al confirmar, el proveedor recibe las instrucciones visibles, tu encargo y el texto de las notas seleccionadas. No se transmite el cuaderno, su frase, la conversación de otra persona ni archivos del equipo. Usa datos ficticios.

### Usar modelos o agentes en este equipo

Inicia un único servicio de confianza con una interfaz de texto compatible con Chat Completions. Sustituye `NOMBRE` por el identificador de un modelo o agente que ya esté instalado y servido. Desde una segunda terminal inicia la guía, abre su enlace privado y elige el servicio en **Destino**.

| Servicio                                                      | Comando de la guía                  | Destino de la petición                       |
| ------------------------------------------------------------- | ----------------------------------- | -------------------------------------------- |
| [Ollama](https://docs.ollama.com/api/openai-compatibility)    | `npm run poc -- --ollama NOMBRE`    | `http://127.0.0.1:11434/v1/chat/completions` |
| [LM Studio](https://lmstudio.ai/docs/developer/openai-compat) | `npm run poc -- --lm-studio NOMBRE` | `http://127.0.0.1:1234/v1/chat/completions`  |
| Agente local compatible                                       | `npm run poc -- --agent NOMBRE`     | `http://127.0.0.1:8080/v1/chat/completions`  |

Para mantener [Ollama sin nube](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features), desactiva sus funciones de nube en el servidor antes de arrancarlo, por ejemplo con `OLLAMA_NO_CLOUD=1 ollama serve` en macOS o Linux. Reinicia cualquier instancia anterior. La guía rechaza nombres con la etiqueta de nube. LM Studio y el agente pueden recibir un token propio mediante `LM_STUDIO_API_TOKEN` u `OFFICE_AGENT_TOKEN`, respectivamente. No uses ahí la clave de NVIDIA.

La guía no inicia ni descarga modelos o agentes. Elige servidores locales sin herramientas ni reenvíos a otras redes. El programa solo comprueba su conexión directa y las respuestas recibidas. Si falla el servicio, se detiene el envío. Elige otro perfil reiniciando la guía. Para usar otro puerto local, pon el número antes de la opción, por ejemplo `npm run poc -- 4184 --nvidia`.

### Memoria privada

1. Pulsa **Crear cuaderno**. Usa un alias de hasta 48 caracteres que empiece por una letra minúscula y contenga solo letras de la a a la z, números y guiones. Guarda la frase de 12 a 256 caracteres en un lugar seguro. No hay recuperación de frases olvidadas.
2. Guarda en Desarrollo una nota ficticia como «La primera versión debe funcionar sin ratón». Escribe un encargo sobre la primera versión y prueba **Buscar por encargo**. Selecciona la nota que quieres adjuntar. Puedes usar hasta tres notas de este caso. Al cambiar de caso se limpia la selección.
3. Revisa el resultado y guarda únicamente lo que quieras recordar. Los borradores y las respuestas no se añaden automáticamente. Puedes editar, borrar, vaciar el caso y bloquear el cuaderno. Si otra pestaña lo ha modificado, vuelve a abrirlo antes de seguir.
4. Pulsa **Descargar copia** antes de borrar los datos del navegador, cambiar de perfil, equipo o puerto. Usa **Restaurar copia** con el mismo alias y frase en un destino en el que ese alias esté libre. La copia contiene todos los casos del cuaderno. El nombre del archivo incluye el alias.

Las notas se cifran en IndexedDB con AES-256-GCM y una clave derivada con PBKDF2-SHA-256. La búsqueda funciona en este navegador sobre el cuaderno desbloqueado. El límite es de 256 notas por cuaderno, 6.000 caracteres por nota y 4 MiB por copia. El almacenamiento depende del navegador, el perfil y el origen, incluido el puerto. Usa una sesión normal y bloquea el cuaderno al dejar el equipo. La memoria personal no forma parte de la copia de PostgreSQL.

Para probar un objetivo recordado, termina [Finanzas personales](http://127.0.0.1:4174/#personal) y pulsa **Recordar este presupuesto**. En el asistente, abre el cuaderno y confirma **Guardar encargo**. Cuando vuelvas a abrir el cuaderno en el mismo caso, elige **Usar como encargo**, sustituye 1.600 por 1.450 y pulsa **Probar en la oficina**. Al terminar el nuevo recorrido, los gastos ficticios de 1.540 € pasan de quedar 60 € por debajo a superar el objetivo en 90 €.

### Límites del ensayo personal

Cada proceso admite un proveedor opcional, un envío simultáneo y hasta 12 intentos de consulta al proveedor. Cada confirmación sirve una vez y caduca a los dos minutos. El encargo admite hasta 2.000 caracteres. Se solicitan como máximo 1.024 tokens de salida y se esperan hasta 60 segundos. La entrada también puede consumir cuota. Estos límites no garantizan la gratuidad. No hay reintentos, redirecciones ni cambio automático de proveedor. Una cancelación posterior a la confirmación o una respuesta incierta pueden haber consumido cuota.

El nombre mostrado es el modelo solicitado. Cuando el servidor devuelve un identificador, se comprueba su coincidencia, admitiendo el nombre corto de NVIDIA y la etiqueta implícita `:latest` de Ollama. Los resultados se muestran como texto y se descartan campos de razonamiento y llamadas a herramientas. La conexión es solo para el usuario del equipo de prueba. No expongas el puerto ni utilices este modo como servidor multiusuario.

## Probar la oficina

Con las dependencias ya instaladas, abre otra terminal en la misma carpeta y ejecuta

```sh
npm run office
```

Abre [la oficina local](http://127.0.0.1:4173/). El servidor solo escucha en este equipo. Sirve la vista, Three.js y un encargo en memoria que comparten las pestañas abiertas en el mismo puerto. Para detenerlo pulsa Ctrl+C.

- Elige una sala o arrastra la vista. Acerca la cámara con la rueda, con dos dedos o con los botones de zoom. Pulsa **General** para volver al plano completo.
- Pulsa un personaje o selecciónalo en **Equipo** para seguirlo. Usa Tab y Enter para recorrer los controles y Escape para volver.
- Puedes pausar, cambiar la velocidad entre 0,5× y 2× y saltar a la siguiente escena. Si el dispositivo pide movimiento reducido, la jornada empieza en pausa.
- En **Oficina → Diseño** elige mesas cuadradas, rectangulares o circulares por equipo. Ajusta la madera, las sillas, el sofá, la pared y la decoración. **Crear oficina** guarda el primer diseño. Los cambios se guardan por proyecto y planta en el navegador. Cerrar el panel sin guardar descarta la vista previa.
- En **Oficina → Plantas → Equipo de esta planta** ajusta el máximo o añade plazas a la jornada de ejemplo. La vista previa indica cuántas salas tendrá la planta. Las preferencias de cada planta se guardan en este navegador. Si otra pestaña cambia la plantilla, revisa el aviso antes de repetir la operación.
- En **Oficina → Plantas** añade una suboficina y elige escalera, ascensor o ambos. Para ver una visita de prueba pulsa **Convocar al SubCEO**. La cámara sigue al visitante hasta el despacho principal y de vuelta. Si hay ambas conexiones, baja en ascensor y sube por la escalera. Si pausas antes de convocarlo, pulsa **Reproducir** para iniciar el viaje. Con movimiento reducido y la animación en pausa, la visita empieza en la entrega.
- En **Oficina → Actividad → Probar el motor de tareas** o en [el ejemplo con eventos](http://127.0.0.1:4173/#local), avanza con el botón verde. Puedes abrir otra pestaña para ver el mismo encargo. Cada paso envía acciones al motor local. El ejemplo empieza de nuevo al reiniciar el servidor. En este modo se oculta **Encargo**.
- Para probar **Encargo**, parte del [recorrido principal](http://127.0.0.1:4173/) o elige **Oficina → Actividad → Volver al recorrido**. Si has creado otra planta, vuelve primero a **Oficina → Plantas → Oficina principal**. Abre **Encargo**, prepara y aprueba el resumen de Portal y pulsa **Oficina 3D** para ver el estado de los cinco puestos. Puedes volver a **Encargo** para continuar.

En **Sonido** puedes activar efectos y música por separado. La oficina se abre en silencio. Los efectos siguen la actividad visible y se detienen al pausar la animación. Al ocultar la pestaña, salir de la vista o perder el acceso se silencian ambos canales. En el editor HTTPS y en las sesiones HTTPS sin seguimiento de plantas, vuelve a activar el sonido al regresar a la pestaña.

| Para probar                                                                                         | Comando                  |
| --------------------------------------------------------------------------------------------------- | ------------------------ |
| [Editor de proyectos y personajes](#recorrer-y-editar-una-oficina) en http://127.0.0.1:4173/studio  | `npm run office`         |
| [Tablero compartido y visitas entre plantas](#delegar-en-suboficinas) con dos perfiles de navegador | `npm run office:floors`  |
| Solicitudes a RRHH, revisión independiente y reutilización del equipo en la terminal                | `npm run office:hiring`  |
| Vista previa, aplicación y retirada del paquete Mediterráneo en la terminal                         | `npm run office:designs` |

Los ejemplos de RRHH y diseño trabajan en memoria. Las incorporaciones son simuladas y el paquete de ejemplo no modifica el diseño guardado en tu navegador.

## Seguir una ejecución

Para servir los recursos en el mismo origen HTTPS de las sesiones, pasa `withOffice(createIdentityHandler(pool, config))` como manejador de peticiones. Importa `withOffice` desde [el servidor de la vista](examples/office.mjs). Este adaptador delega las peticiones de la API al servidor de sesiones. Los controles del ejemplo local solo se habilitan con `npm run office`.

Tras iniciar sesión, abre **Oficina → Actividad** e indica el proyecto y el identificador de ejecución, o usa `/#project=portal&run=<UUIDv4>`. El navegador se suscribe a los estados públicos. La planificación y la cola se representan con reuniones y reparto de tareas, la ejecución con trabajo, la revisión con comprobaciones y la inactividad con descanso. Las conversaciones y los gestos son ilustrativos. La pausa detiene el movimiento y sigue mostrando los estados recibidos. Si se corta la conexión, la escena se vacía hasta volver a conectar.

La proyección identifica puestos y roles. Cuando faltan identificadores de equipo, la vista agrupa a los especialistas por orden de puesto a partir del último líder. En una ejecución conectada la plantilla procede de los eventos publicados. Cuando esos eventos solo indican la ocupación, la vista reserva al menos doce puestos y dimensiona la planta para el reparto publicado.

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

## Recorrer y editar una oficina

Ejecuta `npm run office` y abre [el estudio local](http://127.0.0.1:4173/studio). Prueba los proyectos ficticios `portal` y `web`. El servidor de ejemplo conserva cada plano y sus cambios en memoria hasta que lo pares. El [recorrido original](http://127.0.0.1:4173/) sigue disponible.

- Elige **Equipo** y selecciona un agente para ver su actividad. Los botones inferiores enfocan las salas del plano. Sin WebGL se muestra directamente la lista. Si el dispositivo pide movimiento reducido, la cámara cambia al instante y la animación empieza en pausa.
- En **Proyecto → Equipo del proyecto** el manager puede guardar el límite y ampliar la plantilla. Cada alta se guarda al añadirla. Elige el nuevo puesto para personalizarlo. Cambiar de proyecto muestra la plantilla de ese proyecto.
- En **Proyecto**, el manager puede cambiar el nombre y el tema de la oficina, elegir un puesto y ajustar nombre, aspecto y género opcional. Prueba **Vista previa**, **Descartar cambios** o **Guardar cambios**. Los ajustes de **Diseño** son preferencias de este navegador.
- En **Importar nombres desde TXT**, elige un archivo UTF-8 de hasta 64 KiB, con un nombre por línea y un máximo de 500 nombres distintos de 18 caracteres. Revisa la lista normalizada y usa **Repartir nombres** para el equipo o **Puesto al azar** para el agente elegido. El modo combinado incluye los nombres de ejemplo. En modo exclusivo, amplía el archivo si faltan nombres. Solo los nombres asignados se envían al guardar.

En un servidor HTTPS que sirva [los recursos del estudio](examples/studio-assets.mjs) junto al adaptador de producto, abre `/studio` con el código de acceso de prueba o reutiliza la sesión actual. También puedes abrir `/studio#project=portal` con una sesión vigente. La vista consulta `GET /projects/{projectId}/office/access` para mostrar la edición. El servidor comprueba de nuevo los permisos al guardar. El campo opcional `gender` de cada puesto admite `woman`, `man`, `nonbinary` o `null` para quitarlo.

Elige un encargo compartido en **Proyecto** para seguir sus eventos. Al cambiar de proyecto o perder acceso se descartan el equipo, las tareas y los borradores locales. Para reconectar, vuelve a abrir la oficina. Se recupera el plano guardado y se inicia una nueva suscripción.

## Probar las oficinas por proyecto

Con los requisitos de sesiones web y persistencia, ejecuta `node --test tests/floor-plan.test.mjs tests/product.test.mjs`. Las pruebas crean instalaciones, proyectos y personas ficticias en PostgreSQL temporal. Comprueban los planos, los permisos, el recorrido de alta móvil y la recuperación tras una objeción. El ejecutor simula únicamente ese ejemplo de alta, aunque cambie el resumen. No utiliza modelos ni servicios externos.

Para usar el [adaptador de producto](src/product.ts) en tu servidor de pruebas, ejecuta `await migrateProduct(pool)` y pasa `createProductHandler(pool, config)` a `https.createServer`. Incluye las migraciones de sesiones y de cola y usa la configuración y las protecciones de las sesiones web. Crea los proyectos con `createPostgresOffice`, añade a quien revisará el encargo y prepara las tres cuotas del autor con `provision` en la cola. Para reproducir el ejemplo asigna 100 tokens en cada nivel.

Estas rutas se añaden a `/projects/{projectId}` y requieren afiliación vigente.

- `GET /office` devuelve el plano y el equipo. `GET /office.svg` muestra el dibujo. La primera consulta o encargo genera la oficina con una semilla aleatoria que se conserva al reiniciar. Cada proyecto tiene sus propios identificadores de oficina y agente.
- `POST /office` actualiza los campos indicados y conserva los demás, también al editar cada puesto. Solo puede hacerlo el manager del proyecto. Antes de confirmar el cambio se vuelve a consultar su rol, con un plazo de 250 ms para esta segunda comprobación. Por ejemplo, `{"name":"Estudio","theme":"sea","agents":[{"desk":3,"name":"Mar","look":2}]}`. Los temas son `sea`, `sun`, `grove` e `iris`. Los puestos se numeran desde 1 hasta la ocupación actual y los estilos del 0 al 7. Enviar `{"reset":true}` restaura los ajustes de aspecto y conserva el límite, las plazas y las identidades.
- Para un proyecto nuevo, `{"agentLimit":14,"agentTeams":["Web","Web","QA"]}` añade tres plazas a las cinco de partida. En posteriores altas envía la lista completa con los nombres nuevos al final. Para cambiar solo el límite, envía `{"agentLimit":16}`. Cada equipo admite un nombre de hasta 18 unidades UTF-16 tras normalizar y quitar los espacios de los extremos. La primera grafía determina el nombre del grupo.
- `POST /previews` con `{ threadId, summary, reviewerId }` prepara una vista privada en la sesión propietaria del hilo. Escribe el resumen por separado. Revisa su texto, el destino local, los recursos vacíos, la persona revisora y el límite de 60 tokens. Cada edición requiere una nueva vista previa.
- `POST /tasks` con `{ previewId, approved: true }` comparte esa versión en los siguientes 15 minutos. El equipo recibe el resumen aprobado. Los mensajes se quedan en el hilo. Repetir la aprobación recupera el encargo sin duplicar el gasto.
- `GET /tasks` lista los encargos compartidos. Usa el `correlationId` para consultar `GET /tasks/{correlationId}` y el canal de eventos de la sesión web.

El CEO delega en UX y la líder abre puestos de diseño y QA. La persona designada para revisar debe ser otro miembro del proyecto. Con POST bajo `/tasks/{correlationId}`, esa persona envía `{ "version": 1 }` a `/object` porque falta la prueba sin correo. El autor envía `{ "version": 2 }` a `/correct` para repetir QA. La persona revisora comprueba la evidencia y envía `{ "version": 3 }` a `/accept`. La entrega conserva las pruebas por agente y los 45 tokens de gasto simulado. Dar de baja a cualquiera de los participantes invalida el trabajo pendiente incluso si se le vuelve a dar acceso.

Cada etapa se confirma en una transacción. Si falta saldo o el historial y los justificantes difieren del informe, se rechaza la operación y la cola conserva su estado inicial. El ejecutor indica el identificador de su propio intento al llamar a `claim` para dejar intactos los demás pendientes. Esta simulación ejecuta cada intento en la petición HTTPS. Solo reanuda las etapas de este ejemplo.

## Probar la persistencia

Para `npm run check` y `npm test` necesitas Git, OpenSSL 3 y PostgreSQL 16 con sus herramientas de servidor y cliente en Linux o macOS. Ejecuta las pruebas con un usuario sin privilegios de root. Comprueba que `pg_config --bindir` apunta al directorio de los binarios de la versión 16. Si usas Homebrew, puedes seleccionarlo con `export PATH="$(brew --prefix postgresql@16)/bin:$PATH"`.

Con esas herramientas en el `PATH`, ejecuta `npm run check` para compilar TypeScript, comprobar el formato, ejecutar las pruebas con cobertura y repetir el ejemplo de consola. Si trabajas desde un ZIP, extráelo en una carpeta limpia y conserva `.gitignore` para que la comprobación de archivos pueda leer la lista de publicación.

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

El gestor puede abrir **Gestionar equipo y capacidad** en la planta elegida. Prueba a añadir cuatro personas a Diseño. El contador de esa planta pasa de 8 a 12 y otro perfil con acceso ve los puestos tras la actualización. Para incorporar más, aumenta primero el máximo. El plano completo se ajusta al guardar el límite. Por ejemplo, con 18 plazas habrá tres salas de reuniones y dos de descanso aunque todavía queden puestos libres. Las altas y el límite de cada planta se guardan en PostgreSQL. Repite `migrateFloors(pool)` al actualizar una instalación anterior. El panel comprueba los datos previos al guardar. Si otra sesión cambió la plantilla, revisa lo que aparece antes de volver a intentarlo.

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

En la política del motor, `agentLimit` fija el máximo de puestos de un plan. El valor predeterminado es 12. Si faltan plazas, el motor devuelve `AGENT_LIMIT` antes de reservar recursos. Las herramientas no ocupan puestos. Si integras el motor con un plano propio, proporciona el límite de esa oficina al crear la ejecución. Los planes se validan de forma independiente.

La persona creadora puede consultar la ocupación con `run.staffing(session).activeAgents`. RRHH ocupa una sola plaza mientras quede alguna gestión abierta, incluida una cancelación pendiente de confirmar. La última aceptación, cancelación confirmada o fallo definitivo libera la plaza. Cada gestión mantiene su propio coste, revisión e identificador en el historial. Para conservar la compatibilidad con los eventos se admiten hasta 100 identificadores por ejecución, contando los puestos iniciales y todas las gestiones. Reutilizar un recurso ya instalado evita una nueva gestión.

El [proyecto ficticio](examples/project.json) define miembros, permisos y modelos disponibles. El [plan de ejemplo](examples/plan.json) incluye el objetivo, el criterio de aceptación y el esfuerzo de cada puesto. Para cada encargo se elige la tarifa más baja que respeta el esfuerzo y la restricción local. El plan completo se rechaza si una tarea excede su autoridad o carece de modelo compatible.

## Ensayo privado por HTTPS

Puedes probar el servidor en un PC o servidor Linux o macOS con Node.js 22.18 o posterior, PostgreSQL 16 y OpenSSL 3. Ejecuta `npm ci --ignore-scripts` desde la carpeta del proyecto con una cuenta sin privilegios. El único ejecutor simula el alta móvil. La web no ofrece administración, acceso a la bóveda ni conexión a modelos.

### Preparar una máquina de prueba

Usa una terminal nueva sin variables `PG*` heredadas. Mantén las rutas fuera de la carpeta del proyecto. El ejemplo crea un clúster exclusivo. Solo acepta conexiones por un socket Unix en un directorio privado. Quien pueda acceder al socket puede identificarse como cualquier rol del clúster, por lo que debes reservar esa cuenta del sistema para el ensayo. La aplicación usa un rol de base sin privilegios de administración.

```sh
umask 077
export PATH="$(pg_config --bindir):$PATH"
export TRIAL="$(mktemp -d "$HOME/office-trial.XXXXXXXX")"
export PGHOST="$(mktemp -d /tmp/office-socket.XXXXXXXX)"
export PGPORT=5432 PGUSER=office_app PGDATABASE=office_trial
initdb -D "$TRIAL/data" -U cluster_owner -E UTF8 --no-locale --auth-host=reject --auth-local=trust
pg_ctl -D "$TRIAL/data" -o "-h '' -k $PGHOST" -l "$TRIAL/postgres.log" -w start
createuser -U cluster_owner --no-superuser --no-createdb --no-createrole office_app
createdb -U cluster_owner -O office_app office_trial
node examples/host.mjs init
```

Guarda las rutas de `TRIAL` y `PGHOST` para volver a usar la instalación. Tanto `init` como `serve` comprueban las migraciones. El alta inicial crea el espacio `ensayo`, a Inés (`ines`, manager) y Leo (`leo`, miembro), los proyectos `portal` y `web` y cuotas simuladas de 100 tokens por instalación, proyecto y persona. Repetir el arranque conserva el gasto y las bajas.

Reserva una base dedicada. Si se interrumpe el primer arranque y queda un esquema parcial, conserva la base para su revisión. Crea otra con `createdb -U cluster_owner -O office_app office_retry`, ejecuta `export PGDATABASE=office_retry` y repite `node examples/host.mjs init`. Una base con tablas ajenas o una instalación incompleta se rechaza.

El ensayo está dimensionado para dos personas. El arranque reserva una conexión para coordinar las migraciones y requiere al menos otra para aplicarlas. El proceso usa hasta diez conexiones a la vez. Espera como máximo tres segundos por conexión y diez por consulta. Si se agotan las conexiones o vence el plazo de verificación del rol, puede denegar una operación aunque el permiso sea válido.

### Entrar desde dos perfiles del navegador

El siguiente certificado autofirmado solo sirve para la prueba local. Para abrir la web, usa un certificado de confianza para el navegador con la IP elegida en el campo SAN. Puedes sustituir ambos archivos por los de tu autoridad privada. Comprueba el certificado sin desactivar la validación TLS.

```sh
export OFFICE_TLS_KEY="$TRIAL/tls.key" OFFICE_TLS_CERT="$TRIAL/tls.crt"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 \
  -subj /CN=localhost -addext subjectAltName=IP:127.0.0.1 \
  -keyout "$OFFICE_TLS_KEY" -out "$OFFICE_TLS_CERT"
node examples/host.mjs code ines "$TRIAL/ines.code"
node examples/host.mjs code leo "$TRIAL/leo.code"
node examples/host.mjs serve
```

El proceso anuncia `https://127.0.0.1:8443`. En otra terminal comprueba `curl --fail --cacert "$OFFICE_TLS_CERT" https://127.0.0.1:8443/health` con la ruta del certificado. Para escuchar en una red privada configura expresamente `OFFICE_HOST` con una IPv4 concreta de `10.0.0.0/8`, `172.16.0.0/12` o `192.168.0.0/16` y limita el acceso en el cortafuegos. El certificado debe cubrir esa IP. `OFFICE_PORT` admite otro puerto, incluido `0` para elegir uno libre. No publiques ni reenvíes el puerto.

Entrega a cada participante el contenido de su archivo por un canal privado. Abre la dirección anunciada en dos perfiles de navegador independientes y pega un código en cada uno. Los códigos duran cinco minutos y se consumen al entrar. Emitir otro para la misma persona sustituye al anterior. Usa un nombre de archivo nuevo y retira el anterior tras usarlo. Los archivos de código y claves privadas deben tener permisos `0600`.

Abre los planos de Portal y Web y vuelve a la entrada para cerrar sesión. En la entrada, **Abrir el editor** lleva a `/studio`. Si también ejecutas `office:floors` en la misma IP, usa otro perfil de navegador para el servidor privado. Los puertos comparten la cookie de sesión y al iniciar sesión en una demo se sustituye la de la otra. La cookie dura una hora. Reiniciar el servicio permite reanudar una sesión vigente. Consulta [las operaciones de proyecto](#probar-las-oficinas-por-proyecto) para compartir un encargo. Para repetir todo el recorrido con dos clientes HTTPS, incluida la recuperación, ejecuta `node --test tests/private-host.test.mjs` en un clúster temporal independiente.

### Parar, copiar y restaurar

Detén el proceso web con Ctrl+C o SIGTERM. Mantén PostgreSQL activo mientras haces la copia. Genera una clave binaria aleatoria de 32 bytes una sola vez y custódiala por separado. El ejemplo usa otro directorio privado. Guarda la clave fuera del equipo junto con su referencia y separada de las copias. Perderla impide restaurar los datos.

```sh
export OFFICE_BACKUP_KEY="$(mktemp -d "$HOME/office-key.XXXXXXXX")/archive.key"
openssl rand -out "$OFFICE_BACKUP_KEY" 32
node examples/host.mjs backup "$TRIAL/office.enc" &&
createdb -U cluster_owner -O office_app office_restored &&
PGDATABASE=office_restored node examples/host.mjs restore "$TRIAL/office.enc" &&
export PGDATABASE=office_restored &&
node examples/host.mjs code ines "$TRIAL/ines-restored.code" &&
node examples/host.mjs serve
```

La copia incluye el esquema `office` y sus datos. Usa AES-256-GCM y procesa en memoria hasta 32 MiB de SQL de `pg_dump`. No sobrescribe archivos. Restaura únicamente copias propias de un clúster de confianza, pues [PostgreSQL ejecuta el SQL de la copia](https://www.postgresql.org/docs/16/app-pgdump.html). El comando verifica la autenticidad antes de pasar el contenido a `psql`. En una [única transacción](https://www.postgresql.org/docs/16/app-psql.html) exige destino vacío, importa y revoca todas las sesiones, códigos y desafíos. Los hilos de las sesiones revocadas se conservan y no se abren con la sesión nueva.

Confirma que el código nuevo abre el plano guardado y que la cookie anterior ya no funciona. Ante un fallo, deja cerrado el servicio y conserva la base original. Para volver a ella usa la revisión anterior y `PGDATABASE=office_trial`. Para detener el clúster tras cerrar la web ejecuta `pg_ctl -D "$TRIAL/data" -m fast -w stop`. En el siguiente arranque repite solo `pg_ctl ... start` y `serve` con las mismas variables y un certificado vigente. Si el directorio temporal del socket desapareció, crea otro privado y actualiza `PGHOST`.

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
