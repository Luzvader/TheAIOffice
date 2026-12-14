# The AI Office

**Versión 0.1.0 · Prueba de concepto (PoC)**

The AI Office es una oficina virtual en 3D para organizar el trabajo de equipos de agentes de IA. Partes de un encargo, ves quién se ocupa de cada tarea y decides si la entrega está lista o necesita cambios.

[Ver la release v0.1.0 en GitHub](https://github.com/Luzvader/TheAIOffice/releases/tag/v0.1.0) · [Descargar la PoC en ZIP](https://github.com/Luzvader/TheAIOffice/releases/download/v0.1.0/TheAIOffice-0.1.0-main-3b463e6.zip)

## Funciones principales

- **Organiza equipos y suboficinas** con una distribución diferente en cada planta. En la PoC, **Consultora TI → Ampliar** permite ajustar el límite de agentes de la sede y de cada suboficina. Al aumentar la capacidad, crecen las zonas de trabajo, reuniones y descanso.
- **Sigue un proyecto en la demo** desde un encargo de ejemplo fijo. Consulta el reparto de tareas y el historial de decisiones, pruebas y correcciones.
- **Revisa las entregas de ejemplo** antes de aprobarlas. Compara versiones, pide cambios o descarga el resultado, como la página HTML de la agencia web.
- **Llama a RRHH desde la demo** cuando necesites ayuda. El agente espera en su despacho y solo ocupa una plaza durante la consulta.
- **Delega objetivos** en el tablero compartido, gestiona permisos por planta y acuerda cambios con la persona responsable.
- **Descarga el acta** al terminar cada proyecto para conservar sus decisiones y resultados.

La simulación se ejecuta en tu navegador con reglas locales. No requiere claves de API ni consume tokens.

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

## Prueba de concepto (PoC)

La simulación guiada incluye seis casos con datos ficticios. Los agentes siguen un guion y se detienen para que decidas si continuar o dejar el proyecto en espera. Las alertas, operaciones de cartera y publicaciones web son simuladas. Si aún no la has iniciado, ejecuta `npm run poc`. Abre [Desarrollo](http://127.0.0.1:4174/#dev) y pulsa **Iniciar proyecto**. Prueba el alta de un huésped sin correo y comprueba cómo la CI bloquea el despliegue hasta que el formulario conserva el nombre.

También puedes probar [Sistemas](http://127.0.0.1:4174/#sysadmin), [SOC](http://127.0.0.1:4174/#soc), [Finanzas](http://127.0.0.1:4174/#finance), [Agencia web](http://127.0.0.1:4174/#web) y [Consultora TI](http://127.0.0.1:4174/#consulting).
