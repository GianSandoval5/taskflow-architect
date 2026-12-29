# Despliegue propuesto en AWS

[Volver al proyecto](../README.md) · [Módulo Terraform](../infra/aws)

La entrega local funciona sin cuenta de AWS. El pipeline usa un proveedor simulado, sin credenciales de nube. Crear infraestructura real requeriría revisar el coste de Fargate, el balanceador, RDS, Amazon MQ, observabilidad y conectividad de salida.

## Topología de producción

```mermaid
flowchart TD
    User["Navegador"] -->|"HTTPS"| LB["ALB público y certificado ACM"]
    subgraph Apps["Subredes privadas · ECS Fargate"]
        Web["Nginx y React"] -->|"Service Connect"| API["NestJS"]
        API -->|"Reporte por HTTP"| Worker["Python"]
    end
    LB -->|"8080"| Web
    API -->|"TLS"| PG[("RDS PostgreSQL Multi-AZ")]
    Worker -->|"TLS"| PG
    API -->|"AMQPS"| MQ["Amazon MQ para RabbitMQ"]
    MQ --> Worker
    Apps -.-> Logs["CloudWatch Logs e Insights"]
    Secrets["Secrets Manager"] -.-> Apps
    ECR["Imágenes en ECR"] -.-> Apps
```

El módulo [main.tf](../infra/aws/main.tf) define el clúster ECS, el espacio de nombres de Service Connect, tres definiciones de tarea, tres servicios privados con dos réplicas por servicio, roles de ejecución por servicio y grupos de logs con 30 días de retención. Activa la reversión automática de un despliegue fallido. El grupo de destino del balanceador se asocia únicamente a la web.

**Alcance.** La red, el balanceador, los repositorios ECR, los secretos, RDS y Amazon MQ se consideran infraestructura previa. Terraform recibe sus referencias. Las pruebas verifican el plan del módulo y la separación de accesos. Quedan por comprobar la conectividad real, los permisos efectivos y las restauraciones en una cuenta AWS.

## Requisitos de la plataforma

1. **Red.** Crear una VPC con DNS, subredes públicas para el ALB y al menos dos subredes privadas en zonas distintas. Habilitar salida controlada por NAT o endpoints privados para ECR, S3, CloudWatch Logs y Secrets Manager. Las tareas no reciben IP pública.
2. **Entrada.** Asociar el dominio y el certificado ACM al ALB, redirigir HTTP a HTTPS y usar un grupo de destino `ip` en el puerto 8080. Mantener un tiempo de inactividad superior a los latidos SSE de 15 segundos. En producción, usar AWS WAF para controlar intentos por IP y ajustar el límite de Nginx al proxy de confianza para evitar agrupar clientes bajo la IP del ALB.
3. **Persistencia.** Crear PostgreSQL en RDS Multi-AZ con cifrado, copias automáticas, recuperación a un instante y protección contra eliminación. Mantener `public` y `analytics` en la misma base para `LISTEN/NOTIFY`. Usar conexiones directas para el listener. Instalar la CA de RDS en las imágenes y validar TLS en Prisma, node-postgres y psycopg antes de habilitar tráfico.
4. **Mensajería.** Usar un clúster privado de Amazon MQ para RabbitMQ con TLS y un host virtual dedicado. Separar los usuarios de publicación y consumo. Permitir la declaración de las colas `taskflow.events.v1` y `taskflow.events.v1.dead` y los permisos que exige el enrutamiento de mensajes rechazados. Mantener las políticas de eliminación y retención acordes a la recuperación. Ensayar la conmutación de nodos.
5. **Artefactos.** Construir las imágenes desde `api/`, `worker/` y `web/`, escanearlas en ECR y referenciarlas por digest inmutable para Linux x86-64. La web ya contiene los archivos de Vite. S3 sirve para el estado remoto versionado de Terraform y, si se requiere conservar reportes, para objetos privados con caducidad. El CSV actual se entrega directamente.
6. **Secretos.** Guardar en Secrets Manager dos URI PostgreSQL, dos URI AMQPS y una clave JWT aleatoria. Cada secreto contiene el valor de una variable. Los ARN se suministran en `secret_arns`. Con claves KMS personalizadas, otorgar `kms:Decrypt` únicamente sobre la clave correspondiente al rol que lo requiera. Rotar mediante nuevas revisiones y reemplazo controlado de tareas.

### Reglas de entrada entre grupos de seguridad

| Destino | Origen permitido | Puerto TCP |
| --- | --- | --- |
| ALB | Clientes HTTPS | 443 |
| Web | Grupo del ALB | 8080 |
| API | Grupo de la web | 3000 |
| Worker | Grupo de la API | 8000 |
| RDS | Grupos de API, worker y migración | 5432 |
| Amazon MQ | Grupos de API y worker | 5671 |

Restringir también las salidas según los flujos anteriores y los endpoints de plataforma. El tráfico HTTP interno presupone una red privada de confianza. Si se exige cifrado entre servicios, configurar TLS de Service Connect y una autoridad privada antes de lanzar el entorno.

## Identidad, despliegue y recuperación

Cada rol de ejecución puede descargar su propia imagen y escribir en su grupo de logs. El permiso `ecr:GetAuthorizationToken` usa `*` porque la autorización se solicita al registro. El acceso de lectura a secretos se limita a los ARN de cada componente. La web no recibe credenciales y la aplicación no necesita un rol para invocar APIs de AWS durante la ejecución.

1. Preparar el backend remoto cifrado, versionado y con bloqueo de estado. Inyectar las [variables de entrada](../infra/aws/variables.tf) desde el entorno de despliegue. No guardar valores sensibles en el repositorio.
2. Ejecutar las migraciones como tarea puntual con la imagen de API y `./node_modules/.bin/prisma migrate deploy`. Preparar el rol de analítica y la tabla de métricas antes de iniciar varias réplicas. Mantener la compatibilidad del esquema con la revisión anterior. El módulo desactiva las migraciones automáticas de la API.
3. Revisar el plan en un entorno de prueba con credenciales temporales mediante OIDC. Para el primer despliegue registrar primero el worker, luego la API y finalmente la web, o volver a desplegar los clientes para que Service Connect conozca todos los destinos. Comprobar el DNS interno y la recepción de eventos en más de una réplica.
4. Monitorizar latencia p95 y errores 5xx del ALB, conexiones de RDS, reinicios ECS, profundidad de la cola de errores y edad del registro más antiguo de `Outbox`. Las dos últimas señales requieren instrumentación o alarmas adicionales. Si se acumula trabajo, verificar conectividad y consumidores antes de aumentar réplicas.
5. Para revertir, restaurar los digests anteriores y validar la salud y el flujo de tareas. Para recuperar datos, restaurar RDS en una instancia aislada, comprobar el último punto consistente de la cola y reconciliar los estados antes de volver a abrir tráfico.

## Validación sin crear recursos

En una terminal en la raíz con Terraform 1.12.2 y acceso al registro de proveedores, ejecutar los siguientes comandos. El archivo de pruebas simula AWS y comprueba tres servicios privados, un único destino web y la distribución de secretos.

```bash
terraform -chdir=infra/aws fmt -check -recursive
terraform -chdir=infra/aws init -backend=false -input=false -lockfile=readonly
terraform -chdir=infra/aws validate
terraform -chdir=infra/aws test
```
