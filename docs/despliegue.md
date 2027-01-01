# Despliegue

[← Volver al README](../README.md)

## Publicación de las rutas de Vue

En Dokploy usa el archivo Compose incluido. Docker instala las dependencias con `npm ci`,
compila la interfaz y la API y ejecuta Nest en el puerto interno 3000. Se incluye PostgreSQL 17.
No hace falta instalar Node, Vite ni Nginx en el servidor si ya tienes Dokploy y Docker.

1. Antes de actualizar, respalda la base de datos. El arranque aplica una migración
   que registra cambios por usuario en PostgreSQL. Mantén el volumen existente.
2. Publica en la raíz de un dominio o subdominio. Configura la ruta `/` sin quitar prefijos,
   el servicio `api`, el puerto de contenedor `3000` y HTTPS. Conserva la ruta y la consulta
   completas. El proxy debe enviar también `/api`, `/auth` y los archivos estáticos a Nest.
3. En producción con Dokploy expón solo el proxy por 80/443. Mantén 3000 y 5432 en redes
   internas. No redirijas los errores de la API a la página de Vue.
4. Verifica el despliegue sin cookies. Estas peticiones deben devolver, en orden,
   200 con JSON, 200 con HTML y 401 con JSON.

```bash
base=https://finanzas.ejemplo.com
curl -i "$base/health"
curl -I "$base/movimientos?currency=GTQ"
curl -i "$base/api/transactions"
```

Abre una cuenta, recarga su URL y verifica que la vista se mantiene. Para actualizar
una PWA anterior, sincroniza la cola y cierra todas sus pestañas antes de volver a abrirla.
No borres el almacenamiento si tienes datos pendientes. Las rutas pueden incluir filtros
en la consulta. Configura el proxy para omitir la consulta en los registros de acceso.

Referencias de [Vue Router](https://router.vuejs.org/guide/essentials/history-mode.html)
y [dominios de Dokploy](https://docs.dokploy.com/docs/core/domains/others).

## Docker Swarm

```bash
docker swarm init                                        # solo la primera vez
./deploy/deploy.sh                                       # http://servidor:3000
DOMAIN=finanzas.ejemplo.com ./deploy/deploy.sh           # HTTPS automático
```

Abre la web y completa la configuración inicial descrita en [Primer acceso y usuarios](#primer-acceso-y-usuarios).

> En producción usa HTTPS. Sin DOMAIN necesitas un proxy HTTPS delante del puerto publicado.
> La cookie Secure no funciona por HTTP en una dirección remota.

Con varios nodos usa un registro: `IMAGE=registro.ejemplo.com/finanzas:1.0 ./deploy/deploy.sh`.
La base de datos queda fijada al nodo con la etiqueta `finanzas.db=true`.
Para actualizar, vuelve a ejecutar el mismo comando (con el mismo `DOMAIN` y demás variables).

Variables configurables: `DB_HOST` (por defecto `db`), `DB_PORT` (`5432`), `DB_NAME` (`finanzas`),
`DB_USER` (`finanzas`), `DEFAULT_CURRENCY` y
`PUBLISH_PORT`. En los despliegues incluidos, `DB_NAME`, `DB_USER` y `DB_PORT` también configuran
el contenedor PostgreSQL. `DB_PASSWORD` se gestiona como secreto en Swarm.
PostgreSQL solo aplica `DB_NAME` y `DB_USER` al inicializar un volumen vacío; para cambiar esos
valores en una instalación existente, hay que migrar la base y sus credenciales dentro de PostgreSQL.

Copia [`.env.example`](../.env.example) a `.env` para tener la lista de variables a mano. Docker Compose carga `.env` automáticamente; `deploy.sh` no: con Swarm exporta las variables antes. Antes de usarlo, cambia la contraseña de ejemplo. No definas `DB_HOST=localhost` con Compose: dentro del contenedor debe ser el nombre del servicio.

## Dokploy

Sube el proyecto a un repositorio Git (privado) y crea en Dokploy un servicio **Compose**.

| | Docker Compose (un servidor) | Stack (Swarm) |
|---|---|---|
| Compose Path | `./docker-compose.dokploy.yml` | `./stack.dokploy.yml` |
| Imagen | la construye Dokploy | publícala antes en un registro |
| Variables | `DB_PASSWORD` | las mismas y `IMAGE` |

En Dokploy también puedes definir `DB_HOST` (por defecto `finanzas-db`), `DB_PORT` (`5432`),
`DB_NAME` (`finanzas`), `DB_USER` (`finanzas`) y `DEFAULT_CURRENCY`. En ambos modos,
`DB_NAME`, `DB_USER` y `DB_PORT` se aplican al servicio PostgreSQL incluido. Si conectas una base
externa, define `DB_HOST` y los parámetros `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` para esa base.

1. En *Environment* define las variables. Usa una contraseña larga (`openssl rand -hex 24`).
2. En *Domains* añade tu dominio: servicio `api`, puerto `3000`, HTTPS con Let's Encrypt.
3. Pulsa *Deploy*.

Para Stack: `docker build -t ghcr.io/USUARIO/finanzas:1.0 . && docker push ghcr.io/USUARIO/finanzas:1.0`,
registra las credenciales en Dokploy si la imagen es privada y marca el nodo de la base:
`docker node update --label-add finanzas.db=true NODO`.

No uses `deploy/deploy.sh` ni `deploy/backup.sh` con Dokploy. Cambiar `DB_PASSWORD` después del
primer despliegue no cambia la contraseña ya guardada en PostgreSQL. Respaldo manual:

```bash
docker exec $(docker ps -qf name=finanzas-db | head -n1) pg_dump -U finanzas finanzas | gzip > finanzas.sql.gz
```

## Primer acceso y usuarios

Con la tabla de usuarios vacía, abre la web y elige el nombre y la contraseña del administrador.
En producción copia el código de activación de los logs del servicio API: en Dokploy, desde su panel;
en Swarm, con `docker service logs finanzas_api`.
Caduca en una hora. Si vence, reinicia la API y usa el código nuevo.
En desarrollo local no se pide código. Mantén ese entorno fuera de redes públicas.

DB_USER sigue siendo la cuenta técnica de PostgreSQL. Usa un rol dedicado para esta base.

En **Mi perfil → Usuarios** el administrador puede crear, desactivar y reactivar usuarios.
Las cuentas, los movimientos y las categorías de cada usuario son privados.
Los usuarios nuevos comienzan solo con las categorías básicas. Desactivar un usuario revoca sus sesiones.

## Actualizar desde una versión sin usuarios

Antes de migrar, respalda PostgreSQL y detén **todas** las réplicas de la API anterior.
No mezcles versiones durante esta actualización. La versión anterior no filtra por propietario.
Configura HTTPS y NODE_ENV=production. Docker ya define NODE_ENV.

El primer administrador recibe los datos anteriores a la migración multiusuario.
Si ya existe cualquier usuario, incluso desactivado, el registro inicial queda cerrado.
La actualización conserva las credenciales existentes. Puedes retirar las antiguas
variables de acceso de Dokploy.
El acceso Basic de clientes externos se ha retirado.

## Respaldo y restauración

```bash
./deploy/backup.sh        # crea backups/finanzas-FECHA.sql.gz
docker service scale finanzas_api=0
gunzip -c backups/ARCHIVO.sql.gz | docker exec -i $(docker ps -qf name=finanzas_db) psql -U finanzas -v ON_ERROR_STOP=1 finanzas
docker service scale finanzas_api=2
```

Copia los respaldos fuera del servidor.
