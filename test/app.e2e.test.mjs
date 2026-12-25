// Requiere PostgreSQL con una base VACÍA y desechable: las pruebas borran las tablas.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { createServer } from 'vite';

const port = 3999;
const base = `http://127.0.0.1:${port}`;
const env = {
  DB_HOST: '127.0.0.1', DB_PORT: '5432', DB_NAME: 'finanzas_test', DB_USER: 'finanzas',
  DB_PASSWORD: 'finanzas', ...process.env, PORT: String(port), NODE_ENV:'test',
};
const initial={username:'admin',password:'test-password-unique'};
let auth = '';
let server, bank, cash, usd;

async function call(path, { method = 'GET', body, headers } = {}) {
  const isForm = body instanceof FormData;
  const res = await fetch(base + path, {
    method,
    headers: headers ?? {
      cookie: auth, 'x-requested-with': 'test',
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

async function login(username,password) {
 const r=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json','x-requested-with':'test'},body:JSON.stringify({username,password})})
 assert.equal(r.status,204)
 return r.headers.get('set-cookie').split(';')[0]
}
before(async () => {
  assert.match(env.DB_NAME, /test/, 'DB_NAME debe contener "test" porque se borran las tablas');
  const db = new pg.Client({
    host: env.DB_HOST, port: Number(env.DB_PORT), database: env.DB_NAME, user: env.DB_USER, password: env.DB_PASSWORD,
  });
  await db.connect();
  await db.query('DROP TABLE IF EXISTS balance_adjustments, sync_receipts, transactions, accounts, migrations, categories, web_sessions, login_limits, app_users, finance_owners, setup_codes; DROP FUNCTION IF EXISTS register_category(), ensure_owner()');
  await db.end();
  server = spawn('node', ['dist/main.js'], { env, stdio: ['ignore', 'ignore', 'inherit'] });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${base}/health`)).ok) {
      return
    } } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('El servidor no arrancó');
});
test('solo una solicitud crea el primer administrador',async()=>{
 assert.equal((await call('/auth/setup')).body.pending,true)
 const results=await Promise.all([1,2].map(()=>call('/auth/setup',{method:'POST',body:initial})))
 assert.deepEqual(results.map(r=>r.status).sort(),[204,409])
 assert.equal((await call('/auth/setup')).body.pending,false)
 auth=await login(initial.username,initial.password)
 assert.equal((await call('/auth/me')).body.role,'admin')
})

after(() => server?.kill());

test('exige autenticación y header anti-CSRF', async () => {
  assert.equal((await call('/api/accounts', { headers: {} })).status, 401);
  assert.equal((await call('/', { headers: {} })).status, 200);
  assert.equal((await call('/api/accounts', { method: 'POST', headers: { cookie: auth } })).status, 403);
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
    { type: 'income', accountId: bank.id, amount: '-5' },
    { type: 'transfer', accountId: bank.id, destinationAccountId: cash.id, amount: '0' },
    { type: 'expense', accountId: bank.id, amount: '0' },
    { type: 'expense', accountId: bank.id, amount: '5', date: '2026-02-30' },
    { type: 'transfer', accountId: bank.id, destinationAccountId: bank.id, amount: '5' },
    { type: 'transfer', accountId: bank.id, destinationAccountId: usd.id, amount: '5' },
    { type: 'transfer', accountId: bank.id, destinationAccountId: cash.id, amount: '5', destinationAmount: '4' },
  ];
  for (const body of bad) assert.equal((await tx(body)).status, 400, JSON.stringify(body));
  assert.equal((await call(`/api/accounts/${bank.id}`, { method: 'DELETE' })).status, 409);
});

test('guarda gastos y transferencias con monto de origen negativo y destino positivo', async () => {
  const expense = await tx({ type: 'expense', accountId: cash.id, amount: '-12.50', category: 'Comida' });
  assert.equal(expense.status, 201);
  assert.equal(expense.body.amount, '-12.50');
  assert.equal(expense.body.type, 'expense');
  await call(`/api/transactions/${expense.body.id}`, { method: 'DELETE' });

  const transfer = await tx({
    type: 'transfer', accountId: bank.id, destinationAccountId: usd.id,
    amount: '-20', destinationAmount: '3',
  });
  assert.equal(transfer.status, 201);
  assert.equal(transfer.body.amount, '-20.00');
  assert.equal(transfer.body.destinationAmount, '3.00');
  await call(`/api/transactions/${transfer.body.id}`, { method: 'DELETE' });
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
  assert.equal(updated.body.amount, '-40.00');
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

test('estado de cuenta: saldo por línea, movimientos intermedios y copia local', async () => {
  const create = (name, initialBalance) =>
    call('/api/accounts', { method: 'POST', body: { name, type: 'bank', initialBalance } });
  const a = (await create('Origen', '100')).body;
  const b = (await create('Destino', '0')).body;
  const statement = async (id, query = '') =>
    (await call(`/api/accounts/${id}/statement${query}`)).body;
  const lines = async (id) => (await statement(id)).items.map((e) => [e.amount, e.previous, e.balance]);
  const ids = [];
  const add = async (data) => {
    const r = await tx(data);
    assert.equal(r.status, 201);
    ids.push(r.body.id);
    return r.body;
  };
  await add({ type: 'income', accountId: a.id, amount: '50', date: '2026-01-10' });
  const move = await add({ type: 'transfer', accountId: a.id, destinationAccountId: b.id, amount: '30', date: '2026-01-20' });
  assert.deepEqual(await lines(a.id), [['-30.00', '150.00', '120.00'], ['50.00', '100.00', '150.00']]);
  assert.deepEqual(await lines(b.id), [['30.00', '0.00', '30.00']]);
  assert.equal((await statement(b.id)).items[0].counterpartId, a.id);

  // Un movimiento intermedio desplaza los saldos siguientes; editar la transferencia afecta a ambas.
  await add({ type: 'expense', accountId: a.id, amount: '20', date: '2026-01-15' });
  await call(`/api/transactions/${move.id}`, {
    method: 'PUT',
    body: { type: 'transfer', accountId: a.id, destinationAccountId: b.id, amount: '40', date: '2026-01-20' },
  });
  assert.deepEqual(await lines(a.id), [
    ['-40.00', '130.00', '90.00'], ['-20.00', '150.00', '130.00'], ['50.00', '100.00', '150.00'],
  ]);
  assert.deepEqual(await lines(b.id), [['40.00', '0.00', '40.00']]);

  await call(`/api/accounts/${a.id}`, { method: 'PATCH', body: { balance: '95', reason: 'Conteo' } });
  // Misma fecha: decide el orden de creación.
  for (const amount of ['1', '2', '3']) await add({ type: 'expense', accountId: a.id, amount, date: '2026-01-15' });
  const full = await statement(a.id);
  assert.equal(full.initialBalance, '100.00');
  assert.deepEqual([full.items[0].kind, full.items[0].amount, full.items[0].description], ['adjustment', '5.00', 'Conteo']);
  assert.equal(full.items[0].balance, (await balances()).Origen);

  // Las páginas conservan los saldos y no repiten ni omiten líneas.
  const paged = [];
  let cursor = '';
  do {
    const page = await statement(a.id, `?limit=2${cursor && '&cursor=' + cursor}`);
    paged.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  assert.deepEqual(paged, full.items);
  assert.equal((await call(`/api/accounts/${a.id}/statement?cursor=xx`)).status, 400);

  // La copia sin conexión debe dar exactamente el mismo resultado.
  const vite = await createServer({
    configFile: false, root: 'frontend', logLevel: 'error', appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
  });
  try {
    const ledger = await vite.ssrLoadModule('/src/services/ledger.ts');
    globalThis.location ??= { origin: base };
    const copy = (await call('/api/sync')).body;
    for (const id of [a.id, b.id, bank.id, cash.id, usd.id])
      assert.deepEqual(ledger.read(copy, `/api/accounts/${id}/statement`), await statement(id));

    // Una edición local pasa la comprobación de conflictos del servidor.
    const opId = crypto.randomUUID();
    const op = {
      ownerId: copy.ownerId, opId, id: move.id, resource: 'transactions', method: 'PUT',
      payload: { type: 'transfer', accountId: a.id, destinationAccountId: b.id, amount: '35', date: '2026-01-20' },
    };
    ledger.apply(copy, op);
    assert.equal((await call('/api/sync', { method: 'POST', body: op })).status, 201);
    for (const id of [a.id, b.id])
      assert.deepEqual(ledger.read(copy, `/api/accounts/${id}/statement`), await statement(id));
  } finally {
    await vite.close();
  }
});

test('separa dos usuarios, sus datos y sus permisos',async()=>{
 const credentials={username:'segunda',password:'otra-clave-de-pruebas'}
 const user=await call('/auth/users',{method:'POST',body:credentials})
 assert.equal(user.status,201)
 const cookie=await login(credentials.username,credentials.password)
 const other=(path,method='GET',body)=>call(path,{method,body,headers:{cookie,'content-type':'application/json','x-requested-with':'test'}})
 assert.equal((await other('/auth/users')).status,403)
 assert.deepEqual((await other('/api/accounts')).body,[])
 assert.equal((await other('/api/accounts/'+bank.id,'PATCH',{name:'Cambio'})).status,404)
 assert.equal((await other('/api/accounts','POST',{name:'Banco',type:'bank'})).status,201)
 assert.equal((await other('/api/transactions','POST',{type:'expense',amount:'1',date:'2026-12-10',accountId:bank.id})).status,400)
 assert.equal((await other('/api/transactions')).body.total,0)
 assert.equal((await other(`/api/accounts/${bank.id}/statement`)).status,404)
 assert.equal((await other('/api/dashboard')).body.accounts.length,1)
 const own=(await other('/api/categories')).body
 assert.equal(own.length,9)
 assert.ok(own.some(c=>c.type==='expense'&&c.name==='Comida')&&own.some(c=>c.type==='income'&&c.name==='Salario'))
 assert.equal((await other('/api/csv/export')).body.trim().split('\n').length,1)
 assert.equal((await call('/auth/users/'+user.body.id,{method:'PATCH',body:{enabled:false}})).status,204)
 assert.equal((await other('/api/accounts')).status,401)
})

test('cambiar contraseña revoca todas las sesiones y salir revoca la actual',async()=>{
 const password='otra-clave-larga-de-prueba'
 const old=await login(initial.username,initial.password)
 assert.equal((await call('/auth/password',{method:'POST',body:{previous:initial.password,password}})).status,204)
 for(const cookie of [old,auth])assert.equal((await call('/auth/me',{headers:{cookie}})).status,401)
 auth=await login(initial.username,password)
 assert.equal((await call('/auth/logout',{method:'POST'})).status,204)
 assert.equal((await call('/auth/me')).status,401)
})
