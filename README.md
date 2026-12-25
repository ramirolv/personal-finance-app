# Finanzas

Control de gastos, ingresos y transferencias entre cuentas. NestJS 12 + PostgreSQL 17, para Docker Swarm.

## Desplegar

```bash
docker swarm init                                        # solo la primera vez
./deploy/deploy.sh                                       # http://servidor:3000
DOMAIN=finanzas.ejemplo.com ./deploy/deploy.sh           # HTTPS automático
```

Abre la web y completa la configuración inicial descrita en [Usuarios y sesiones](#usuarios-y-sesiones).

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

Copia [`.env.example`](.env.example) a `.env` para tener la lista de variables a mano. Compose carga `.env` automáticamente. Antes de usarlo, cambia las contraseñas de ejemplo; para desarrollo local define además `DB_HOST=localhost` en tu entorno.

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

## Interfaz

La interfaz vive en `frontend/src`. Vue Router usa rutas con hash y carga cada vista bajo demanda.
Pinia separa sesión, cuentas, movimientos, categorías, borradores, sincronización, configuración e interfaz. El store de finanzas coordina las actualizaciones entre vistas. Los estilos adaptan los mismos componentes a móvil y escritorio.
El botón de `components/ui` procede del registro de [shadcn-vue](https://www.shadcn-vue.com/).
Los iconos son de Lucide.

Desde la raíz, `npm run build` compila NestJS, comprueba los tipos de Vue y genera
`dist/public` con Vite. La imagen Docker sirve todo desde el mismo proceso.
El service worker precarga recursos estáticos. Las respuestas de la API no se guardan en su caché.
Para actualizar una PWA abierta, cierra todas sus pestañas y vuelve a abrirla.

## Uso sin conexión

En la PWA instalada y con conexión HTTPS, abre **Mi perfil → Uso sin conexión**.
Activa la copia en un dispositivo privado con una clave local de al menos 12 caracteres.
Cada usuario tiene una copia cifrada en IndexedDB. Se desbloquea al abrir la aplicación.
La clave local no se envía al servidor. Cerrar sesión bloquea la copia sin eliminarla.
Puedes eliminarla desde el perfil después de sincronizar.

Con la copia activa, el último borrador de cuenta o movimiento se cifra en el dispositivo.
Al desbloquear la copia, la app vuelve a abrir el editor si había cambios sin guardar.
Guardar o cerrar el editor con la X elimina ese borrador. Los borradores no se sincronizan
entre dispositivos. Sin copia local, el borrador solo se mantiene en memoria.

Puedes consultar el resumen y la actividad, gestionar cuentas y categorías y registrar
movimientos y ajustes. Los archivos CSV y la administración de usuarios necesitan conexión.
La app intenta sincronizar al recuperar la red, al volver al primer plano y al desbloquear
la copia. Si se cerró la app, vuelve a abrirla. Si la sesión venció, vuelve a iniciar sesión.
Un conflicto detiene la cola para que puedas revisar el cambio antes de descartarlo.
La sincronización actual descarga el historial completo de ese usuario.

No borres el almacenamiento del sitio mientras haya cambios pendientes. La solicitud de
almacenamiento persistente depende del navegador. Perder la clave o los datos locales
impide recuperar los cambios que aún no llegaron al servidor.

## Desarrollo

Usa Node 22.12 o posterior y PostgreSQL. Para edición con recarga automática, deja
`npm run dev` activo en el puerto 3000 y ejecuta `npm run dev:web` en otra terminal.
El servidor de Vite reenvía `/api` y `/auth` a NestJS.

```bash
npm ci
npm run dev  # con las variables de entorno exportadas como se indica abajo
# Pruebas: usan la base finanzas_test y BORRAN sus tablas
npm test
```

Para cargar un `.env` en desarrollo local, expórtalo en la terminal antes de iniciar la app:

```bash
set -a
source .env
set +a
export DB_HOST=localhost
npm run dev
```

## Reglas

- Montos en centavos enteros; máximo 2 decimales.
- Los movimientos guardan el efecto sobre la cuenta: ingresos positivos, gastos y origen de
  transferencias negativos; el monto de destino de una transferencia es positivo.
  En la API y el CSV se aceptan importes positivos o negativos para gastos y transferencias
  y se normalizan a ese esquema. El formulario pide el monto sin signo.
- El saldo suma el importe inicial, movimientos y ajustes hasta la fecha de corte.
  El resumen muestra solo saldos de cuentas activas al último día del mes o a hoy, lo que ocurra antes.
  APP_TIMEZONE define el día contable (por defecto America/Guatemala).
  Los movimientos de cuentas archivadas siguen en los informes de actividad.
- En Cuentas → ⋯ → Editar cuenta o corregir saldo, cambiar el saldo actual registra la diferencia con fecha y motivo.
  Puedes consultarlo en Ver historial de ajustes. No se considera ingreso ni gasto.
- En Cuentas, toca una cuenta para ver su estado de cuenta. Muestra por línea el monto y el saldo antes y después. El saldo
  se calcula al consultar, no se guarda: al agregar o editar un movimiento pasado, los siguientes
  se actualizan solos. Una transferencia aparece en las dos cuentas con el signo de cada una.
  Incluye movimientos con fecha futura, marcados como tales; el saldo de la cuenta los excluye.
- Entre monedas distintas, la transferencia pide el monto recibido. No hay conversión automática.
- El dashboard muestra cada moneda por separado. Las transferencias no cuentan como ingreso ni gasto.
- La moneda de una cuenta no cambia. Una cuenta con movimientos se archiva, no se borra.
- En tarjetas de crédito, el saldo negativo es deuda; el pago es una transferencia hacia la tarjeta.
  La interfaz lo muestra como «Debes».

## Importar y exportar (CSV y Excel)

Columnas: `fecha,tipo,cuenta,cuenta_destino,monto,monto_destino,categoria,descripcion`

```csv
fecha,tipo,cuenta,cuenta_destino,monto,monto_destino,categoria,descripcion
2026-12-01,ingreso,Banco,,8500.00,,Salario,Diciembre
2026-12-02,gasto,Efectivo,,-45.50,,Comida,Almuerzo
2026-12-03,transferencia,Banco,Efectivo,-500.00,,,Retiro
```

- Delimitador `,`, `;` o tabulador, en UTF-8 o Windows-1252 (el CSV normal de Excel).
- Fechas `AAAA-MM-DD` o `día/mes/año`. Una fecha mes/día como `12/25/2026` se rechaza.
- Montos con separador de miles, símbolo o coma decimal: `1,234.50`, `Q45.50`, `45,50`.
  `1.234` se rechaza porque puede ser miles o decimales.
- También se importa `.xlsx`: la hoja «Movimientos» o, si no existe, la primera, con las mismas
  columnas. No se aceptan `.xls` ni libros con contraseña.
- La plantilla de Archivos es un `.xlsx` con listas de tus cuentas y categorías activas. Las hojas
  «Ejemplos» y «Listas» no se importan. Las listas cubren 2,000 filas; más abajo se escribe a mano.
- Las cuentas deben existir; también se aceptan las archivadas. Cuentas y categorías se reconocen
  sin distinguir mayúsculas ni acentos. Una categoría desconocida se crea.
- Antes de guardar, la vista previa muestra los movimientos, los errores por fila, las categorías
  nuevas y los posibles repetidos. Si hay errores se rechaza el archivo completo.
- Es posible repetido lo que coincide en fecha, tipo, cuentas, montos, categoría y descripción con
  el historial o con otra fila. Se omite salvo que lo marques (`include` con los números de fila en la API).
- Una importación se puede deshacer desde Archivos (las 10 más recientes). Borra los movimientos que
  queden de ese archivo, aunque los hayas editado, y las categorías que creó si nadie las usa ni las
  personalizó. Los ajustes de saldo se conservan. No aplica a lo importado antes de esta versión.
- La descarga se puede filtrar por cuenta y fechas. Con una cuenta incluye las transferencias que
  salen y las que entran, siempre con el monto de la cuenta de origen en `monto`.
- Al exportar, los textos que empiezan con `= + - @` llevan un `'` para que Excel no los ejecute.
- El CSV contiene movimientos, no cuentas ni saldos iniciales: no sustituye al respaldo.

## API

### Usuarios y sesiones

Antes de migrar, respalda PostgreSQL y detén **todas** las réplicas de la API anterior.
No mezcles versiones durante esta actualización. La versión anterior no filtra por propietario.
Configura HTTPS y NODE_ENV=production. Docker ya define NODE_ENV.

Con la tabla de usuarios vacía, abre la web y elige el nombre y la contraseña del administrador.
En producción copia el código de activación de los logs del servicio API en Dokploy.
Caduca en una hora. Si vence, reinicia la API y usa el código nuevo.
En desarrollo local no se pide código. Mantén ese entorno fuera de redes públicas.

El primer administrador recibe los datos anteriores a la migración multiusuario.
Si ya existe cualquier usuario, incluso desactivado, el registro inicial queda cerrado.
La actualización conserva las credenciales existentes. Puedes retirar las antiguas
variables de acceso de Dokploy.

DB_USER sigue siendo la cuenta técnica de PostgreSQL. Usa un rol dedicado para esta base.

En **Mi perfil → Usuarios** el administrador puede crear, desactivar y reactivar usuarios.
Las cuentas, los movimientos y las categorías de cada usuario son privados.
Los usuarios nuevos comienzan sin datos. Desactivar un usuario revoca sus sesiones.
El acceso Basic de clientes externos se ha retirado.

Todas las escrituras requieren X-Requested-With. Envía JSON a POST /auth/login con username
y password y conserva la cookie HttpOnly. En producción la cookie exige HTTPS.
La sesión caduca tras 30 minutos de inactividad o 8 horas en total.
GET /auth/me devuelve la identidad actual. POST /auth/logout revoca la sesión.
Los intentos de acceso se limitan en PostgreSQL para compartir el límite entre réplicas.

| Método | Ruta | |
|---|---|---|
| GET, POST | `/api/accounts` | listar, crear |
| PATCH, DELETE | `/api/accounts/:id` | editar/archivar, borrar |
| GET, POST | `/api/transactions` | filtros: `accountId,type,from,to,q,page,limit` |
| PUT, DELETE | `/api/transactions/:id` | |
| GET | `/api/dashboard?month=2026-12` | |
| GET | `/api/csv/template` | plantilla de Excel con listas |
| GET | `/api/accounts/:id/adjustments` | historial de ajustes |
| GET | `/api/csv/export` | filtros: `accountId,from,to` |
| POST | `/api/csv/import?dryRun=true` | multipart, campo `file` |
| GET | `/api/csv/imports` | importaciones que se pueden deshacer |
| DELETE | `/api/csv/imports/:id` | deshacer una importación completa |
| GET | `/health` | sin autenticación |

## Respaldo y restauración

```bash
./deploy/backup.sh        # crea backups/finanzas-FECHA.sql.gz
docker service scale finanzas_api=0
gunzip -c backups/ARCHIVO.sql.gz | docker exec -i $(docker ps -qf name=finanzas_db) psql -U finanzas -v ON_ERROR_STOP=1 finanzas
docker service scale finanzas_api=2
```

Copia los respaldos fuera del servidor.

## Cambiar la contraseña

Abre **Mi perfil → Cambiar contraseña**. Introduce tu contraseña actual y la nueva.
Este cambio cierra todas tus sesiones.
