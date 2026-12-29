# Decisiones de arquitectura

[Volver al proyecto](../README.md) · [Demostración](demo.md)

## ADR 01 · Separar el cambio de estado de la persistencia

**Problema.** Repetir la operación de completar una tarea podría alterar el tiempo de resolución. Dos clientes también pueden guardar valores distintos sobre el mismo registro.

**Decisión.** [TaskService](../api/src/tasks/task.service.ts) fija la fecha al entrar en `DONE`, la conserva en actualizaciones sucesivas y la borra al reabrir. El controlador valida el formato. El repositorio ejecuta la escritura condicionada al identificador, al propietario y a la versión. El cambio de versión y el evento son atómicos.

**Principios SOLID aplicados.** El controlador, el caso de uso y el adaptador tienen responsabilidades separadas. El servicio depende de `TaskRepository`. Nest vincula ese contrato con `PrismaTaskRepository` en [la composición de la API](../api/src/main.ts). La interfaz se limita a las operaciones de las tareas y excluye autenticación y analítica. Un adaptador nuevo debe respetar el aislamiento por propietario y la escritura atómica. Las pruebas unitarias ejercitan la lógica sin conexiones externas.

**Coste.** La edición realiza una lectura antes de la escritura. Esa lectura permite evaluar el estado anterior. La condición de versión en la base evita que se pierda una modificación concurrente.

## ADR 02 · Confirmar antes de retirar un evento

**Problema.** Si un proceso guarda una tarea y falla antes de publicarla, el reporte podría quedar incompleto de forma permanente.

**Decisión.** [El adaptador](../api/src/tasks/prisma.repository.ts) guarda el evento en `Outbox` dentro de la transacción de negocio. [El publicador](../api/src/events/publisher.ts) lee lotes de hasta 50, envía mensajes persistentes a `taskflow.events.v1` y los retira de la tabla tras la confirmación del broker. Cuando hay un fallo, vuelve a intentarlo a los tres segundos.

```mermaid
sequenceDiagram
    participant A as API
    participant D as PostgreSQL
    participant Q as RabbitMQ
    participant W as Worker
    A->>D: Confirmar tarea y evento
    D-->>A: Transacción guardada
    A->>Q: Publicar evento persistente
    Q-->>A: Confirmar publicación
    A->>D: Retirar evento de outbox
    Q->>W: Entregar versión de tarea
    W->>D: Aplicar si la versión es mayor
    D-->>W: Confirmar proyección
    W-->>Q: Confirmar consumo
```

**Coste.** La garantía es de entrega al menos una vez en el flujo normal. Tras una caída entre confirmación y borrado, o con varios publicadores, el mismo mensaje puede volver a circular. A mayor escala repartiría los lotes con una reserva temporal y `SKIP LOCKED` para reducir publicaciones repetidas. Evitaría mantener bloqueos mientras se espera a la red.

## ADR 03 · Proyectar el estado por versión

Cada mensaje lleva `taskId`, `ownerId`, `version`, `status`, `action`, `createdAt` y `completedAt`. El título y la descripción permanecen en la API. El worker aplica un `UPSERT` condicionado a una versión superior. Puede llegar la finalización antes de la creación porque cada evento contiene la información necesaria para reconstruir la métrica.

La eliminación produce una versión adicional con `deleted=true` en la proyección. Esa fila mínima impide que un evento antiguo reviva la tarea. Se conserva indefinidamente en esta versión. Una política futura de limpieza tendría que considerar el plazo máximo de reentrega.

Los mensajes inválidos van a `taskflow.events.v1.dead`. Ante un error de persistencia se hacen tres intentos, separados por esperas de uno y dos segundos. Agotados los intentos, el mensaje pasa a la misma cola para revisión. Una pérdida de conexión antes del ACK permite a RabbitMQ volver a entregarlo. [Prueba de versiones y borrado](../worker/test_projection.py).

## ADR 04 · Notificar después del commit

El worker ejecuta `pg_notify` dentro de la transacción que guarda la proyección. PostgreSQL entrega el aviso al confirmar. Cada API mantiene un listener, filtra por el propietario del JWT y emite un evento SSE. La interfaz refresca la lista con la API, que sigue siendo la fuente de verdad.

Esta comunicación es unidireccional. SSE ofrece reconexión del navegador y permite reutilizar la cookie del mismo origen. Los avisos son transitorios. La interfaz vuelve a consultar al abrir el flujo o recuperar el foco. La cola del procesamiento sí es durable.

## ADR 05 · Un origen y dos niveles de disponibilidad

La sesión se firma con HS256. La contraseña se deriva con scrypt y una sal aleatoria por cuenta. La cookie usa `HttpOnly`, `SameSite=Strict` y `Secure` cuando se configura HTTPS. El cierre borra la cookie. Un token previamente copiado sigue siendo válido hasta vencer.

Nginx expone un único origen. La API comprueba el origen de las escrituras del navegador, las rutas de informes derivan el usuario de la sesión y el worker se mantiene en la red interna. Existe confianza entre servicios internos. Para un entorno compartido conviene añadir autenticación entre servicios y proteger el acceso a la red del worker.

La disponibilidad de la API depende de PostgreSQL. La del worker incluye su conexión con RabbitMQ. Esta separación permite editar durante una interrupción de analítica. La consulta HTTP del reporte tiene un límite de cuatro segundos y devuelve 503 si el worker está inaccesible. Si falla únicamente RabbitMQ, el worker conserva la última proyección para consultas.
