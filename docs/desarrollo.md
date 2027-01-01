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

La interfaz vive en `frontend/src`. Vue Router usa History Mode y carga las vistas bajo demanda.
Para agregar una página, registra su ruta en `core/router/router.ts` y actualiza `src/shared/routes.ts`
en la raíz del repositorio. Nest y Workbox comparten esa lista. Los enlaces anteriores
como `/#/movimientos?category=Comida` se convierten a la ruta nueva al abrir la aplicación.

- `frontend/src/modules` contiene cuentas, categorías, resumen, movimientos, archivos y editor.
  Cada módulo agrupa su vista, componentes, estado y funciones específicas.
- `frontend/src/core` contiene autenticación, HTTP, navegación, coordinación del estado
  y sincronización con la copia cifrada.
- `frontend/src/shared` contiene los componentes y funciones de presentación reutilizables.
- `src/shared` contiene reglas de dominio y contratos que se ejecutan en navegador y servidor.
  Mantén este código independiente de Nest, TypeORM, Node y el DOM.
  Las consultas SQL agregan los movimientos del servidor y la copia local los lee en memoria.
  Ambos usan las mismas reglas para validar operaciones y calcular el resumen.
- `src/sync` procesa la cola de escrituras y entrega los cambios desde el último cursor.
  Consulta el [contrato de sincronización](api.md#sincronización).
Pinia separa sesión, cuentas, movimientos, categorías, borradores, sincronización, configuración e interfaz. El store de finanzas coordina las actualizaciones entre vistas. Los estilos adaptan los mismos componentes a móvil y escritorio.
El botón de `shared/components/ui` procede del registro de [shadcn-vue](https://www.shadcn-vue.com/).
Los iconos son de Lucide.

Desde la raíz, `npm run build` compila NestJS, comprueba los tipos de Vue y genera
`dist/public` con Vite. La imagen Docker sirve todo desde el mismo proceso.
El service worker precarga recursos estáticos. Las respuestas de la API no se guardan en su caché.
Para actualizar una PWA abierta, cierra todas sus pestañas y vuelve a abrirla.
