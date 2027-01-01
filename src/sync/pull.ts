import type { EntityManager } from 'typeorm';
import { Account, Transaction } from '../db/entities.js';
import { AccountsService } from '../accounts/accounts.js';
import { CategoriesController } from '../categories.js';
import { view } from '../transactions/transactions.js';
import { fromCents } from '../money.js';
import { owner } from '../identity.js';

const stamp = `to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
type Changes = Record<'accounts' | 'categories' | 'transactions' | 'adjustments', string[]>;

async function changesSince(m: EntityManager, since: string): Promise<Changes | undefined> {
  const [start] = await m.query(
    'SELECT revision FROM sync_changes WHERE owner_id=$1 AND token=$2',
    [owner(), since],
  );
  // Antes de la primera escritura el identificador del propietario representa la revisión 0.
  if (!start && since !== owner()) return;
  const events: { resource: string; entity_id: string; revision: string }[] = await m.query(
    `SELECT resource,entity_id,revision FROM sync_changes
     WHERE owner_id=$1 AND revision>$2 ORDER BY revision`,
    [owner(), start?.revision ?? 0],
  );
  if (!start && events.length && events[0].revision !== '1') return;
  const ids = (name: string) => [
    ...new Set(events.filter((e) => e.resource === name).map((e) => e.entity_id)),
  ];
  return {
    accounts: ids('accounts'),
    categories: ids('categories'),
    transactions: ids('transactions'),
    adjustments: ids('balance_adjustments'),
  };
}

// Tanto el cursor como las filas se leen en la misma transacción REPEATABLE READ.
export async function pull(m: EntityManager, currency: string, since?: string) {
  const [last] = await m.query(
    'SELECT token FROM sync_changes WHERE owner_id=$1 ORDER BY revision DESC LIMIT 1',
    [owner()],
  );
  const cursor: string = last?.token ?? owner();
  const accounts = new AccountsService(m.getRepository(Account), currency);
  const base = { ownerId: owner(), cursor, settings: accounts.settings() };
  if (cursor === since) {
    const changed: Changes = { accounts: [], categories: [], transactions: [], adjustments: [] };
    return { ...base, changed, accounts: [], categories: [], transactions: [], adjustments: [] };
  }
  const changed = since ? await changesSince(m, since) : undefined;

  const rows =
    changed && !changed.adjustments.length
      ? []
      : await m.query(
          `SELECT id,account_id AS "accountId",previous,target,${stamp} AS date,effective_date::text AS day,reason
     FROM balance_adjustments WHERE owner_id=$1 ${changed ? 'AND id=ANY($2::uuid[])' : ''}
     ORDER BY created_at DESC`,
          changed ? [owner(), changed.adjustments] : [owner()],
        );
  const query = m
    .createQueryBuilder(Transaction, 't')
    .addSelect(stamp, 'stamp')
    .where('t.ownerId=:owner', { owner: owner() });
  if (changed) query.andWhere('t.id = ANY(:ids)', { ids: changed.transactions });
  const { entities, raw } =
    changed && !changed.transactions.length
      ? { entities: [], raw: [] }
      : await query.getRawAndEntities();
  return {
    ...base,
    changed,
    accounts:
      changed && !changed.accounts.length
        ? []
        : await accounts.list(undefined, m, changed?.accounts),
    categories:
      changed && !changed.categories.length
        ? []
        : await new CategoriesController(m).list(changed?.categories),
    transactions: entities.map((t, i) => ({ ...view(t), createdAt: raw[i].stamp })),
    adjustments: rows.map((r: any) => ({
      ...r,
      previous: fromCents(r.previous),
      target: fromCents(r.target),
    })),
  };
}
