# TaskFlow Architect

[![TaskFlow CI](https://github.com/GianSandoval5/taskflow-architect/actions/workflows/ci.yml/badge.svg)](https://github.com/GianSandoval5/taskflow-architect/actions/workflows/ci.yml)

Un tablero personal de tareas con reportes y avisos en tiempo real. **Si el procesador de métricas deja de responder, el usuario puede seguir trabajando.** Al recuperarse, el procesador incorpora los cambios pendientes sin contar dos veces la misma tarea.

[Demostración y pruebas](docs/demo.md) · [Decisiones de arquitectura](docs/decisiones.md) · [Despliegue en AWS](docs/aws.md) · [Terraform](infra/aws)

## Inicio rápido

Necesitas Docker con Compose v2, acceso a los registros de imágenes y el puerto 8080 libre.

### Primera ejecución

Abre una terminal en la raíz del repositorio y ejecuta el siguiente comando.

```bash
docker compose up --build
```

1. Abre [TaskFlow](http://localhost:8080) y elige **Crear cuenta**. Usa un correo de prueba y una contraseña de 10 a 128 caracteres.
2. Crea dos tareas. Pasa una a **En curso** y completa la otra.
3. Abre **Reporte**. Verás una tarea sin completar, una completada y un avance del 50 %. Espera unos segundos y pulsa **Actualizar** si aún se están procesando los eventos.
4. Descarga el CSV. Reabre la tarea completada y comprueba que el promedio vuelve a **Sin datos**.

También puedes explorar la [API con Swagger](http://localhost:8080/api/docs) o consultar [el estado de la API](http://localhost:8080/api/health). Usa el mismo nombre de host para compartir la sesión.

El primer arranque genera las claves en volúmenes locales, crea los roles de PostgreSQL y aplica las migraciones. El contenedor `init` termina con código 0. No necesitas instalar Node.js, Python ni configurar un archivo `.env`.

Desde otra terminal en la raíz, `docker compose ps` muestra el estado y `docker compose down` detiene el entorno conservando datos y claves. Para cambiar de puerto usa `TASKFLOW_PORT=8090 docker compose up --build` en Bash.

### Volver a iniciar sin reconstruir las imágenes

Si ya ejecutaste el proyecto y conservas las imágenes locales, puedes volver a levantar los servicios en segundo plano desde una terminal en la raíz del repositorio.

```bash
docker compose up -d --no-build
```

La opción `-d` deja la terminal libre y `--no-build` reutiliza las imágenes existentes. Si cambiaste el código o las dependencias, usa `docker compose up --build` para incorporar los cambios.

## Arquitectura

```mermaid
flowchart TD
    U["Navegador"] -->|HTTP| C["C · React y Nginx"]
    C -->|REST| A["A · API NestJS"]
    A -->|"Tareas y outbox"| D[("PostgreSQL · public")]
    A -->|"Eventos confirmados"| Q["RabbitMQ"]
    Q --> B["B · Python y FastAPI"]
    A -->|"Pedir reporte"| B
    B --> M[("PostgreSQL · analytics")]
    M -.->|"Aviso tras el commit"| A
    A -.->|"SSE vía Nginx"| U
    Q -.->|"Mensajes rechazados"| X["Cola de errores"]
```

| Servicio | Responsabilidad | Dónde empezar |
| --- | --- | --- |
| A • API | Autenticar, validar, controlar la propiedad de las tareas y publicar los cambios | [TaskService](api/src/tasks/task.service.ts) y [repositorio Prisma](api/src/tasks/prisma.repository.ts) |
| B • Worker | Aplicar eventos por versión, calcular el promedio y servir JSON o CSV a la API | [Consumidor](worker/consumer.py) y [proyección](worker/projection.py) |
| C • Web | Gestionar sesión, búsqueda, filtros, prioridades, edición, errores y descarga | [Tablero](web/src/workspace.tsx) y [cliente HTTP](web/src/api.ts) |

Los dos esquemas viven en una instancia PostgreSQL con roles distintos. Solo Nginx publica un puerto en la interfaz local. El navegador consulta la API y mantiene una conexión SSE para recibir cambios mientras la aplicación está abierta.

### Por qué esta estructura

- **Repository e inyección de dependencias.** El servicio de tareas recibe una interfaz de persistencia. Las pruebas de reglas de negocio sustituyen Prisma por una implementación en memoria.
- **Transactional Outbox.** El cambio y su evento se confirman en la misma transacción. Si RabbitMQ está caído, PostgreSQL conserva el trabajo pendiente.
- **Consumidor idempotente.** Cada evento incluye el estado y la versión de la tarea. Solo una versión mayor modifica las métricas. Se conservan las marcas de eliminación para descartar entregas tardías.
- **HTTP para consultas y RabbitMQ para cambios.** El reporte se solicita bajo demanda y usa la última proyección disponible. El CRUD puede continuar mientras se recupera el servicio de analítica.

## Contrato HTTP

El registro y el inicio de sesión entregan un JWT en una cookie `HttpOnly` con duración de una hora. Para usar Swagger, ejecuta primero `POST /api/auth/register` o `POST /api/auth/login`. Los cuerpos de escritura son JSON. El servidor toma la identidad del JWT y rechaza campos inesperados.

| Método y ruta | Resultado |
| --- | --- |
| `POST /api/auth/register` · `POST /api/auth/login` | Inicia sesión con `email` y `password` |
| `GET /api/auth/me` · `POST /api/auth/logout` | Consulta la sesión o elimina la cookie. Envía `{}` al salir |
| `GET /api/tasks` · `GET /api/tasks/{id}` | Lista personal o detalle |
| `POST /api/tasks` | Requiere `title`. Admite `description` y `priority` |
| `PATCH /api/tasks/{id}` | Modifica campos o cambia `status` entre `PENDING`, `IN_PROGRESS` y `DONE` |
| `DELETE /api/tasks/{id}` | Elimina la tarea y devuelve 204 |
| `GET /api/reports` · `GET /api/reports.csv` | Métricas del usuario en JSON o CSV |
| `GET /api/events` | Flujo SSE autenticado con latido cada 15 segundos |

Para editar y eliminar, la web envía la versión recibida mediante `If-Match`, por ejemplo `"2"`. La API devuelve 412 si el formulario quedó obsoleto, 409 si pierde una carrera de escritura y 404 si la tarea no existe o pertenece a otra cuenta.

**Cómo interpretar el reporte.** `pending` suma las tareas pendientes y en curso. `completed` cuenta las terminadas. `averageSeconds` mide desde la creación hasta la última finalización de cada tarea actualmente completada. Si no quedan tareas completadas vale `null`. Las eliminadas quedan fuera de todos los cálculos.

## Calidad y operación

[GitHub Actions](.github/workflows/ci.yml) compila la API, mide la cobertura del servicio de tareas, levanta Compose desde cero, prueba los roles y eventos con PostgreSQL, interrumpe el worker y RabbitMQ por separado, recorre la interfaz con Chromium y valida Terraform con un proveedor simulado. La [guía de pruebas](docs/demo.md) explica cómo repetir las verificaciones.

En Linux, [setup.sh](scripts/setup.sh) comprueba la configuración, arranca en segundo plano y espera a que la API y el consumidor estén disponibles. [Nginx](web/default.conf) reenvía las solicitudes, limita los intentos de acceso y evita el almacenamiento intermedio del flujo SSE.

## Qué mejoraría con una semana más

| Prioridad | Cambio | Cómo comprobarlo |
| --- | --- | --- |
| 1 | Automatizar la conciliación de métricas y la reentrega controlada de la cola de errores | Inyectar un evento fallido, corregirlo y comprobar la convergencia sin duplicados |
| 2 | Paginar por cursor y limitar el trabajo simultáneo de los publicadores | Medir latencia p95, edad de la outbox y rendimiento con 10 000 tareas y dos réplicas |
| 3 | Añadir revocación de sesiones, rotación de claves y trazas correlacionadas | Invalidar una sesión activa y seguir un cambio desde HTTP hasta la proyección |
| 4 | Ensayar un despliegue de prueba en AWS y una restauración | Medir recuperación y verificar que la aplicación puede volver a la versión anterior |

## Autor y redes sociales

**Gian Sandoval**

[LinkedIn](https://linkedin.com/in/giansandoval) · [GitHub](https://github.com/GianSandoval5) · [Portafolio](https://giansandoval.com)
