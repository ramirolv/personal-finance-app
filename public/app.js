'use strict';
const $ = (s) => document.querySelector(s);
const TYPES = { income: 'Ingreso', expense: 'Gasto', transfer: 'Transferencia' };
const ACCOUNT_TYPES = { bank: 'Banco', savings: 'Ahorro', cash: 'Efectivo', credit: 'Tarjeta de crédito', other: 'Otra' };
const state = { accounts: [], page: 1, editTx: null, editAccount: null, dashboard: null };

function updateConnectionStatus() {
  $('#connection-status').hidden = navigator.onLine;
}

window.addEventListener('online', updateConnectionStatus);
window.addEventListener('offline', updateConnectionStatus);
updateConnectionStatus();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch((error) => {
      console.warn('No se pudo activar el modo instalable', error);
    });
  });
}

// Todo texto del usuario entra por textContent: nunca se usa innerHTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'X-Requested-With': 'fetch', 'X-Web-Session': '1' };
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const res = await fetch(path, { method, headers, body });
  if (res.status === 401 && !$('#workspace').hidden) location.reload();
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error([].concat(data.message ?? res.statusText).join('. '));
    error.data = data;
    throw error;
  }
  return data;
}

let timer, previousNotice;
function notify(text) {
  const box = document.querySelector('dialog[open] .notice') || $('#message');
  if (previousNotice) previousNotice.hidden = true;
  previousNotice = box;
  box.textContent = text;
  box.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => (box.hidden = true), 5000);
}
const run = (fn) => async (...args) => {
  try { await fn(...args); } catch (e) { notify(e.message); }
};

const money = (value, currency) =>
  new Intl.NumberFormat('es-GT', { style: 'currency', currency }).format(Number(value));
const account = (id) => state.accounts.find((a) => a.id === id);
const localDate = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function table(target, headers, rows, numeric = []) {
  const cell = (tag, content, i) => el(tag, { className: numeric.includes(i) ? 'num' : '' }, content);
  $(target).replaceChildren(
    el('thead', {}, el('tr', {}, ...headers.map((h, i) => cell('th', h, i)))),
    el('tbody', {}, ...(rows.length
      ? rows.map((r) => el('tr', {}, ...r.map((c, i) => cell('td', c, i))))
      : [el('tr', {}, el('td', { colSpan: headers.length }, 'Sin datos'))])),
  );
  if (target === '#tx-table') {
    rows.forEach((row, i) => {
      const type = Object.keys(TYPES).find(key => TYPES[key] === row[1]);
      $(target).tBodies[0].rows[i].dataset.kind = type;
    });
  }
}

const action = (label, fn) => el('button', { type: 'button', onclick: run(fn) }, label);

function fillSelect(select, accounts, first) {
  const current = select.value;
  select.replaceChildren(
    ...(first ? [new Option(first, '')] : []),
    ...accounts.map((a) => new Option(`${a.name} (${a.currency})`, a.id)),
  );
  if ([...select.options].some((o) => o.value === current)) select.value = current;
}

async function loadAccounts() {
  state.accounts = await api('/api/accounts');
  const editing = state.editTx;
  const usable = state.accounts.filter((a) =>
    !a.archived || a.id === editing?.accountId || a.id === editing?.destinationAccountId);
  const form = $('#tx-form');
  fillSelect(form.accountId, usable);
  fillSelect(form.destinationAccountId, usable);
  fillSelect($('#tx-filters').accountId, state.accounts, 'Todas');
  toggleTransfer();
  table('#acc-table', ['Cuenta', 'Tipo', 'Moneda', 'Saldo', 'Acciones'], state.accounts.map((a) => [
    a.archived ? `${a.name} (archivada)` : a.name, ACCOUNT_TYPES[a.type], a.currency, money(a.balance, a.currency),
    el('div', {},
      action('Editar', () => showAccount(a)),
      action(a.archived ? 'Reactivar' : 'Archivar', async () => {
        await api(`/api/accounts/${a.id}`, { method: 'PATCH', body: { archived: !a.archived } });
        await loadAccounts();
      }),
      action('Borrar', async () => {
        if (!confirm(`¿Borrar la cuenta "${a.name}"?`)) return;
        await api(`/api/accounts/${a.id}`, { method: 'DELETE' });
        await loadAccounts();
      })),
  ]), [3]);
}

function editAccount(a) {
  const form = $('#acc-form');
  state.editAccount = a?.id ?? null;
  form.reset();
  if (a) for (const key of ['name', 'type', 'currency', 'initialBalance']) form[key].value = a[key];
  form.currency.disabled = !!a;
  $('#acc-title').textContent = a ? 'Editar cuenta' : 'Nueva cuenta';
  $('#acc-cancel').hidden = !a;
}

function toggleTransfer() {
  const form = $('#tx-form');
  const transfer = form.type.value === 'transfer';
  const from = account(form.accountId.value);
  const to = account(form.destinationAccountId.value);
  const fx = transfer && !!from && !!to && from.currency !== to.currency;
  form.querySelector('[data-transfer]').hidden = !transfer;
  form.querySelector('[data-fx]').hidden = !fx;
  form.destinationAccountId.required = transfer;
  form.destinationAmount.required = fx;
}

async function editTx(tx) {
  const form = $('#tx-form');
  state.editTx = tx;
  await loadAccounts();
  form.reset();
  if (tx) {
    for (const key of ['type', 'date', 'accountId', 'destinationAccountId', 'amount', 'destinationAmount', 'category', 'description']) {
      if (tx[key] !== null) form[key].value = tx[key];
    }

  } else form.date.value = localDate();
  $('#tx-title').textContent = tx ? 'Editar movimiento' : 'Nuevo movimiento';
  $('#tx-cancel').hidden = !tx;
  toggleTransfer();
}

async function loadTransactions() {
  const params = new URLSearchParams([...new FormData($('#tx-filters'))].filter(([, v]) => v));
  params.set('page', state.page);
  params.set('limit', 25);
  const { items, total, limit } = await api(`/api/transactions?${params}`);
  const pages = Math.max(1, Math.ceil(total / limit));
  if (state.page > pages) { state.page = pages; return loadTransactions(); }
  table('#tx-table', ['Fecha', 'Tipo', 'Cuenta', 'Categoría', 'Descripción', 'Monto', 'Acciones'], items.map((t) => {
    const from = account(t.accountId);
    const to = account(t.destinationAccountId);
    const sign = { income: '+', expense: '−', transfer: '' }[t.type];
    let amount = sign + money(t.amount, from.currency);
    if (to && to.currency !== from.currency) amount += ` → ${money(t.destinationAmount, to.currency)}`;
    return [
      t.date, TYPES[t.type], to ? `${from.name} → ${to.name}` : from.name, t.category, t.description, amount,
      el('div', {},
        action('Editar', () => showMovement(t)),
        action('Borrar', async () => {
          if (!confirm('¿Borrar este movimiento?')) return;
          await api(`/api/transactions/${t.id}`, { method: 'DELETE' });
          if (state.editTx?.id === t.id) await editTx(null);
          await loadTransactions();
        })),
    ];
  }), [5]);
  $('#page-info').textContent = `Página ${state.page} de ${pages} · ${total} ${total === 1 ? 'movimiento' : 'movimientos'}`;
  $('#prev').disabled = state.page <= 1;
  $('#next').disabled = state.page >= pages;
}

async function loadDashboard() {
  state.dashboard = await api(`/api/dashboard?month=${$('#month').value}`);
  const select = $('#currency');
  const current = select.value;
  select.replaceChildren(...state.dashboard.currencies.map((c) => new Option(c.currency, c.currency)));
  if ([...select.options].some((o) => o.value === current)) select.value = current;
  renderDashboard();
}

function renderDashboard() {
  const code = $('#currency').value || 'GTQ';
  const data = state.dashboard.currencies.find((c) => c.currency === code)
    ?? { balance: 0, income: 0, expense: 0, net: 0, trend: [], categories: [] };
  for (const key of ['balance', 'income', 'expense', 'net']) $(`#t-${key}`).textContent = money(data[key], code);

  const max = Math.max(1, ...data.trend.flatMap((t) => [Number(t.income), Number(t.expense)]));
  const bar = (cls, value, label) => {
    const node = el('div', { className: cls, title: `${label}: ${money(value, code)}` });
    node.style.height = `${(Number(value) / max) * 100}%`;
    return node;
  };
  $('#trend').replaceChildren(...data.trend.map((t) => el('div', {},
    el('div', { className: 'bars' },
      bar('income', t.income, `Ingresos ${t.month}`), bar('expense', t.expense, `Gastos ${t.month}`)),
    el('small', {}, new Date(`${t.month}-15`).toLocaleDateString('es-GT', { month: 'short' })))));
  table('#trend-table', ['Mes', 'Ingresos', 'Gastos'],
    data.trend.map((t) => [t.month, money(t.income, code), money(t.expense, code)]), [1, 2]);

  const top = Number(data.categories[0]?.total ?? 1);
  $('#categories').replaceChildren(...(data.categories.length ? data.categories.map((c) => {
    const line = el('div', { className: 'expense' });
    line.style.width = `${(Number(c.total) / top) * 100}%`;
    return el('div', { className: 'category' },
      el('p', {}, el('span', {}, c.category), el('span', { className: 'num' }, money(c.total, code))), line);
  }) : [el('p', {}, 'Sin gastos este mes')]));

  $('#first').hidden = state.accounts.length > 0;
  $('#balances').hidden = !state.dashboard.accounts.length;
  table('#balances', ['Cuenta', 'Saldo'],
    state.dashboard.accounts.map((a) => [a.name, money(a.balance, a.currency)]), [1]);
}

const loaders = {
  resumen: loadDashboard,
  movimientos: async () => {
    await loadAccounts();
    const list = await api('/api/dashboard?month=' + localDate().slice(0, 7));
    $('#category-list').replaceChildren(...[...new Set(list.currencies.flatMap((c) => c.categories.map((x) => x.category)))]
      .filter((c) => c !== 'Sin categoría').map((c) => new Option(c)));
    await loadTransactions();
  },
  cuentas: loadAccounts,
  csv: async () => {},
};

document.querySelectorAll('nav [data-tab]').forEach((button) => {
  button.onclick = run(async () => {
    document.querySelectorAll('main > section').forEach((s) => (s.hidden = s.id !== button.dataset.tab));
    document.querySelectorAll('nav [data-tab]').forEach((b) => b.removeAttribute('aria-current'));
    button.setAttribute('aria-current', 'page');
    window.scrollTo(0, 0);
    await loaders[button.dataset.tab]();
  });
});

$('#month').value = localDate().slice(0, 7);
$('#month').onchange = run(async () => { if ($('#month').value) await loadDashboard(); });
$('#currency').onchange = renderDashboard;
$('#tx-form').addEventListener('change', toggleTransfer);
function showAccount(account) {
  editAccount(account);
  $('#acc-sheet').showModal();
}

async function showMovement(tx) {
  await editTx(tx);
  if (state.dashboard) {
    const names = state.dashboard.currencies.flatMap(c => c.categories.map(item => item.category));
    $('#category-list').replaceChildren(...[...new Set(names)].filter(name => name !== 'Sin categoría').map(name => new Option(name)));
  }
  if (!$('#tx-form').accountId.options.length) {
    showAccount(null);
    notify('Crea una cuenta para registrar tu primer movimiento.');
    return;
  }
  $('#tx-sheet').showModal();
  $('#tx-form').amount.focus();
}

for (const sheet of document.querySelectorAll('dialog')) {
  sheet.append(el('p', { className: 'notice', role: 'alert', hidden: true }));
  sheet.querySelectorAll('.close, [id$="-cancel"]').forEach(button => {
    button.onclick = () => sheet.close();
  });
  sheet.onclose = () => {
    sheet.querySelector('.notice').hidden = true;
    state.editTx = null;
    state.editAccount = null;
  };
}
$('#add').onclick = $('#new-tx').onclick = run(() => showMovement(null));
$('#first').onclick = $('#new-acc').onclick = () => showAccount(null);

async function refreshView() {
  const tab = $('nav [aria-current]').dataset.tab;
  if (tab === 'resumen') await loadAccounts();
  await loaders[tab]();
}
$('#tx-filters').onsubmit = (e) => e.preventDefault();
$('#tx-filters').oninput = run(async () => { state.page = 1; await loadTransactions(); });
$('#prev').onclick = run(async () => { state.page--; await loadTransactions(); });
$('#next').onclick = run(async () => { state.page++; await loadTransactions(); });

$('#tx-form').onsubmit = run(async (e) => {
  e.preventDefault();
  const form = e.target;
  const body = Object.fromEntries(new FormData(form));
  if (body.type !== 'transfer') delete body.destinationAccountId;
  if (form.querySelector('[data-fx]').hidden) delete body.destinationAmount;
  const id = state.editTx?.id;
  await api(id ? `/api/transactions/${id}` : '/api/transactions', { method: id ? 'PUT' : 'POST', body });
  $('#tx-sheet').close();
  state.editTx = null;
  state.page = 1;
  await refreshView();
  notify('Movimiento guardado');
});

$('#acc-form').onsubmit = run(async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target));
  const id = state.editAccount;
  await api(id ? `/api/accounts/${id}` : '/api/accounts', { method: id ? 'PATCH' : 'POST', body });
  $('#acc-sheet').close();
  await refreshView();
  notify('Cuenta guardada');
});

$('#csv-form').onsubmit = run(async (e) => {
  e.preventDefault();
  const dryRun = e.submitter.value === 'check';
  $('#csv-errors').replaceChildren();
  try {
    const r = await api(`/api/csv/import?dryRun=${dryRun}`, { method: 'POST', body: new FormData(e.target) });
    notify(`${dryRun ? 'Validación correcta: se importarían' : 'Importadas'} ${r.imported} de ${r.rows} filas (${r.skipped} omitidas por existir)`);
  } catch (error) {
    $('#csv-errors').replaceChildren(...(error.data?.errors ?? []).map((x) =>
      el('li', {}, `Fila ${x.row}: ${x.errors.join(', ')}`)));
    throw error;
  }
});

async function openWorkspace() {
  try {
    await editTx(null);
    $('#access').hidden = true;
    $('#workspace').hidden = false;
    document.body.classList.remove('locked');
    await run(loadDashboard)();
  } catch (error) {
    $('#error').textContent = error.message === 'Inicia sesión para continuar' ? '' : 'No se pudo conectar. Inténtalo de nuevo.';
  }
}

$('#login').onsubmit = async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const data = new FormData(form);
    const bytes = new TextEncoder().encode(data.get('username') + ':' + data.get('password'));
    const response = await fetch('/auth/login', { method: 'POST', headers: {
      'X-Requested-With': 'fetch', Authorization: 'Basic ' + btoa(String.fromCharCode(...bytes)),
    } });
    if (response.status === 401) {
      $('#error').textContent = 'Usuario o contraseña incorrectos.';
      form.elements.password.select();
      return;
    }
    if (!response.ok) throw new Error();
    form.reset();
    await openWorkspace();
  } catch {
    $('#error').textContent = 'No se pudo conectar. Inténtalo de nuevo.';
  } finally {
    button.disabled = false;
  }
};
const sessions = 'BroadcastChannel' in window ? new BroadcastChannel('finanzas-session') : null;
function lockWorkspace() {
  $('#workspace').hidden = true;
  location.replace('/');
}
if (sessions) sessions.onmessage = lockWorkspace;

$('#logout').onclick = run(async () => {
  await api('/auth/logout', { method: 'POST' });
  sessions?.postMessage('logout');
  lockWorkspace();
});
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
openWorkspace();
