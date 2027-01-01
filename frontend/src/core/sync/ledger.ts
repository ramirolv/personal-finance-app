import { summaryPeriod, summarize } from '../../../../src/shared/summary';
import { fromCents as decimal, toCents } from '../../../../src/shared/money';
import { validateTx } from '../../../../src/shared/transactions';
import { validLogo } from '../../../../src/shared/logo';
import {
  today,
  type Account,
  type Category,
  type Entry,
  type Statement,
  type Tx,
} from '../../shared/types';
export interface Ledger {
  cursor?: string;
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
function cents(value: string) {
  const parsed = toCents(value);
  if (parsed === null) throw Error('Revisa el monto y usa hasta dos decimales.');
  return parsed;
}
const amount = (value: string) => decimal(cents(value));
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
  const period = summaryPeriod(month, today());
  const units = new Map(l.accounts.map((a) => [a.id, a.currency]));
  const flows = [];
  const spending = [];
  for (const t of l.transactions) {
    if (t.type === 'transfer' || t.date > period.cutoff || t.date < period.months[0] + '-01')
      continue;
    const currency = units.get(t.accountId)!;
    const total = Math.abs(cents(t.amount));
    flows.push({ currency, month: t.date.slice(0, 7), type: t.type, total });
    if (t.type === 'expense' && t.date.startsWith(month))
      spending.push({ currency, category: t.category ?? '', total });
  }
  return summarize(period, balances(l, period.cutoff), flows, spending);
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
    .sort(
      (a, b) =>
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
    const previous = old as Tx | undefined;
    const usable = l.accounts.filter(
      (a) => !a.archived || a.id === previous?.accountId || a.id === previous?.destinationAccountId,
    );
    const { data, errors } = validateTx(
      { ...p, category: category?.name ?? p.category },
      new Map(usable.map((a) => [a.id, a])),
    );
    if (!data) throw Error(errors.join('. '));
    row = {
      ...data,
      id,
      amount: decimal(data.amount),
      destinationAmount: data.destinationAmount === null ? null : decimal(data.destinationAmount),
      createdAt: previous?.createdAt ?? stamp(),
      categoryId: category?.id ?? null,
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
