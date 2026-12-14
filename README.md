# The AI Office

**Versión 0.1.0 · Prueba de concepto (PoC)**

The AI Office es una oficina virtual en 3D para organizar el trabajo de equipos de agentes de IA. Partes de un encargo, ves quién se ocupa de cada tarea y decides si la entrega está lista o necesita cambios.

[Ver la release v0.1.0 en GitHub](https://github.com/Luzvader/TheAIOffice/releases/tag/v0.1.0) · [Descargar la PoC en ZIP](https://github.com/Luzvader/TheAIOffice/releases/download/v0.1.0/TheAIOffice-0.1.0-main-3b463e6.zip)

## Funciones principales

- **Organiza equipos y suboficinas** con una distribución diferente en cada planta. Al aumentar la capacidad, crecen las zonas de trabajo, reuniones y descanso.
- **Sigue un proyecto en la demo** desde un encargo editable. Consulta el reparto de tareas y el historial de decisiones, pruebas y correcciones.
- **Revisa las entregas de ejemplo** antes de aprobarlas. Compara versiones, pide cambios o descarga el resultado, como la página HTML de la agencia web.
- **Llama a RRHH desde la demo** cuando necesites ayuda. El agente espera en su despacho y solo ocupa una plaza durante la consulta.
- **Delega objetivos** en el tablero compartido, gestiona permisos por planta y acuerda cambios con la persona responsable.
- **Elige el rol del asistente** en cada consulta. El planificador local ofrece un plan de trabajo con Dirección, una ficha de entrega con Especialista o una lista de verificación con Auditoría.
- **Guarda la memoria de cada caso** en un cuaderno cifrado en tu navegador. Busca y adjunta solo las notas relevantes y descarga una copia para restaurarla en otro equipo.

La oficina y los ejemplos simulan el trabajo con reglas locales. Solo el asistente consulta un modelo cuando configuras un proveedor y confirmas el envío.

## Instalación

Necesitas npm y Node.js 24 o 22 (desde la versión 22.18). Si usas el ZIP, descomprímelo y ejecuta solo las dos últimas líneas desde la carpeta del proyecto.

```sh
git clone https://github.com/Luzvader/TheAIOffice.git
cd TheAIOffice
npm ci --ignore-scripts
npm run office
```

Abre [la oficina](http://127.0.0.1:4173/). Pulsa Ctrl+C en la terminal para detener el servidor.

## Configuración

En **Oficina → Plantas** ajusta el límite de agentes por planta (12 por defecto). En **Oficina → Diseño** personaliza el mobiliario. Para probar el tablero compartido, ejecuta `npm run office:floors` con PostgreSQL 16 y OpenSSL 3 en el PATH.

El asistente funciona sin claves ni consumo de tokens por defecto. Para conectarlo a un modelo, elige un comando.

| Proveedor                                                  | Comando                             |
| ---------------------------------------------------------- | ----------------------------------- |
| NVIDIA Nemotron                                            | `npm run poc -- --nvidia`           |
| Ollama (puerto 11434)                                      | `npm run poc -- --ollama NOMBRE`    |
| LM Studio (puerto 1234)                                    | `npm run poc -- --lm-studio NOMBRE` |
| Agente local compatible con Chat Completions (puerto 8080) | `npm run poc -- --agent NOMBRE`     |

Para NVIDIA, comprueba tu cuota en [NVIDIA Build](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b) e introduce la clave cuando la terminal la solicite. Para un modelo local, inicia antes su servidor y sustituye `NOMBRE` por el identificador del modelo.

Abre el enlace privado de la terminal, elige el **Destino** y revisa el envío antes de confirmarlo. En **Uso de tokens**, **Ahorro** evita repetir notas y limita la respuesta por rol. **Extractos** puede omitir párrafos de notas largas. **Completo** incluye todas las notas seleccionadas.

## Prueba de concepto (PoC)

La simulación guiada incluye siete casos con datos ficticios. Los agentes siguen un guion y se detienen para pedirte una decisión. Las alertas, operaciones de cartera y publicaciones web son simuladas. Si aún no la has iniciado, ejecuta `npm run poc`. Abre [Desarrollo](http://127.0.0.1:4174/#dev) y pulsa **Iniciar proyecto**. Prueba el alta de un huésped sin correo y comprueba cómo la CI bloquea el despliegue hasta que el formulario conserva el nombre.

También puedes probar [Sistemas](http://127.0.0.1:4174/#sysadmin), [SOC](http://127.0.0.1:4174/#soc), [Firma de inversión](http://127.0.0.1:4174/#finance), [Finanzas personales](http://127.0.0.1:4174/#personal), [Agencia web](http://127.0.0.1:4174/#web) y [Consultora TI](http://127.0.0.1:4174/#consulting).
