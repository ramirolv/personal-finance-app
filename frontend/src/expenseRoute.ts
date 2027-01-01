import type { LocationQuery } from 'vue-router';

export function expenseRoute(category: string, currency: string, cutoff: string) {
  return { path: '/movimientos', query: { category, currency, cutoff } };
}

export function expenseFilters({ category, currency, cutoff }: LocationQuery) {
  if (
    typeof category !== 'string' || !category ||
    typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency) ||
    typeof cutoff !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(cutoff)
  ) return null;
  return { category, currency, type: 'expense', from: cutoff.slice(0, 7) + '-01', to: cutoff };
}
