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
  await db.query('DROP TABLE IF EXISTS sync_changes, sync_heads, balance_adjustments, sync_receipts, transactions, imports, accounts, migrations, categories, web_sessions, login_limits, app_users, finance_owners, setup_codes; DROP FUNCTION IF EXISTS record_sync_change(), register_category(), ensure_owner()');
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

test('logo opcional de cuenta: guardar, conservar, validar y quitar', async () => {
  const path = '/api/accounts/' + bank.id;
  const patch = (body) => call(path, { method: 'PATCH', body });
  const logoUrl = 'https://example.org/logo.png';
  assert.equal((await patch({ logoUrl })).body.logoUrl, logoUrl);
  assert.equal((await patch({ name: bank.name })).body.logoUrl, logoUrl);
  assert.equal((await patch({ logoUrl: 'http://example.org/x' })).status, 400);
  assert.equal((await patch({ logoUrl: '' })).body.logoUrl, undefined);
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
  assert.deepEqual(gtq.incomeCategories, [
    { category: 'Sin categoría', total: '0.20' }, { category: 'Otros', total: '0.10' },
  ]);
  const income = await call('/api/transactions?type=income&category=Otros&currency=GTQ&from=2026-12-01&to=2026-12-31');
  assert.deepEqual(income.body.items.map(t => t.amount), ['0.10']);
  assert.equal(gtq.trend.length, 6);
  const query = '/api/transactions?type=expense&from=2026-12-01&to=2026-12-31&category=Comida';
  const detail = (await call(query + '&currency=GTQ')).body;
  assert.deepEqual(detail.items.map((t) => t.amount), ['-100.30']);
  assert.equal((await call(query + '&currency=USD')).body.total, 0);
  assert.equal((await call(query.replace('Comida', 'Com'))).body.total, 0);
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

test('CSV: formatos de Excel, repetidos, categorías y cuentas archivadas', async () => {
  const head = 'fecha,tipo,cuenta,cuenta_destino,monto,monto_destino,categoria,descripcion\n';
  const check = async (csv) => (await upload(csv, '?dryRun=true')).body;
  const amount = async (value) => {
    const { items, errors } = await check(head + `2026-03-01,gasto,Banco,,"${value}",,,x\n`);
    return items[0]?.amount ?? errors[0].errors[0];
  };
  for (const [value, expected] of [
    ['1,234.50', '-1234.50'], ['Q45.50', '-45.50'], ['Q 1,234', '-1234.00'], ['45,50', '-45.50'],
    ['1.234,50', '-1234.50'], ['1,234,567.89', '-1234567.89'], ['(45.50)', '-45.50'], ['$-7', '-7.00'], ['GTQ 8', '-8.00'],
  ]) assert.equal(await amount(value), expected, value);
  for (const value of ['1.234', '1,23,4', '12,34.567', '--5', '1e5', 'abc', '0'])
    assert.match(await amount(value), /no es válido/, value);

  const dates = await check(head + '3/4/2026,Gasto,BANCO,,1,,,a\n25-12-26,gasto,Banco,,1,,,b\n');
  assert.deepEqual(dates.items.map((i) => i.date), ['2026-04-03', '2026-12-25']);
  assert.equal(dates.dayFirst, true);
  // Una fecha mes/día nunca se adivina, y las líneas vacías cuentan en el número de fila.
  const wrong = await check(head + '01/02/2026,gasto,Banco,,1,,,a\n\n12/25/2026,gasto,Banco,,1,,,b\n');
  assert.deepEqual([wrong.errorCount, wrong.errors[0].row], [1, 4]);
  assert.match(wrong.errors[0].errors[0], /12\/25\/2026/);
  assert.match((await upload(head + '2026-01-01,gasto,Banco,,1,,,a\n2026-01-01,gasto,Banco,,1,,,a,b\n')).body.message, /fila 3 /);

  const latin = Buffer.from('Fecha;Tipo;Cuenta;Monto;Categoría\n01/03/2026;gasto;Dólares;3,25;Educación\n', 'latin1');
  const excel = await check(latin);
  assert.deepEqual([excel.items[0].account, excel.items[0].amount, excel.items[0].category], ['Dólares', '-3.25', 'Educación']);

  // Descripción y destino distinguen movimientos; los iguales se omiten salvo que se pidan.
  const csv = head +
    '2026-03-02,gasto,Banco,,5,,transporte,Ida\n2026-03-02,gasto,Banco,,5,,Transporte,Vuelta\n' +
    '2026-03-02,gasto,Banco,,5,,Transporte,vuelta\n' +
    '2026-03-02,transferencia,Banco,Efectivo,5,,,\n2026-03-02,transferencia,Banco,Dólares,5,1,,\n' +
    '2026-03-02,gasto,Banco,,6,,Comda,\n';
  const first = await check(csv);
  assert.deepEqual(first.items.map((i) => i.repeated), [null, null, 'file', null, null, null]);
  assert.deepEqual(first.newCategories, [{ type: 'expense', name: 'Comda' }]);
  assert.equal(first.items[0].category, 'Transporte');
  const post = async (data, include) => {
    const form = new FormData();
    form.append('file', new Blob([data]), 'm.csv');
    if (include) form.append('include', include);
    return call('/api/csv/import', { method: 'POST', body: form });
  };
  assert.equal((await post(csv, '4')).body.imported, 6);
  assert.deepEqual((await check(csv)).items.map((i) => i.repeated), Array(6).fill('history'));
  assert.equal((await post(csv, 'x')).status, 400);
  assert.equal((await call('/api/categories')).body.filter((c) => /^transporte$/i.test(c.name)).length, 1);

  // La exportación propia se puede volver a leer aunque tenga una cuenta archivada.
  await call(`/api/accounts/${cash.id}`, { method: 'PATCH', body: { archived: true } });
  const again = await check((await call('/api/csv/export')).body);
  assert.deepEqual([again.errorCount, again.imported], [0, 0]);
  await call(`/api/accounts/${cash.id}`, { method: 'PATCH', body: { archived: false } });
  for (const t of (await call('/api/transactions?from=2026-03-02&to=2026-03-02')).body.items)
    await call('/api/transactions/' + t.id, { method: 'DELETE' });
});

test('Excel: plantilla con listas propias e importación de .xlsx', async () => {
  const { unzipSync, zipSync, strFromU8, strToU8 } = await import('fflate');
  await call('/api/accounts', { method: 'POST', body: { name: 'Ñandú & <Hijos> "1"', type: 'cash', initialBalance: '0' } });
  const response = await fetch(base + '/api/csv/template', { headers: { cookie: auth, 'x-requested-with': 'test' } });
  assert.match(response.headers.get('content-type'), /spreadsheetml\.sheet/);
  assert.match(response.headers.get('content-disposition'), /\.xlsx/);
  const template = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const part = (name) => strFromU8(template[name]);
  assert.match(part('xl/worksheets/sheet3.xml'), /Ñandú &amp; &lt;Hijos&gt; &quot;1&quot;/);
  assert.equal(part('xl/worksheets/sheet1.xml').match(/<dataValidation /g).length, 8);
  for (const [, prompt] of part('xl/worksheets/sheet1.xml').matchAll(/(?:prompt|error)="([^"]*)"/g))
    assert.ok(prompt.length <= 255, prompt);
  // Los ejemplos no se importan: la plantilla sin llenar no tiene movimientos.
  const book = (files) => Buffer.from(zipSync(files));
  assert.equal((await upload(book(template), '?dryRun=true')).status, 400);

  // Como lo guarda Excel: textos compartidos, fechas y montos numéricos, filas vacías.
  const shared = ['gasto', 'Efectivo', 'Comida', 'transferencia', 'Banco', '25/12/2026', 'Q1,234.50', 'ingreso'];
  const filled = (rows, extra = {}) => book({
    ...template,
    'xl/worksheets/sheet1.xml': strToU8(part('xl/worksheets/sheet1.xml').replace('</sheetData>', rows + '</sheetData>')),
    'xl/_rels/workbook.xml.rels': strToU8(part('xl/_rels/workbook.xml.rels')),
    'xl/sharedStrings.xml': strToU8(`<sst>${shared.map((t) => `<si><r><t>${t.slice(0, 2)}</t></r><r><t>${t.slice(2)}</t></r><rPh><t>no</t></rPh></si>`).join('')}</sst>`),
    ...extra,
  });
  const s = (ref, i) => `<c r="${ref}" t="s"><v>${i}</v></c>`;
  const n = (ref, v) => `<c r="${ref}"><v>${v}</v></c>`;
  const rows =
    `<row r="2">${n('A2', 46381)}${s('B2', 0)}${s('C2', 1)}<c r="D2"/>${n('E2', '0.30000000000000004')}${s('G2', 2)}<c r="H2" t="inlineStr"><is><t>=1+1</t></is></c></row>` +
    '<row r="3"><c r="A3" s="3"/></row>' +
    `<row r="5">${s('A5', 5)}${s('B5', 3)}${s('C5', 4)}${s('D5', 1)}<c r="E5"><f>5*2</f><v>10</v></c></row>` +
    `<row r="6">${n('A6', 46381.75)}${s('B6', 0)}${s('C6', 4)}${s('E6', 6)}</row>`;
  const rounded = filled(
    `<row r="2">${n('A2', 46381)}${s('B2', 7)}${s('C2', 1)}${n('E2', '-1.005')}</row>` +
    `<row r="3">${n('A3', 46381)}${s('B3', 3)}${s('C3', 4)}${s('D3', 1)}${n('E3', '-9.9999')}${n('F3', '-10.004')}</row>`,
  );
  const preview = (await upload(rounded, '?dryRun=true')).body;
  assert.deepEqual(preview.items.map((i) => i.amount), ['1.01', '-10.00']);
  const ok = (await upload(filled(rows), '?dryRun=true')).body;
  assert.deepEqual(
    ok.items.map((i) => [i.row, i.date, i.type, i.account, i.destination, i.amount, i.category, i.description]),
    [
      [2, '2026-12-25', 'expense', 'Efectivo', null, '-0.30', 'Comida', '=1+1'],
      [5, '2026-12-25', 'transfer', 'Banco', 'Efectivo', '-10.00', '', ''],
      [6, '2026-12-25', 'expense', 'Banco', null, '-1234.50', '', ''],
    ],
  );
  const bad = (await upload(filled(`<row r="7">${n('A7', 46381)}${s('B7', 0)}${s('C7', 2)}${n('E7', 1)}</row>`), '?dryRun=true')).body;
  assert.deepEqual([bad.errorCount, bad.errors[0].row], [1, 7]);
  const empty = (await upload(filled(`<row r="3">${s('B3', 0)}</row>`), '?dryRun=true')).body;
  assert.deepEqual(empty.errors[0].errors.slice().sort(), ['falta el monto', 'falta la cuenta', 'falta la fecha']);
  // El calendario 1904 de algunos libros de Mac desplaza las fechas.
  const mac = filled(`<row r="2">${n('A2', 46381 - 1462)}${s('B2', 0)}${s('C2', 1)}${n('E2', 1)}</row>`, {
    'xl/workbook.xml': strToU8(part('xl/workbook.xml').replace('<bookViews>', '<workbookPr date1904="1"/><bookViews>')),
  });
  assert.equal((await upload(mac, '?dryRun=true')).body.items[0].date, '2026-12-25');

  for (const [file, message] of [
    [Buffer.from('d0cf11e0a1b11ae1', 'hex'), /contraseña/],
    [Buffer.from('504b030400', 'hex'), /No se pudo leer el Excel/],
    [book({ 'a.txt': strToU8('x') }), /No se pudo leer el Excel/],
    [book({ ...template, 'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>') }), /encabezados/],
  ]) {
    const r = await upload(file, '?dryRun=true');
    assert.equal(r.status, 400);
    assert.match(r.body.message, message);
  }
});

test('deshacer una importación: movimientos, categorías, ediciones y propietario', async () => {
  const head = 'fecha,tipo,cuenta,cuenta_destino,monto,monto_destino,categoria,descripcion\n';
  const post = (csv, name) => {
    const form = new FormData();
    form.append('file', new Blob([csv]), name);
    return call('/api/csv/import', { method: 'POST', body: form });
  };
  const imports = async () => (await call('/api/csv/imports')).body;
  const names = async () => (await call('/api/categories')).body.map((c) => c.name);
  const before = await balances();
  const count = (await call('/api/transactions')).body.total;
  const older = (await imports()).length;

  assert.equal((await post(head +
    '2026-04-01,gasto,Banco,,7,,Undo A,uno\n2026-04-02,gasto,Banco,,8,,Undo B,dos\n' +
    '2026-04-03,transferencia,Banco,Efectivo,9,,,tres\n2026-04-04,gasto,Banco,,1,,Undo C,cuatro\n', 'año ñ.csv')).body.imported, 4);
  // Un archivo donde todo es repetido no deja una importación vacía.
  assert.equal((await post(head + '2026-04-01,gasto,Banco,,7,,Undo A,uno\n', 'x.csv')).body.imported, 0);
  let [item, ...rest] = await imports();
  assert.equal(rest.length, older);
  assert.deepEqual([item.filename, item.total, item.remaining, item.edited, item.adjusted], ['año ñ.csv', 4, 4, 0, false]);

  const list = (await call('/api/transactions?from=2026-04-01&to=2026-04-30')).body.items;
  const find = (d) => list.find((t) => t.description === d);
  const { id, ...edit } = find('uno');
  assert.equal((await call('/api/transactions/' + id, { method: 'PUT', body: { ...edit, amount: '70' } })).status, 200);
  await call('/api/transactions/' + find('cuatro').id, { method: 'DELETE' });
  // Undo B también se usa en un movimiento propio, así que debe conservarse.
  const own = (await tx({ type: 'expense', accountId: bank.id, amount: '1', category: 'Undo B' })).body;
  [item] = await imports();
  assert.deepEqual([item.remaining, item.edited], [3, 1]);

  // Otro usuario no la ve ni la puede deshacer.
  const mine = auth;
  assert.equal((await call('/auth/users', { method: 'POST', body: { username: 'otra', password: 'otra-clave-de-prueba' } })).status, 201);
  auth = await login('otra', 'otra-clave-de-prueba');
  assert.deepEqual(await imports(), []);
  assert.equal((await call('/api/csv/imports/' + item.id, { method: 'DELETE' })).status, 404);
  auth = mine;

  const done = await call('/api/csv/imports/' + item.id, { method: 'DELETE' });
  assert.deepEqual([done.status, done.body], [200, { deleted: 3 }]);
  assert.equal((await call('/api/csv/imports/' + item.id, { method: 'DELETE' })).status, 404);
  assert.deepEqual((await names()).filter((n) => n.startsWith('Undo')), ['Undo B']);
  await call('/api/transactions/' + own.id, { method: 'DELETE' });
  assert.deepEqual(await balances(), before);
  assert.equal((await call('/api/transactions')).body.total, count);
});

test('exportar por cuenta y fechas', async () => {
  const ids = [];
  for (const data of [
    { type: 'expense', accountId: bank.id, amount: '1', date: '2026-05-01', description: 'E1' },
    { type: 'transfer', accountId: bank.id, destinationAccountId: cash.id, amount: '2', date: '2026-05-31', description: 'E2' },
    { type: 'expense', accountId: cash.id, amount: '3', date: '2026-06-01', description: 'E3' },
  ]) ids.push((await tx(data)).body.id);
  const get = async (query) => {
    const res = await fetch(base + '/api/csv/export?' + query, { headers: { cookie: auth, 'x-requested-with': 'test' } });
    const text = await res.text();
    return { status: res.status, found: text.match(/\bE\d\b/g) ?? [], rows: text.trim().split('\n').length - 1, name: res.headers.get('content-disposition') };
  };
  const may = await get('from=2026-05-01&to=2026-05-31');
  assert.deepEqual([may.found, may.rows, may.name], [['E1', 'E2'], 2, 'attachment; filename="movimientos-2026-05-01-a-2026-05-31.csv"']);
  // La transferencia aparece también al filtrar por la cuenta que recibe.
  const received = await get(`accountId=${cash.id}&from=2026-05-01&to=2026-06-30`);
  assert.deepEqual(received.found, ['E2', 'E3']);
  assert.match(received.name, /movimientos-efectivo-2026-05-01-a-2026-06-30\.csv/);
  assert.deepEqual((await get(`accountId=${bank.id}&from=2026-05-02&to=2026-06-30`)).found, ['E2']);
  assert.match((await get('from=2026-06-01')).name, /movimientos-desde-2026-06-01\.csv/);
  // El conteo que muestra la pantalla coincide con las filas del archivo.
  for (const query of ['', `accountId=${cash.id}`, 'to=2026-05-31'])
    assert.equal((await get(query)).rows, (await call('/api/transactions?limit=1&' + query)).body.total);
  for (const query of ['from=2026-02-30', 'from=2026-06-02&to=2026-06-01', 'accountId=x'])
    assert.equal((await get(query)).status, 400, query);
  assert.equal((await get('accountId=' + crypto.randomUUID())).status, 404);
  for (const id of ids) await call('/api/transactions/' + id, { method: 'DELETE' });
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
    const ledger = await vite.ssrLoadModule('/src/core/sync/ledger.ts');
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

test('History Mode solo sirve la interfaz para rutas de navegación', async () => {
  for (const route of ['/', '/cuentas', '/cuentas/' + bank.id, '/movimientos?category=Comida&currency=GTQ', '/archivos/']) {
    const page = await fetch(base + route);
    assert.equal(page.status, 200, route);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(await page.text(), /id="app"/);
  }
  for (const route of ['/api/accounts', '/api/sync', '/auth/me']) {
    assert.equal((await fetch(base + route)).status, 401);
  }
  assert.equal((await call('/api/no-existe')).status, 404);
  assert.equal((await call('/movimientos', { method: 'POST' })).status, 404);
  assert.equal((await call('/assets/no-existe.js')).status, 404);
});

test('sincronización incremental: altas, cambios, bajas, reintentos y copia completa', async () => {
  const vite = await createServer({
    configFile: false, root: 'frontend', logLevel: 'error', appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
  });
  try {
    const { reconcile } = await vite.ssrLoadModule('/src/core/sync/reconcile.ts');
    const { read, apply } = await vite.ssrLoadModule('/src/core/sync/ledger.ts');
    const pull = async (cursor) => {
      const r = await call('/api/sync' + (cursor ? '?since=' + cursor : ''));
      assert.equal(r.status, 200);
      return r.body;
    };
    globalThis.location ??= { origin: base };
    let local = await pull();
    assert.ok(local.cursor);
    assert.equal((await call('/api/sync?since=bad')).status, 400);
    assert.equal((await pull(crypto.randomUUID())).changed, undefined);
    const empty = await pull(local.cursor);
    assert.deepEqual(empty.transactions, []);
    assert.equal(empty.cursor, local.cursor);
    const account = (await call('/api/accounts', { method: 'POST', body: { name: 'Delta', type: 'bank' } })).body;
    const data = { type: 'expense', date: '2026-12-05', accountId: account.id, amount: '1.25', category: 'Delta café' };
    const movement = (await tx(data)).body;
    const first = await pull(local.cursor);
    assert.deepEqual(first.transactions.map(t => t.id), [movement.id]);
    assert.deepEqual(first.accounts.map(a => a.id), [account.id]);
    assert.deepEqual(first.categories.map(c => c.name), ['Delta café']);
    local = reconcile(local, first, []);
    const path = '/api/transactions/' + movement.id;
    assert.equal((await call(path, { method: 'PUT', body: { ...data, amount: '2.01' } })).status, 200);
    const delta = await pull(local.cursor);
    assert.deepEqual(delta.transactions.map(t => t.amount), ['-2.01']);
    assert.deepEqual(delta.accounts, []);
    local = reconcile(local, delta, []);
    const op = { ownerId: local.ownerId, opId: crypto.randomUUID(), resource: 'accounts',
      id: account.id, method: 'PATCH', payload: { balance: '10.00', expectedBalance: '-2.01', reason: 'Revisión' } };
    apply(local, op);
    for (let i=0; i<2; i++)
      assert.equal((await call('/api/sync', { method: 'POST', body: op })).status, 201);
    const patch = await pull(local.cursor);
    assert.equal(patch.adjustments.length, 1);
    local = reconcile(local, patch, [op]);
    assert.equal(local.adjustments.filter(a => a.accountId === account.id).length, 1);
    assert.deepEqual(read(local, '/api/accounts'), (await call('/api/accounts')).body);
    assert.deepEqual(read(local, '/api/dashboard?month=2026-12'), (await call('/api/dashboard?month=2026-12')).body);
    assert.equal((await call(path, { method: 'DELETE' })).status, 204);
    const deleted = await pull(local.cursor);
    assert.deepEqual(deleted.changed.transactions, [movement.id]);
    assert.deepEqual(deleted.transactions, []);
    local = reconcile(local, deleted, []);
    assert.deepEqual(read(local, '/api/accounts'), (await call('/api/accounts')).body);
    assert.equal(local.transactions.some(t => t.id === movement.id), false);
    const full = await pull();
    const byId = (a,b) => a.id.localeCompare(b.id);
    assert.deepEqual(local.transactions.sort(byId), full.transactions.sort(byId));
    assert.throws(() => reconcile(local, { ...full, ownerId: 'otra' }, []));
  } finally { await vite.close(); }
});

test('la sincronización registra la importación, el cambio de nombre y la reversión', async () => {
  const before = (await call('/api/sync')).body;
  const since = async cursor => (await call('/api/sync?since=' + cursor)).body;
  const csv = 'fecha,tipo,cuenta,monto,categoria\n2026-12-09,gasto,Banco,15.55,Prueba incremental\n';
  assert.equal((await upload(csv)).body.imported, 1);
  const item = (await call('/api/csv/imports')).body[0];
  const added = await since(before.cursor);
  assert.equal(added.transactions.length, 1);
  const { id, ...category } = added.categories[0];
  const renamed = await call('/api/categories/' + id, {
    method: 'PUT', body: { ...category, name: 'Cambio incremental' },
  });
  assert.equal(renamed.status, 200);
  const change = await since(added.cursor);
  assert.equal(change.transactions[0].category, 'Cambio incremental');
  assert.equal(change.categories[0].id, id);
  assert.equal((await call('/api/csv/imports/' + item.id, { method: 'DELETE' })).status, 200);
  const removed = await since(change.cursor);
  assert.deepEqual(removed.changed.transactions, [added.transactions[0].id]);
  assert.deepEqual(removed.transactions, []);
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
 const foreignCursor=(await call('/api/sync')).body.cursor
 const isolated=(await other('/api/sync?since='+foreignCursor)).body
 assert.equal(isolated.changed, undefined)
 assert.equal(isolated.accounts.length,1)
 assert.deepEqual(isolated.transactions,[])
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
