# Demostración y pruebas

[Volver al proyecto](../README.md) · [Decisiones de arquitectura](decisiones.md) · [Historial de CI](https://github.com/GianSandoval5/taskflow-architect/actions/workflows/ci.yml)

## Recorrido de cinco minutos

Arranca el proyecto con `docker compose up --build` en una terminal en la raíz. Conserva esa terminal para ver los logs. Abre otra en la misma carpeta para los comandos siguientes. Usa una cuenta de prueba nueva en [el tablero](http://localhost:8080).

### 1. Dos pestañas, una misma tarea

Crea una tarea con prioridad alta y abre otra pestaña con la misma sesión. En la segunda, abre **Editar** y deja el formulario sin guardar. En la primera, completa la tarea. Intenta guardar el formulario antiguo en la segunda.

El tablero recibe el cambio en vivo y el formulario obsoleto muestra una advertencia. En la pestaña de red se observa un `PATCH` con `If-Match` y una respuesta 412. La tarea conserva el estado completado.

### 2. Worker fuera de servicio

En un entorno local de prueba, detén únicamente el consumidor.

```bash
docker compose stop worker
```

Crea y completa una segunda tarea. El tablero sigue funcionando. El reporte muestra una opción para reintentar porque el servicio de informes está detenido. Tras unos segundos consulta la cola y vuelve a iniciar el worker.

```bash
docker compose exec broker rabbitmqctl list_queues name messages_ready messages_unacknowledged
docker compose start worker
docker compose logs --tail 20 worker
```

Cuando el worker esté disponible, vuelve a pedir el reporte. Debe haber dos tareas completadas aunque se hayan procesado varios mensajes. La fila del CSV contiene los mismos conteos. El momento de generación puede variar.

### 3. RabbitMQ fuera de servicio

Detén el broker y reabre una tarea desde el navegador.

```bash
docker compose stop broker
```

El dato operativo cambia inmediatamente. El informe aún puede mostrar la proyección previa. Comprueba que hay eventos pendientes de publicación y reactiva el broker.

```bash
docker compose exec db psql -U postgres -d taskflow -c 'SELECT count(*) FROM "Outbox"'
docker compose start broker
```

Espera la reconexión y actualiza el reporte. Debe mostrar una tarea pendiente y una completada. Repite la consulta SQL y comprueba que el conteo regresa a cero. Si no converge, inspecciona `docker compose logs --tail 50 api worker` y la cola de errores.

### 4. Propiedad de los datos

Abre una ventana privada y registra una cuenta distinta. La lista y el reporte deben estar vacíos. Desde Swagger con esa segunda sesión, intenta consultar el ID de una tarea de la primera cuenta. La respuesta esperada es 404. El identificador del dueño proviene del JWT.

## Pruebas reproducibles

La ruta más sencilla es [TaskFlow CI](../.github/workflows/ci.yml). Las siguientes pruebas manuales son opcionales. Cada bloque parte de la raíz en una terminal nueva.

**API con Node.js 22.** Esta cobertura corresponde a la lógica ejecutada por las pruebas unitarias de `TaskService`. El pipeline comprueba por separado la integración real.

```bash
cd api
npm ci
npm run generate
npm test
```

**Worker con Compose activo.** Ejecuta las pruebas unitarias y una prueba de integración que inserta y limpia una fila de prueba en el esquema de analítica.

```bash
docker compose exec -T worker sh -ec '
  export DATABASE_URL="postgresql://metrics_user:$(cat /run/taskflow/db)@db:5432/taskflow"
  TEST_POSTGRES=1 python -m unittest -v'
```

**HTTP con Python 3 y Compose activo.** El script crea dos cuentas locales de prueba con credenciales aleatorias y usa la biblioteca estándar. Con `TEST_RECOVERY=1` también detiene y vuelve a arrancar servicios. Reserva esa opción para entornos aislados.

```bash
python3 scripts/smoke.py
```

**Navegador con Node.js 22 y Compose activo.** Playwright usa Chromium y crea cuentas temporales de prueba.

```bash
cd web
npm ci
npx playwright install chromium --only-shell
npm test
```

Si elegiste otro puerto, establece `BASE_URL` con la URL completa antes de ejecutar los tests. Para las pruebas de recuperación mantén también `TASKFLOW_PORT` en la misma terminal.

## Operación local

| Síntoma | Comprobación | Acción |
| --- | --- | --- |
| El puerto está ocupado | Revisa el error de enlace de Nginx | Arranca con `TASKFLOW_PORT=8090` y usa ese puerto |
| El reporte aún no coincide | Observa los logs del consumidor y las colas | Espera el procesamiento y actualiza el reporte |
| Un mensaje llega a la cola de errores | Revisa `invalid_event` o `projection_failed` y el identificador de mensaje | Corrige la causa y revisa la versión antes de una reentrega manual |
| La sesión expiró | La API devuelve 401 | Ingresa otra vez. Los datos siguen en PostgreSQL |

Los volúmenes de claves deben conservarse junto a los datos. El borrado selectivo de claves puede impedir la autenticación de los servicios tras un reinicio. El script [setup.sh](../scripts/setup.sh) no cambia los permisos del sistema ni elimina volúmenes.
