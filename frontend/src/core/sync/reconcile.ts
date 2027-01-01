import { byName } from '../../../../src/shared/order';
import type { Ledger, Change } from './ledger';

type Changed = Record<'accounts' | 'categories' | 'transactions' | 'adjustments', string[]>;
export type SyncResult = Ledger & { changed?: Changed };

function replace<T extends { id?: string }>(old: T[], updated: T[], ids: string[]) {
  if (!ids.length) return old;
  const touched = new Set(ids);
  return [...old.filter((row) => !row.id || !touched.has(row.id)), ...updated];
}

/** Los ids sin fila en la respuesta corresponden a eliminaciones. */
export function reconcile(local: Ledger, result: SyncResult, batch: Change[]): Ledger {
  if (local.ownerId !== result.ownerId) throw Error('La copia pertenece a otra cuenta.');
  const { changed, ...rows } = result;
  if (!changed) return rows;
  // Los ajustes provisionales usan opId. PostgreSQL asigna su propio id al confirmarlos.
  const provisional = batch
    .filter((op) => op.resource === 'accounts' && op.payload.balance !== undefined)
    .map((op) => op.opId);
  const accounts = replace(local.accounts, rows.accounts, changed.accounts);
  const categories = replace(local.categories, rows.categories, changed.categories);
  const adjustments = replace(local.adjustments, rows.adjustments, [
    ...changed.adjustments,
    ...provisional,
  ]);
  if (accounts !== local.accounts) accounts.sort(byName);
  if (categories !== local.categories) categories.sort(byName);
  if (adjustments !== local.adjustments) adjustments.sort((a, b) => b.date.localeCompare(a.date));
  return {
    ...rows,
    accounts,
    categories,
    adjustments,
    transactions: replace(local.transactions, rows.transactions, changed.transactions),
  };
}
