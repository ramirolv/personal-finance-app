// Lista paginada del frontend: no necesita base de datos.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';

let vite, usePages;
before(async () => {
  vite = await createServer({
    configFile: false, root: 'frontend', logLevel: 'error', appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
  });
  ({ usePages } = await vite.ssrLoadModule('/src/composables/usePages.ts'));
});
after(() => vite.close());

const settle = () => new Promise((r) => setTimeout(r, 5));
function setup(count) {
  const state = { rows: Array.from({ length: count }, (_, i) => ({ id: String(i) })), limits: [], fail: false };
  const list = usePages(async (cursor, limit) => {
    state.limits.push(limit);
    await Promise.resolve();
    if (state.fail) throw Error('sin red');
    const start = Number(cursor), end = start + limit;
    return { items: state.rows.slice(start, end), nextCursor: end < state.rows.length ? String(end) : null };
  }, 25, 'fallo');
  return { state, list, ids: () => list.items.value.map((r) => r.id) };
}

test('actualizar conserva las filas en pantalla y todo lo cargado', async () => {
  const { state, list, ids } = setup(60);
  list.refresh();
  await settle();
  await list.load();
  assert.equal(ids().length, 50);
  state.rows = [{ id: 'nuevo' }, ...state.rows];
  const pending = list.update();
  assert.equal(ids().length, 50);
  assert.equal(list.loading.value, false);
  // Bajar mientras se actualiza no pierde la página siguiente.
  void list.load();
  await pending;
  await settle();
  assert.deepEqual(ids(), state.rows.map((r) => r.id));
  assert.equal(list.more.value, false);
});

test('borrar quita la fila al instante y no salta ninguna', async () => {
  const { state, list, ids } = setup(60);
  list.refresh();
  await settle();
  state.rows = state.rows.filter((r) => r.id !== '3');
  list.drop('3');
  assert.equal(ids().length, 24);
  assert.ok(!ids().includes('3'));
  assert.deepEqual(state.limits, [25]);
  await list.load();
  assert.deepEqual(ids(), state.rows.slice(0, 49).map((r) => r.id));
  assert.deepEqual(state.limits, [25, 25]);
});

test('si falla la actualización se conserva la lista y reintentar la repite', async () => {
  const { state, list, ids } = setup(30);
  list.refresh();
  await settle();
  state.fail = true;
  state.rows = state.rows.slice(5);
  await list.update();
  assert.equal(ids().length, 25);
  assert.equal(list.error.value, 'fallo');
  state.fail = false;
  await list.load();
  assert.equal(list.error.value, '');
  assert.deepEqual(ids(), state.rows.map((r) => r.id));
});

test('respeta el máximo del servidor y descarta respuestas anteriores', async () => {
  const { state, list, ids } = setup(300);
  list.refresh();
  await settle();
  while (list.more.value) await list.load();
  state.limits.length = 0;
  await list.update();
  assert.deepEqual(state.limits, [200, 100]);
  assert.equal(ids().length, 300);
  const old = list.update();
  state.rows = [{ id: 'otra' }];
  list.refresh();
  await old;
  await settle();
  assert.deepEqual(ids(), ['otra']);
});

test('borrar el último movimiento de una página conserva la clave del servidor', async () => {
  const calls = [];
  const list = usePages(async (cursor) => {
    calls.push(cursor);
    return cursor
      ? { items: [{ id: 'c' }], nextCursor: null }
      : { items: [{ id: 'a' }, { id: 'b' }], nextCursor: 'clave-b' };
  }, 2, 'fallo');
  await list.load();
  list.drop('b');
  assert.deepEqual(calls, [null]);
  await list.load();
  assert.deepEqual(calls, [null, 'clave-b']);
  assert.deepEqual(list.items.value.map((r) => r.id), ['a', 'c']);
});

test('un borrado anterior no cancela una búsqueda nueva', async () => {
  const { list, ids } = setup(30);
  list.refresh();
  list.drop('anterior');
  await settle();
  assert.equal(ids().length, 25);
});
