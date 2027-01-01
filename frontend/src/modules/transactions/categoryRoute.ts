import type { LocationQuery } from 'vue-router';
import { isDate } from '../../../../src/shared/money';

export type FlowType = 'income' | 'expense';

export function categoryRoute(category: string, currency: string, cutoff: string, type: FlowType) {
  return { path: '/movimientos', query: { category, currency, cutoff, type } };
}

// Los enlaces anteriores sin tipo siempre correspondían a gastos.
export function categoryFilters({ category, currency, cutoff, type = 'expense' }: LocationQuery) {
  if (
    typeof category !== 'string' ||
    !category ||
    typeof currency !== 'string' ||
    !/^[A-Z]{3}$/.test(currency) ||
    !isDate(cutoff) ||
    (type !== 'expense' && type !== 'income')
  )
    return null;
  return { category, currency, type, from: cutoff.slice(0, 7) + '-01', to: cutoff };
}
