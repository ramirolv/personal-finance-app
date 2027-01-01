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
  ({ usePages } = await vite.ssrLoadModule('/src/shared/composables/usePages.ts'));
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

test('el detalle de gastos respeta la categoría exacta, moneda y período del resumen', async () => {
  const { read } = await vite.ssrLoadModule('/src/core/sync/ledger.ts');
  globalThis.location ??= { origin: 'http://localhost' };
  const base = { accountId: 'a', type: 'expense', date: '2025-12-10', category: 'Transporte', amount: '-100.00' };
  const copy = {
    accounts: [{ id: 'a', currency: 'GTQ' }, { id: 'b', currency: 'USD' }],
    transactions: [
      { ...base, id: '1' },
      { ...base, id: '2', category: 'Transporte escolar' },
      { ...base, id: '3', category: '', description: 'Transporte' },
      { ...base, id: '4', accountId: 'b' },
      { ...base, id: '5', date: '2025-11-30' },
      { ...base, id: '6', type: 'income', amount: '100.00' },
    ],
  };
  const ids = (category, dates = '&from=2025-12-01&to=2025-12-31') =>
    read(copy, '/api/transactions?type=expense&currency=GTQ&category=' +
      encodeURIComponent(category) + dates).items.map((t) => t.id);
  copy.adjustments = [];
  copy.accounts.forEach(a => { a.initialBalance = '0.00'; });
  const report = read(copy, '/api/dashboard?month=2025-12').currencies.find(c => c.currency === 'GTQ');
  assert.deepEqual(report.incomeCategories, [{category:'Transporte',total:'100.00'}]);
  assert.equal(report.expense, '300.00');
  assert.deepEqual(read(copy, '/api/transactions?type=income&currency=GTQ&category=Transporte').items.map(t=>t.id), ['6']);
  assert.deepEqual(ids('Transporte'), ['1']);
  assert.deepEqual(ids('Sin categoría'), ['3']);
  assert.deepEqual(ids('Transporte', ''), ['1', '5']);
});

test('la copia local preserva el logo, rechaza enlaces inválidos y permite quitarlo', async () => {
  const { apply } = await vite.ssrLoadModule('/src/core/sync/ledger.ts');
  const copy = { accounts: [], transactions: [], adjustments: [], settings: { currency: 'GTQ' } };
  const change = (payload, method = 'PATCH') =>
    apply(copy, { resource: 'accounts', id: 'a', method, payload });
  const logoUrl = 'https://example.org/banco.png';
  assert.equal(change({ name: 'Banco', type: 'bank', logoUrl }, 'POST').logoUrl, logoUrl);
  assert.equal(change({ archived: true }).logoUrl, logoUrl);
  for (const url of ['http://example.org/a', 'data:image/png,x', 'https://localhost/a',
    'https://127.0.0.1/a', 'https://usuario:clave@example.org/a', 'no es un enlace']) {
    assert.throws(() => change({ logoUrl: url }), /HTTPS/);
  }
  assert.equal(copy.accounts[0].logoUrl, logoUrl);
  assert.equal(change({ logoUrl: '' }).logoUrl, undefined);
});

test('el enlace de Resumen permite reconstruir el filtro sin estado previo', async () => {
  const { createRouter, createMemoryHistory } = await import('vue-router');
  const { categoryRoute, categoryFilters } = await vite.ssrLoadModule('/src/modules/transactions/categoryRoute.ts');
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/movimientos', component: {} }],
  });
  for (const category of ['Transporte & viajes', 'Sin categoría', 'Café + pan #1']) {
    const url = router.resolve(categoryRoute(category, 'USD', '2026-12-20', 'expense')).fullPath;
    assert.deepEqual(categoryFilters(router.resolve(url).query), {
      category, currency: 'USD', type: 'expense', from: '2026-12-01', to: '2026-12-20',
    });
  }
  const link = categoryRoute('Salario', 'GTQ', '2026-12-20', 'income');
  assert.equal(categoryFilters(router.resolve(link).query).type, 'income');
  assert.equal(categoryFilters({ ...link.query, type: undefined }).type, 'expense');
  assert.equal(categoryFilters({ ...link.query, type: 'transfer' }), null);
  assert.equal(categoryFilters(router.resolve('/movimientos').query), null);
});

test('las rutas antiguas migran con filtros sin tomar rutas externas ni de API', async () => {
  const { legacyRoute, pageRoute } = await vite.ssrLoadModule('../src/shared/routes.ts');
  assert.equal(legacyRoute('/', '#/movimientos?category=Caf%C3%A9'), '/movimientos?category=Caf%C3%A9');
  assert.equal(legacyRoute('/index.html', '#/cuentas/123'), '/cuentas/123');
  for (const url of ['/api/accounts', '/auth/me', '//example.org', '/assets/main.js']) {
    assert.equal(legacyRoute('/', '#' + url), undefined);
    assert.equal(pageRoute.test(url), false);
  }
});

test('las reglas compartidas validan transferencias y montos en la copia local', async () => {
  const { apply } = await vite.ssrLoadModule('/src/core/sync/ledger.ts');
  const accounts = ['GTQ','GTQ','USD'].map((currency,i) => ({ currency, id: String(i) }));
  const local = { accounts, transactions: [], categories: [] };
  const add = (data) => apply(local, {
    opId: 'op', id: 'm', resource: 'transactions', method: 'POST',
    payload: { date: '2026-12-31', accountId: '0', type: 'transfer', amount: '1.01', ...data },
  });
  assert.throws(() => add({ destinationAccountId: '1', destinationAmount: '1.02' }));
  assert.throws(() => add({ destinationAccountId: '2' }));
  assert.throws(() => add({ type: 'income', amount: '-1' }));
  assert.throws(() => add({ type: 'expense', amount: '1.001' }));
  assert.throws(() => add({ type: 'expense', date: '2026-02-30' }));
  const movement = add({ destinationAccountId: '1' });
  assert.deepEqual([movement.amount, movement.destinationAmount], ['-1.01', '1.01']);
});
