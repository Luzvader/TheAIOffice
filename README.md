# The AI Office

The AI Office es una oficina virtual en 3D para organizar y supervisar equipos de agentes de IA. Su propósito es que puedas delegar un proyecto y conservar el control sobre quién hace cada tarea, qué información recibe y qué decisiones necesitan tu aprobación.

Hoy puedes explorar la oficina, organizar equipos y usar un tablero compartido. La ejecución autónoma de encargos con modelos de IA está prevista para una fase posterior. La [prueba de concepto (PoC)](#prueba-de-concepto-poc) muestra cómo se usarían esas funciones en seis ejemplos guiados, con datos ficticios y sin claves de API ni consumo de tokens.

[Ver la release v0.1.0 en GitHub](https://github.com/Luzvader/TheAIOffice/releases/tag/v0.1.0) · [Descargar la PoC en ZIP](https://github.com/Luzvader/TheAIOffice/releases/download/v0.1.0/TheAIOffice-0.1.0-main-3b463e6.zip)

El ZIP de **v0.1.0** conserva la primera PoC publicada. Para probar los seis recorridos descritos aquí, usa la versión actual de la rama `main`.

## Funciones disponibles

- **Oficina 3D.** Explora las plantas, consulta el plano y localiza a cada agente. Al aumentar el límite de una oficina, crecen las zonas de trabajo, reuniones y descanso. En Agencia web, Clara ocupa una plaza solo mientras atiende la llamada a RRHH.
- **Seguimiento de proyectos.** La PoC muestra quién interviene en cada paso, qué entrega y qué necesita del siguiente agente. Puedes comparar versiones, consultar el historial y descargar un acta con las decisiones tomadas.
- **Trabajo compartido.** El tablero permite delegar objetivos, gestionar permisos por planta y revisar cambios con la persona responsable. Se inicia por separado y requiere PostgreSQL.

## Funciones planificadas

El objetivo es que los equipos puedan ejecutar encargos reales con modelos locales o por API, compartir una memoria de proyecto y controlar el consumo de tokens por tarea. También se prevé que los agentes puedan mantener una guardia activa, reaccionar a eventos externos y solicitar autorización antes de intervenir en otros sistemas.

## Instalación

Necesitas npm y Node.js 24 o 22 (desde la versión 22.18). Si usas el ZIP publicado, descomprímelo y ejecuta solo las dos últimas líneas desde la carpeta del proyecto.

```sh
git clone https://github.com/Luzvader/TheAIOffice.git
cd TheAIOffice
npm ci --ignore-scripts
npm run office
```

Abre [la oficina](http://127.0.0.1:4173/). Pulsa Ctrl+C en la terminal para detener el servidor.

## Configuración

En **Oficina → Plantas** ajusta el límite de agentes por planta (12 por defecto). En **Oficina → Diseño** personaliza el mobiliario. Para probar el tablero compartido, ejecuta `npm run office:floors` con PostgreSQL 16 y OpenSSL 3 en el PATH.

## Prueba de concepto (PoC)

Desde la carpeta del proyecto, ejecuta `npm run poc` y abre [la simulación](http://127.0.0.1:4174/). Elige un caso, lee el encargo fijo y pulsa **Iniciar proyecto**. En la pausa de decisión puedes aprobar el paso propuesto o elegir **Dejar en espera**. El acta recoge únicamente las fases alcanzadas.

| Caso                                               | Función que demuestra                          | Qué puedes observar                                                                                                                                                                                                                                |
| -------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Desarrollo](http://127.0.0.1:4174/#dev)           | Control de calidad en CI/CD                    | Prueba el alta de un huésped sin correo. Un fallo bloquea el despliegue de la aplicación de reservas. Compara el formulario original con la corrección.                                                                                            |
| [Sistemas](http://127.0.0.1:4174/#sysadmin)        | Mantenimiento por turnos y vigilancia continua | Sigue la actualización de dos servidores de bases de datos, el parche de Windows Server y los reinicios. Un aviso en el registro de eventos retrasa el cambio de nodo.                                                                             |
| [SOC](http://127.0.0.1:4174/#soc)                  | Investigación y respuesta a incidentes         | Sigue una alerta del SIEM en TheHive. Los agentes contrastan datos del EDR y del firewall, solicitan autorización para aislar el equipo y verifican la limpieza y el bloqueo preventivo.                                                           |
| [Finanzas](http://127.0.0.1:4174/#finance)         | Reacción a eventos y auditoría                 | Detecta un apunte duplicado y observa cómo una señal del mercado activa una venta de acciones y una compra de bonos. Comprueba el saldo final.                                                                                                     |
| [Agencia web](http://127.0.0.1:4174/#web)          | Crear una habilidad con RRHH                   | El cliente pide una tienda por WhatsApp. Tras aprobar el diseño, falta integrar la pasarela de pagos. Llama a Clara para que cree la habilidad y la asigne a Desarrollo web. Sigue el pago de prueba, el despliegue y el soporte en el mismo hilo. |
| [Consultora TI](http://127.0.0.1:4174/#consulting) | Coordinación entre suboficinas                 | El CEO encarga un portal hotelero a Desarrollo, Sistemas, SOC y Finanzas. Sigue una reserva entre plantas y revisa el coste conjunto. Usa **Ampliar** para ajustar por separado los equipos y el límite de agentes de cada planta.                 |

Solo **Consultora TI** ofrece los ajustes de plantilla en la PoC. Los eventos avanzan con el recorrido. La demo simula las operaciones sobre servidores, las órdenes de inversión, las compras de dominios y los despliegues.
