<div align="center">

<img src="frontend/public/icons/app.svg" width="88" alt="">

# Finanzas

**Tus cuentas claras, en tu propio servidor.**

Registra ingresos, gastos y transferencias, y mira cuánto tienes de verdad.<br>
Desde el teléfono o la computadora, con o sin conexión.

[![Licencia AGPL v3](https://img.shields.io/badge/licencia-AGPL_v3-075e55)](LICENSE)
![NestJS 12](https://img.shields.io/badge/NestJS-12-e0234e?logo=nestjs&logoColor=white)
![Vue 3](https://img.shields.io/badge/Vue-3-42b883?logo=vuedotjs&logoColor=white)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169e1?logo=postgresql&logoColor=white)
![PWA](https://img.shields.io/badge/PWA-instalable-5a0fc8?logo=pwa&logoColor=white)

[Inicio rápido](#inicio-rápido) · [Despliegue](docs/despliegue.md) · [Guía de uso](docs/uso.md) · [API](docs/api.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/resumen-oscuro.png">
  <img src="docs/images/resumen.png" width="820" alt="Resumen con el saldo total, los ingresos y gastos del mes y las cuentas">
</picture>

</div>

## Qué puedes hacer

- 💳 **Reunir tus cuentas:** efectivo, banco, ahorro y tarjetas de crédito, en varias monedas.
- 🧾 **Entender cada saldo:** el estado de cuenta muestra cuánto tenías antes y después de cada movimiento.
- 📊 **Ver a dónde va tu dinero:** gastos por categoría y evolución de los últimos seis meses.
- 📥 **Importar desde Excel o CSV:** revisas todo antes de guardar y puedes deshacerlo.
- ✈️ **Seguir sin conexión:** con una copia cifrada en tu dispositivo que se sincroniza al volver la red.
- 👥 **Compartir la instalación:** cada persona ve solo sus propias cuentas.

<div align="center">
<table>
  <tr>
    <td><img src="docs/images/movil-resumen.png" width="240" alt="Resumen en el teléfono"></td>
    <td><img src="docs/images/movil-movimientos.png" width="240" alt="Lista de movimientos por semana"></td>
    <td><img src="docs/images/movil-cuenta.png" width="240" alt="Estado de cuenta con el saldo antes y después"></td>
  </tr>
  <tr>
    <td align="center"><b>Resumen</b></td>
    <td align="center"><b>Movimientos</b></td>
    <td align="center"><b>Estado de cuenta</b></td>
  </tr>
</table>
</div>

## Inicio rápido

Necesitas [Node.js](https://nodejs.org) 22.12 o posterior y [Docker](https://www.docker.com).

```bash
git clone https://github.com/ramirolv/personal-finance-app.git
cd personal-finance-app
npm ci
cp .env.example .env   # cambia DB_PASSWORD

# PostgreSQL con los datos de tu .env
(set -a; . ./.env; docker run -d --name finanzas-db -p 127.0.0.1:5432:5432 \
  -e POSTGRES_DB="$DB_NAME" -e POSTGRES_USER="$DB_USER" -e POSTGRES_PASSWORD="$DB_PASSWORD" \
  -v finanzas-datos:/var/lib/postgresql/data postgres:17-alpine)

npm run dev
```

Abre <http://localhost:3000> y crea tu usuario administrador.

## Llévalo a tu servidor

Con Docker Swarm y un dominio que apunte a tu servidor, un comando construye la app, crea la base de
datos y activa HTTPS:

```bash
docker swarm init   # solo la primera vez
DOMAIN=finanzas.ejemplo.com ./deploy/deploy.sh
```

También funciona con [Dokploy](docs/despliegue.md#dokploy). La guía explica el
[primer acceso](docs/despliegue.md#primer-acceso-y-usuarios) y los
[respaldos](docs/despliegue.md#respaldo-y-restauración).

## Documentación

| Guía | Contenido |
|---|---|
| [Uso](docs/uso.md) | Cuentas y saldos, importar y exportar, uso sin conexión |
| [Despliegue](docs/despliegue.md) | Docker Swarm, Dokploy, usuarios, respaldos |
| [Desarrollo](docs/desarrollo.md) | Entorno local, variables, pruebas, interfaz |
| [API](docs/api.md) | Autenticación y rutas |

## Contribuir

Los *issues* y *pull requests* son bienvenidos. Antes de enviar un cambio, ejecuta `npm test`.
Las pruebas **borran las tablas** de la base `finanzas_test`: no la uses para datos reales.

## Licencia

[GNU AGPL v3](LICENSE). Puedes usarla, modificarla y compartirla. Si ofreces una versión modificada
como servicio en la red, debes poner su código a disposición de quienes la usan.
