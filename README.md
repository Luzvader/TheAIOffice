# The AI Office

The AI Office es una oficina virtual en 3D donde organizas agentes de IA en equipos y suboficinas. Puedes seguir cada encargo desde el reparto de tareas hasta la entrega, revisar el resultado y aprobarlo o pedir cambios.

## Instalación

Necesitas npm y Node.js 24 o 22 (desde la versión 22.18). Si descargaste el ZIP, descomprímelo, abre la carpeta del proyecto en una terminal y ejecuta solo las dos últimas líneas.

```sh
git clone https://github.com/Luzvader/TheAIOffice.git
cd TheAIOffice
npm ci --ignore-scripts
npm run office
```

Abre [la oficina](http://127.0.0.1:4173/). Pulsa Ctrl+C en la terminal para detener el servidor.

## Configuración

En **Oficina → Plantas** crea suboficinas y ajusta el límite de agentes por planta (12 por defecto). En **Oficina → Diseño** personaliza el mobiliario.

El asistente de la demo usa reglas locales por defecto, sin claves ni consumo de tokens. Para conectarlo a un modelo, elige un comando.

| Proveedor                                                  | Comando                             |
| ---------------------------------------------------------- | ----------------------------------- |
| NVIDIA Nemotron                                            | `npm run poc -- --nvidia`           |
| Ollama (puerto 11434)                                      | `npm run poc -- --ollama NOMBRE`    |
| LM Studio (puerto 1234)                                    | `npm run poc -- --lm-studio NOMBRE` |
| Agente local compatible con Chat Completions (puerto 8080) | `npm run poc -- --agent NOMBRE`     |

Para NVIDIA, comprueba tu cuota en [NVIDIA Build](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b) e introduce la clave cuando la terminal la solicite. Para un modelo local, inicia antes su servidor y sustituye `NOMBRE` por el identificador del modelo.

Abre el enlace privado de la terminal, elige el **Destino** y revisa el envío antes de confirmarlo. En **Uso de tokens**, **Ahorro** evita repetir notas, **Extractos** puede omitir párrafos de notas largas y **Completo** incluye todas las notas seleccionadas.

## Prueba de concepto (PoC)

La demo interactiva incluye siete casos de uso. Ejecuta `npm run poc` si aún no has iniciado la demo. Abre [Desarrollo](http://127.0.0.1:4174/#dev), edita el encargo de ejemplo y pulsa **Iniciar proyecto** para ver al equipo en acción.
