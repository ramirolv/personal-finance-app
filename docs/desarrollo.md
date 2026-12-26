# Desarrollo

[← Volver al README](../README.md)

## Entorno local

Usa Node 22.12 o posterior y PostgreSQL. Para edición con recarga automática, deja
`npm run dev` activo en el puerto 3000 y ejecuta `npm run dev:web` en otra terminal.
El servidor de Vite reenvía `/api` y `/auth` a NestJS.

```bash
npm ci
npm run dev  # usa el .env de la raíz
# Pruebas: usan la base finanzas_test y BORRAN sus tablas
npm test
```

La app carga sola el `.env` de la raíz al iniciar. Cópialo de `.env.example`; sin
`DB_HOST` se conecta a `127.0.0.1`. Las variables ya definidas en la terminal o en Docker tienen prioridad sobre el
archivo. Reinicia la app después de cambiarlo. `DB_PASSWORD` es obligatoria. Las pruebas no usan
`.env` para elegir la base: usan `finanzas_test`, con usuario y
contraseña `finanzas`, o las variables `DB_*` de la terminal. Créala antes de ejecutarlas.

## Interfaz

La interfaz vive en `frontend/src`. Vue Router usa rutas con hash y carga cada vista bajo demanda.
Pinia separa sesión, cuentas, movimientos, categorías, borradores, sincronización, configuración e interfaz. El store de finanzas coordina las actualizaciones entre vistas. Los estilos adaptan los mismos componentes a móvil y escritorio.
El botón de `components/ui` procede del registro de [shadcn-vue](https://www.shadcn-vue.com/).
Los iconos son de Lucide.

Desde la raíz, `npm run build` compila NestJS, comprueba los tipos de Vue y genera
`dist/public` con Vite. La imagen Docker sirve todo desde el mismo proceso.
El service worker precarga recursos estáticos. Las respuestas de la API no se guardan en su caché.
Para actualizar una PWA abierta, cierra todas sus pestañas y vuelve a abrirla.
