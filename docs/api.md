# API

[← Volver al README](../README.md)

## Autenticación

Todas las escrituras requieren X-Requested-With. Envía JSON a POST /auth/login con username
y password y conserva la cookie HttpOnly. En producción la cookie exige HTTPS.
La sesión caduca tras 30 minutos de inactividad o 8 horas en total.
GET /auth/me devuelve la identidad actual. POST /auth/logout revoca la sesión.
Los intentos de acceso se limitan en PostgreSQL para compartir el límite entre réplicas.

## Rutas

| Método | Ruta | |
|---|---|---|
| GET, POST | `/api/accounts` | listar, crear |
| PATCH, DELETE | `/api/accounts/:id` | editar/archivar, borrar |
| GET | `/api/accounts/:id/statement` | estado de cuenta; `cursor,limit` |
| GET | `/api/accounts/:id/adjustments` | historial de ajustes |
| GET, POST | `/api/categories` | listar, crear |
| PUT | `/api/categories/:id` | editar/archivar |
| GET, POST | `/api/transactions` | filtros: `accountId,type,category,currency,from,to,q,page,limit` |
| PUT, DELETE | `/api/transactions/:id` | |
| GET | `/api/dashboard?month=2026-12` | |
| GET | `/api/csv/template` | plantilla de Excel con listas |
| GET | `/api/csv/export` | filtros: `accountId,from,to` |
| POST | `/api/csv/import?dryRun=true` | multipart, campo `file` |
| GET | `/api/csv/imports` | importaciones que se pueden deshacer |
| DELETE | `/api/csv/imports/:id` | deshacer una importación completa |
| GET | `/health` | sin autenticación |

## Sincronización

`GET /api/sync` devuelve la copia inicial con un `cursor` opaco. Guarda este valor con
los datos cifrados del usuario. Envía las operaciones pendientes con `POST /api/sync`
y reutiliza el mismo `opId` al reintentar. Un conflicto requiere revisar el registro.

`GET /api/sync?since=<cursor>` devuelve las filas actuales que cambiaron desde esa revisión.
`changed` enumera los identificadores afectados en `accounts`, `transactions`, `categories`
y `adjustments`. Sustituye las filas de esos identificadores y elimina los que no tienen
fila en la respuesta. Los saldos locales se recalculan con movimientos y ajustes.
Un cursor al día devuelve listas vacías. Guarda el nuevo cursor y los datos juntos
antes de retirar las operaciones confirmadas de la cola.

Si falta `changed`, la respuesta es una copia completa. Esto ocurre al iniciar, al
descartar una operación en conflicto o cuando el cursor quedó fuera de la ventana.
Por usuario se conservan los últimos 20 000 eventos, con limpieza cada 1 000 cambios.
Cada evento registra el identificador del recurso y la revisión, sin copiar los importes.
Las altas, ediciones, bajas, importaciones y sus reversiones generan eventos dentro
de la misma transacción que modifica los datos. La cola preserva la comprobación de
conflictos entre dispositivos. IndexedDB sigue guardando la copia como un bloque cifrado.
