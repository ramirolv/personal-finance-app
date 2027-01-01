import { validLogo } from '../../../src/logo';
import { today, type Account, type Category, type Entry, type Statement, type Tx } from '../types';
export interface Ledger {
  ownerId: string;
  settings: { currency: string; currencies: string[]; timeZone: string };
  accounts: Account[];
  categories: Category[];
  transactions: Tx[];
  adjustments: {
    id?: string;
    accountId: string;
    day: string;
    date: string;
    reason: string;
    previous: string;
    target: string;
  }[];
}
export type Resource = 'transactions' | 'accounts' | 'categories';
export interface Change {
  skipped?: boolean;
  ownerId: string;
  opId: string;
  id: string;
  method: string;
  resource: Resource;
  payload: Record<string, string | boolean>;
  before?: object;
}
const cents = (v: string) => Math.round(Number(v) * 100);
const decimal = (v: number) => (v / 100).toFixed(2);
function amount(v: string, positive = false) {
  if (!/^-?\d{1,10}(\.\d{1,2})?$/.test(v)) throw Error('Revisa el monto y usa hasta dos decimales.');
  const value = cents(v);
  if (positive && value <= 0) throw Error('Revisa el monto y usa hasta dos decimales.');
  return decimal(value);
}
function txAmount(v: string, type: Tx['type']) {
  const value = cents(amount(v));
  if (value === 0) throw Error('Revisa el monto y usa hasta dos decimales.');
  if (type === 'income') {
    if (value < 0) throw Error('El monto de un ingreso debe ser positivo.');
    return decimal(value);
  }
  // Gastos y origen de transferencias se almacenan como negativo.
  return decimal(value > 0 ? -value : value);
}
// Mismo formato que el servidor (microsegundos) para ordenar como texto.
const stamp = () => new Date().toISOString().replace('Z', '000Z');
type Line = Omit<Entry, 'amount' | 'previous' | 'balance'> & { at: string; value: number };
/** Efecto de cada operación sobre una cuenta; equivale a ENTRIES en el servidor. */
function entries(l: Ledger, account: string) {
  const lines: Line[] = [];
  for (const t of l.transactions) {
    const line = {
      id: t.id,
      kind: t.type,
      date: t.date,
      at: t.createdAt ?? '',
      description: t.description ?? '',
    };
    if (t.accountId === account)
      lines.push({
        ...line,
        value: cents(t.amount),
        counterpartId: t.destinationAccountId,
        categoryId: t.categoryId,
        category: t.category ?? '',
      });
    if (t.destinationAccountId === account)
      lines.push({
        ...line,
        value: cents(t.destinationAmount!),
        counterpartId: t.accountId,
        categoryId: null,
        category: '',
      });
  }
  for (const a of l.adjustments)
    if (a.accountId === account)
      lines.push({
        id: a.id ?? a.date,
        kind: 'adjustment',
        date: a.day,
        at: a.date,
        value: cents(a.target) - cents(a.previous),
        counterpartId: null,
        categoryId: null,
        category: '',
        description: a.reason,
      });
  return lines;
}
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function statement(l: Ledger, id: string, start: number, limit: number): Statement {
  const account = l.accounts.find((a) => a.id === id);
  if (!account) throw Error('La cuenta ya no existe.');
  let total = cents(account.initialBalance);
  const items = entries(l, id)
    .sort((a, b) => compare(a.date, b.date) || compare(a.at, b.at) || compare(a.id, b.id))
    .map(({ at, value, ...line }): Entry => {
      const previous = total;
      total += value;
      return {
        ...line,
        amount: decimal(value),
        previous: decimal(previous),
        balance: decimal(total),
      };
    })
    .reverse();
  const end = start + limit;
  return {
    initialBalance: account.initialBalance,
    items: items.slice(start, end),
    nextCursor: end < items.length ? String(end) : null,
  };
}
function balances(l: Ledger, day = today()) {
  const totals = new Map(l.accounts.map((a) => [a.id, cents(a.initialBalance)]));
  function add(id: string, n: number) {
    totals.set(id, (totals.get(id) ?? 0) + n);
  }
  for (const t of l.transactions)
    if (t.date <= day) {
      add(t.accountId, cents(t.amount));
      if (t.destinationAccountId) add(t.destinationAccountId, cents(t.destinationAmount!));
    }
  for (const a of l.adjustments)
    if (a.day <= day) add(a.accountId, cents(a.target) - cents(a.previous));
  return l.accounts.map((a) => ({ ...a, balance: decimal(totals.get(a.id)!) }));
}
function dashboard(l: Ledger, month: string) {
  const [y, m] = month.split('-').map(Number);
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const cutoff = end < today() ? end : today();
  const accounts = balances(l, cutoff).filter((a) => !a.archived);
  const units = new Map(l.accounts.map((a) => [a.id, a.currency]));
  const months = Array.from({ length: 6 }, (_, i) =>
    new Date(Date.UTC(y, m - 6 + i, 1)).toISOString().slice(0, 7),
  );
  const flows = l.transactions.filter(
    (t) => t.type !== 'transfer' && t.date <= cutoff && t.date >= months[0] + '-01',
  );
  const currencies = [
    ...new Set([...accounts.map((a) => a.currency), ...flows.map((t) => units.get(t.accountId)!)]),
  ]
    .sort()
    .map((currency) => {
      const rows = flows.filter((t) => units.get(t.accountId) === currency);
      const sum = (mo: string, type: string) =>
        rows.reduce(
          (n, t) =>
            n + (t.type === type && t.date.startsWith(mo) ? Math.abs(cents(t.amount)) : 0),
          0,
        );
      const byName = new Map<string, number>();
      for (const t of rows)
        if (t.type === 'expense' && t.date.startsWith(month)) {
          const name = t.category || 'Sin categoría';
          byName.set(name, (byName.get(name) || 0) + Math.abs(cents(t.amount)));
        }
      return {
        currency,
        balance: decimal(
          accounts.reduce((n, a) => n + (a.currency === currency ? cents(a.balance) : 0), 0),
        ),
        income: decimal(sum(month, 'income')),
        expense: decimal(sum(month, 'expense')),
        net: decimal(sum(month, 'income') - sum(month, 'expense')),
        trend: months.map((month) => ({
          month,
          income: decimal(sum(month, 'income')),
          expense: decimal(sum(month, 'expense')),
        })),
        categories: [...byName]
          .sort((a, b) => b[1] - a[1])
          .map(([category, n]) => ({ category, total: decimal(n) })),
      };
    });
  return { month, cutoff, accounts, currencies };
}
export function read(l: Ledger, path: string) {
  const { pathname, searchParams: q } = new URL(path, location.origin);
  if (pathname === '/api/accounts/settings') return l.settings;
  if (pathname === '/api/accounts') return balances(l);
  if (pathname.endsWith('/adjustments'))
    return l.adjustments.filter((a) => a.accountId === pathname.split('/')[3]);
  if (pathname.endsWith('/statement'))
    return statement(
      l,
      pathname.split('/')[3],
      Number(q.get('cursor')),
      Number(q.get('limit') || 50),
    );
  if (pathname === '/api/categories') return l.categories;
  if (pathname === '/api/dashboard') return dashboard(l, q.get('month') || today().slice(0, 7));
  const category = q.get('category');
  const currency = q.get('currency');
  const sources = currency
    ? new Set(l.accounts.filter((a) => a.currency === currency).map((a) => a.id))
    : null;
  const account = q.get('accountId'),
    term = q.get('q')?.toLowerCase() || '';
  const rows = l.transactions
    .filter(
      (t) =>
        (!sources || sources.has(t.accountId)) &&
        (!category || (t.type !== 'transfer' && (t.category || 'Sin categoría') === category)) &&
        (!account || t.accountId === account || t.destinationAccountId === account) &&
        (!q.get('type') || t.type === q.get('type')) &&
        t.date >= (q.get('from') || '') &&
        t.date <= (q.get('to') || '9999') &&
        [t.category, t.description].some((v) => (v || '').toLowerCase().includes(term)),
    )
    .sort((a, b) => 
        compare(b.date, a.date) ||
        compare(b.createdAt ?? '', a.createdAt ?? '') ||
        compare(b.id, a.id),
    );
  const start = Number(q.get('cursor')),
    end = start + Number(q.get('limit') || 25);
  return { items: rows.slice(start, end), nextCursor: end < rows.length ? String(end) : null };
}

export function apply(l: Ledger, op: Change) {
  const { id, resource, method, payload } = op;
  const rows: (Account | Category | Tx)[] = l[resource];
  const index = rows.findIndex((r) => r.id === id);
  const old = rows[index];
  if (!old && method !== 'POST') throw Error('El registro ya no existe.');
  if (old) {
    op.before = { ...old };
    if ('balance' in op.before) Reflect.deleteProperty(op.before, 'balance');
    // El servidor compara con la vista pública, que no incluye la fecha de creación.
    Reflect.deleteProperty(op.before, 'createdAt');
  }
  if (method === 'DELETE') {
    if (
      resource === 'accounts' &&
      (l.transactions.some((t) => t.accountId === id || t.destinationAccountId === id) ||
        l.adjustments.some((a) => a.accountId === id))
    )
      throw Error('La cuenta tiene movimientos. Puedes archivarla.');
    rows.splice(index, 1);
    return;
  }
  const p = payload as Record<string, string>;
  let row: Category | Account | Tx;
  if (resource === 'transactions') {
    const transfer = p.type === 'transfer';
    const category =
      !transfer && p.categoryId
        ? l.categories.find((c) => c.id === p.categoryId && c.type === p.type)
        : undefined;
    if (p.categoryId && !transfer && !category) throw Error('Revisa la categoría.');
    const source = l.accounts.find((a) => a.id === p.accountId),
      dest = l.accounts.find((a) => a.id === p.destinationAccountId);
    if (!source || (transfer && (!dest || dest === source))) throw Error('Revisa las cuentas.');
    const txAmountValue = txAmount(p.amount, p.type as Tx['type']);
    row = {
      id,
      type: p.type as Tx['type'],
      accountId: p.accountId,
      date: p.date,
      amount: txAmountValue,
      createdAt: (old as Tx)?.createdAt ?? stamp(),
      description: p.description?.trim() || '',
      categoryId: category?.id || null,
      category: category?.name || '',
      destinationAccountId: transfer ? dest!.id : null,
      destinationAmount: transfer
        ? amount(
            source.currency === dest!.currency
              ? decimal(Math.abs(cents(txAmountValue)))
              : p.destinationAmount,
            true,
          )
        : null,
    };
  } else {
    const name = (p.name ?? (old as Account)?.name)?.trim();
    if (
      !name ||
      rows.some(
        (r) =>
          'name' in r &&
          r.id !== id &&
          r.name.toLowerCase() === name.toLowerCase() &&
          (resource === 'accounts' || r.type === p.type),
      )
    )
      throw Error('Escribe un nombre único.');
    if (resource === 'categories') {
      row = { ...payload, id, name } as Category;
      for (const t of l.transactions) if (t.categoryId === id) t.category = name;
    } else {
      const current = balances(l).find((a) => a.id === id);
      const logoUrl = p.logoUrl?.trim() ?? current?.logoUrl;
      if (logoUrl && !validLogo(logoUrl)) throw Error('Usa un enlace HTTPS público para el logo.');
      const initialBalance = current?.initialBalance ?? amount(p.initialBalance || '0');
      row = {
        id,
        name,
        ...(logoUrl ? { logoUrl } : {}),
        type: (p.type || current?.type) as Account['type'],
        currency: current?.currency || p.currency || l.settings.currency,
        initialBalance,
        balance: current?.balance ?? initialBalance,
        archived: Boolean(payload.archived ?? current?.archived),
      };
      if (current && p.balance !== undefined) {
        if (amount(p.expectedBalance) !== current.balance || current.archived)
          throw Error('Revisa el saldo de la cuenta.');
        l.adjustments.unshift({
          id: op.opId,
          accountId: id,
          day: today(),
          date: stamp(),
          previous: current.balance,
          target: amount(p.balance),
          reason: p.reason,
        });
      }
    }
  }
  if (old) rows[index] = row;
  else rows.unshift(row);
  return row;
}
