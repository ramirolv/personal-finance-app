import { fromCents, balanceCents } from './money.js';

export function summaryPeriod(month: string, today: string) {
  const [year, n] = month.split('-').map(Number);
  const end = new Date(Date.UTC(year, n, 0)).toISOString().slice(0, 10);
  const months = Array.from({ length: 6 }, (_, i) =>
    new Date(Date.UTC(year, n - 6 + i, 1)).toISOString().slice(0, 7),
  );
  return { month, months, cutoff: end < today ? end : today };
}

type Balance = { currency: string; balance: string; archived: boolean };
type Flow = { currency: string; month: string; type: string; total: number | string };
type Breakdown = {
  type: 'income' | 'expense';
  currency: string;
  category: string;
  total: number | string;
};

// PostgreSQL entrega sumas agrupadas; la copia local aporta movimientos en centavos.
export function summarize<T extends Balance>(
  { month, months, cutoff }: ReturnType<typeof summaryPeriod>,
  all: T[],
  flows: Flow[],
  breakdown: Breakdown[],
) {
  const accounts = all.filter((a) => !a.archived);
  const units = new Set([...accounts.map((a) => a.currency), ...flows.map((f) => f.currency)]);
  const totals = new Map<string, number>();
  function add(key: string, value: number) {
    totals.set(key, (totals.get(key) ?? 0) + value);
  }
  for (const a of accounts) {
    add(a.currency, balanceCents(a.balance));
  }
  for (const f of flows) add(f.currency + f.month + f.type, Number(f.total));
  const grouped = new Map<string, Map<string, number>>();
  for (const row of breakdown) {
    const key = row.currency + row.type;
    const names = grouped.get(key) ?? new Map<string, number>();
    const name = row.category || 'Sin categoría';
    names.set(name, (names.get(name) ?? 0) + Number(row.total));
    grouped.set(key, names);
  }
  const currencies = [...units].sort().map((currency) => {
    const total = (mo: string, type: string) => totals.get(currency + mo + type) ?? 0;
    const categories = (type: Breakdown['type']) =>
      [...(grouped.get(currency + type) ?? [])]
        .sort(([a, x], [b, y]) => y - x || a.localeCompare(b, 'es'))
        .map(([category, sum]) => ({ category, total: fromCents(sum) }));
    const income = total(month, 'income');
    const expense = total(month, 'expense');
    return {
      currency,
      balance: fromCents(totals.get(currency) ?? 0),
      income: fromCents(income),
      expense: fromCents(expense),
      net: fromCents(income - expense),
      trend: months.map((mo) => ({
        month: mo,
        income: fromCents(total(mo, 'income')),
        expense: fromCents(total(mo, 'expense')),
      })),
      categories: categories('expense'),
      incomeCategories: categories('income'),
    };
  });
  return { month, cutoff, currencies, accounts };
}
