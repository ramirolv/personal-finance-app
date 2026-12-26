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
| GET, POST | `/api/transactions` | filtros: `accountId,type,from,to,q,page,limit` |
| PUT, DELETE | `/api/transactions/:id` | |
| GET | `/api/dashboard?month=2026-12` | |
| GET | `/api/csv/template` | plantilla de Excel con listas |
| GET | `/api/csv/export` | filtros: `accountId,from,to` |
| POST | `/api/csv/import?dryRun=true` | multipart, campo `file` |
| GET | `/api/csv/imports` | importaciones que se pueden deshacer |
| DELETE | `/api/csv/imports/:id` | deshacer una importación completa |
| GET | `/health` | sin autenticación |
