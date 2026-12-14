# The AI Office

The AI Office es una oficina virtual en 3D para organizar y supervisar equipos de agentes de IA. Su propósito es que puedas delegar un proyecto y conservar el control sobre quién hace cada tarea, qué información recibe y qué decisiones necesitan tu aprobación.

Hoy puedes explorar la oficina, organizar equipos y usar un tablero compartido. La ejecución autónoma de encargos con modelos de IA está prevista para una fase posterior. La [prueba de concepto (PoC)](#prueba-de-concepto-poc) muestra cómo se usarían esas funciones en seis ejemplos guiados, sin claves de API ni consumo de tokens.

[Ver la release v0.1.2 en GitHub](https://github.com/Luzvader/TheAIOffice/releases/tag/v0.1.2) · [Descargar la PoC en ZIP](https://github.com/Luzvader/TheAIOffice/releases/download/v0.1.2/TheAIOffice-0.1.2.zip)

El ZIP de **v0.1.2** incluye la oficina 3D y los seis recorridos. En Sistemas puedes ver cómo se forman equipos en paralelo y en Consultora TI cómo Desarrollo pasa de 12 a 18 agentes activos.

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

Desde la carpeta del proyecto, ejecuta `npm run poc` y abre [la PoC](http://127.0.0.1:4174/). Elige un caso, lee el encargo fijo y pulsa **Iniciar proyecto**. En Agencia web y Consultora TI, el recorrido se detiene para que realices una acción obligatoria. En **Tu decisión** puedes aceptar la acción indicada o elegir **Dejar en espera**. En Desarrollo se decide dos veces, primero sobre la corrección y después sobre el despliegue. **Guía independiente** muestra otro ejemplo del mismo equipo, separado del proyecto interactivo. El acta recoge únicamente las fases alcanzadas.

| Caso                                               | Función que demuestra                          | Qué puedes observar                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Desarrollo](http://127.0.0.1:4174/#dev)           | Control de calidad en CI/CD                    | La CEO encarga el alta de huéspedes al Team Leader, que delega el formulario y las pruebas en sus agentes. Un fallo bloquea la integración. Compara versiones, pide la corrección y autoriza el despliegue tras comprobarla.                                                                                                                                                       |
| [Sistemas](http://127.0.0.1:4174/#sysadmin)        | Creación dinámica de equipos                   | Tras validar la copia, Sistemas crea tres equipos con un Team Leader y dos agentes cada uno. BBDD actualiza el motor, Servidores aplica el parche de Windows Server y reinicia por turnos, y Logs vigila los eventos en paralelo. Un aviso de retraso en la réplica frena el cambio de nodo.                                                                                       |
| [SOC](http://127.0.0.1:4174/#soc)                  | Investigación y respuesta a incidentes         | Sigue una alerta del SIEM en TheHive. Los agentes contrastan datos del EDR y del firewall, solicitan autorización para aislar el equipo y verifican la limpieza y el bloqueo preventivo.                                                                                                                                                                                           |
| [Finanzas](http://127.0.0.1:4174/#finance)         | Reacción a eventos y auditoría                 | Detecta un apunte duplicado y observa cómo una señal del mercado activa una venta de acciones y una compra de bonos. Comprueba el saldo final.                                                                                                                                                                                                                                     |
| [Agencia web](http://127.0.0.1:4174/#web)          | Del encargo al soporte                         | Recibe el pedido de una tienda por WhatsApp y prepara el boceto. Llama a RRHH para que Clara asigne la habilidad de pagos. En el prototipo, pulsa **Probar pago** y luego **Reintentar pago**. Aprueba la tienda antes de registrar el dominio y desplegar por CI/CD. Resuelve una incidencia en el mismo chat y descarga la portada estática con el resultado del pago de prueba. |
| [Consultora TI](http://127.0.0.1:4174/#consulting) | Coordinación entre suboficinas                 | El CEO encarga un portal hotelero. Con los 12 puestos ocupados, amplía Desarrollo a 18 plazas y observa cómo seis refuerzos prueban las reservas simultáneas. Sigue la reserva tras el reinicio en Sistemas, revisa la alerta con el SOC y contrasta los costes con Finanzas antes de aceptar el piloto.                                                                           |

En **Consultora TI**, el ensayo de ampliación conserva tus ajustes. Con **Ampliar** puedes cambiar por separado los equipos y el límite de la sede y de cada suboficina. Los eventos avanzan con el recorrido. La PoC funciona en local. No modifica servidores, envía órdenes de inversión, compra dominios ni despliega aplicaciones.
