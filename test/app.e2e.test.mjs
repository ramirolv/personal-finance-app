// Requiere PostgreSQL con una base VACÍA y desechable: las pruebas borran las tablas.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import pg from 'pg';

const port = 3999;
const base = `http://127.0.0.1:${port}`;
const env = {
  DB_HOST: '127.0.0.1', DB_PORT: '5432', DB_NAME: 'finanzas_test', DB_USER: 'finanzas',
  DB_PASSWORD: 'finanzas', ...process.env, PORT: String(port), APP_USER: 'admin', APP_PASSWORD: 'test-password',
};
const auth = 'Basic ' + Buffer.from('admin:test-password').toString('base64');
let server, bank, cash, usd;

async function call(path, { method = 'GET', body, headers } = {}) {
  const isForm = body instanceof FormData;
  const res = await fetch(base + path, {
    method,
    headers: headers ?? {
      authorization: auth, 'x-requested-with': 'test',
      ...(body && !isForm ? { 'content-type': 'application/json' } : {}),
    },
    body: body && !isForm ? JSON.stringify(body) : body,
  });
  const text = await res.text();
  const json = res.headers.get('content-type')?.includes('json');
  return { status: res.status, body: json ? JSON.parse(text) : text };
}
const tx = (data) => call('/api/transactions', { method: 'POST', body: { date: '2026-12-10', ...data } });
const balances = async () =>
  Object.fromEntries((await call('/api/accounts')).body.map((a) => [a.name, a.balance]));
const upload = (csv, query = '') => {
  const form = new FormData();
  form.append('file', new Blob([csv]), 'm.csv');
  return call(`/api/csv/import${query}`, { method: 'POST', body: form });
};

before(async () => {
  assert.match(env.DB_NAME, /test/, 'DB_NAME debe contener "test" porque se borran las tablas');
  const db = new pg.Client({
    host: env.DB_HOST, port: Number(env.DB_PORT), database: env.DB_NAME, user: env.DB_USER, password: env.DB_PASSWORD,
  });
  await db.connect();
  await db.query('DROP TABLE IF EXISTS transactions, accounts, migrations');
  await db.end();
  server = spawn('node', ['dist/main.js'], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/health`)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('El servidor no arrancó');
});
after(() => server?.kill());

test('exige autenticación y header anti-CSRF', async () => {
  assert.equal((await call('/api/accounts', { headers: {} })).status, 401);
  assert.equal((await call('/', { headers: {} })).status, 401);
  assert.equal((await call('/api/accounts', { method: 'POST', headers: { authorization: auth } })).status, 403);
  assert.equal((await call('/')).status, 200);
});

test('crea cuentas y rechaza duplicadas o inválidas', async () => {
  const create = (body) => call('/api/accounts', { method: 'POST', body });
  bank = (await create({ name: 'Banco', type: 'bank', initialBalance: '1000' })).body;
  cash = (await create({ name: 'Efectivo', type: 'cash' })).body;
  usd = (await create({ name: 'Dólares', type: 'savings', currency: 'USD' })).body;
  assert.equal(bank.balance, '1000.00');
  assert.equal(bank.currency, 'GTQ');
  assert.equal((await create({ name: 'banco', type: 'bank' })).status, 409);
  assert.equal((await create({ name: 'X', type: 'nope' })).status, 400);
  assert.equal((await create({ name: 'X', type: 'bank', initialBalance: '1.234' })).status, 400);
});

test('ingresos, gastos y transferencias actualizan saldos sin errores de redondeo', async () => {
  await tx({ type: 'income', accountId: bank.id, amount: '0.10', category: 'Otros' });
  await tx({ type: 'income', accountId: bank.id, amount: '0.20' });
  await tx({ type: 'expense', accountId: bank.id, amount: '100.30', category: 'Comida' });
  await tx({ type: 'transfer', accountId: bank.id, destinationAccountId: cash.id, amount: '200' });
  await tx({ type: 'transfer', accountId: bank.id, destinationAccountId: usd.id, amount: '78', destinationAmount: '10' });
  assert.deepEqual(await balances(), { Banco: '622.00', 'Dólares': '10.00', Efectivo: '200.00' });
});

test('rechaza movimientos inválidos', async () => {
  const bad = [
    { type: 'expense', accountId: bank.id, amount: '-5' },
    { type: 'expense', accountId: bank.id, amount: '5', date: '2026-02-30' },
    { type: 'transfer', accountId: bank.id, destinationAccountId: bank.id, amount: '5' },
    { type: 'transfer', accountId: bank.id, destinationAccountId: usd.id, amount: '5' },
    { type: 'transfer', accountId: bank.id, destinationAccountId: cash.id, amount: '5', destinationAmount: '4' },
  ];
  for (const body of bad) assert.equal((await tx(body)).status, 400, JSON.stringify(body));
  assert.equal((await call(`/api/accounts/${bank.id}`, { method: 'DELETE' })).status, 409);
});

test('dashboard separa monedas y excluye transferencias', async () => {
  const { body } = await call('/api/dashboard?month=2026-12');
  const gtq = body.currencies.find((c) => c.currency === 'GTQ');
  assert.equal(gtq.income, '0.30');
  assert.equal(gtq.expense, '100.30');
  assert.equal(gtq.balance, '822.00');
  assert.deepEqual(gtq.categories, [{ category: 'Comida', total: '100.30' }]);
  assert.equal(gtq.trend.length, 6);
  assert.equal((await call('/api/dashboard?month=2026-13')).status, 400);
});

test('editar, filtrar y borrar movimientos', async () => {
  const created = (await tx({ type: 'expense', accountId: cash.id, amount: '50', description: '100% algodón' })).body;
  const updated = await call(`/api/transactions/${created.id}`, {
    method: 'PUT', body: { type: 'expense', date: '2026-12-11', accountId: cash.id, amount: '40', description: '100% algodón' },
  });
  assert.equal(updated.body.amount, '40.00');
  assert.equal((await call('/api/transactions?q=100%25')).body.total, 1);
  assert.equal((await call(`/api/transactions?accountId=${usd.id}`)).body.total, 1);
  assert.equal((await call(`/api/transactions/${created.id}`, { method: 'DELETE' })).status, 204);
});

test('CSV: exportar y reimportar no duplica', async () => {
  const exported = (await call('/api/csv/export')).body;
  const result = (await upload(exported)).body;
  assert.equal(result.rows, 5);
  assert.equal(result.imported, 0);
  assert.equal(result.skipped, 5);
});

test('CSV: todo o nada, dryRun, punto y coma y fórmulas', async () => {
  const header = 'fecha;tipo;cuenta;cuenta_destino;monto;categoria;descripcion\n';
  const good = '2026-12-12;gasto;efectivo;;15.50;Transporte;=SUM(A1)\n';
  const failed = await upload(header + good + '2026-12-12;gasto;Nadie;;1;;\n');
  assert.equal(failed.status, 400);
  assert.equal(failed.body.errors[0].row, 3);
  assert.equal((await balances()).Efectivo, '200.00');
  assert.equal((await upload(header + good, '?dryRun=true')).body.imported, 1);
  assert.equal((await balances()).Efectivo, '200.00');
  assert.equal((await upload(header + good)).body.imported, 1);
  assert.equal((await balances()).Efectivo, '184.50');
  assert.match((await call('/api/csv/export')).body, /,'=SUM\(A1\)/);
});
