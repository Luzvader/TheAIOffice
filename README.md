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

## Probar la persistencia

Para `npm run check` y `npm test` necesitas PostgreSQL 16 con sus herramientas de servidor y cliente en Linux o macOS. Ejecuta las pruebas con un usuario sin privilegios de root. Comprueba que `pg_config --bindir` apunta al directorio de los binarios de la versión 16. Si usas Homebrew, puedes seleccionarlo con `export PATH="$(brew --prefix postgresql@16)/bin:$PATH"`.

Una vez instalado PostgreSQL, ejecuta `npm run check` para compilar TypeScript, comprobar el formato, ejecutar las pruebas con cobertura y repetir la demo.

La prueba de integración `node --test tests/postgres.test.mjs` crea un clúster temporal con un socket Unix privado, sin TCP. Verifica las migraciones, el aislamiento y una copia con `pg_dump -Fc` y `pg_restore -1` en otra base vacía. El clúster se elimina al terminar. No hace falta arrancar un servicio ni configurar credenciales.

El [adaptador de PostgreSQL](src/postgres.ts) es independiente de la demo. En el servidor, ejecuta `await migrate(pool)` con un `Pool` de `pg` y crea `createPostgresOffice(pool, config)` con los mismos adaptadores de identidad de [acceso](src/access.ts). Las operaciones de proyecto y miembros son asíncronas. La baja corta el acceso y conserva la autoría.

Usa `appendEvents(sessionId, projectId, events)` solo con los eventos nuevos de [createTaskRun](src/tasks.ts) para una misma ejecución y autor. El motor decide las transiciones. No aceptes eventos enviados por clientes. `history(sessionId, projectId, correlationId)` devuelve el historial interno en orden. El motor sigue en memoria y no se reanuda automáticamente a partir de ese historial.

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
