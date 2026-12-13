# TheAIOffice

Una oficina virtual 3D de agentes para personas y equipos. La idea es poder instalarla en un PC o servidor propio, hablar en privado con un CEO y compartir encargos concretos con un equipo de especialistas.

**Estado actual · Simulación local de la asignación de trabajo.** Funciona desde la terminal con datos ficticios. Aún no incluye interfaz 3D, servidor web, autenticación real, almacenamiento persistente ni proveedores de IA.

## Probar la oficina

Con Git, Node.js 22.18 o posterior de la rama 22, o Node.js 24, y npm, ejecuta desde la raíz del clon

```sh
npm ci --ignore-scripts
npm run demo
npm run check
```

La demo no necesita cuentas, claves de API ni acceso a modelos. El último comando compila TypeScript, comprueba el formato, ejecuta las pruebas con cobertura y repite la demo.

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

- El plan solo admite encargos para compartir. Todo texto escrito en sus objetivos o criterios se considera compartido. La vista de la oficina recibe únicamente puesto, rol y estado.
- Las pruebas de claves de API emplean valores aleatorios efímeros y cifrado autenticado AES-256-GCM. Un usuario ordinario solo ve sus propias claves. El acceso global requiere administración de la instalación, permiso explícito o prueba de la clave de recuperación. Revelar un valor requiere además una sesión reautenticada.
- La recuperación de este ejemplo autoriza el acceso mientras el servicio conserva su clave de cifrado. No permite reconstruir una clave de cifrado perdida. Las pruebas simulan la identidad del usuario.

**Usa únicamente datos ficticios.** No guardes credenciales ni datos de clientes en los ejemplos, el código, los registros o Git.

[Licencia MIT](LICENSE)
