import { SyncChanges1798934400000 } from './sync-changes.js';
import { Sync1798588800000, Ledger1798502400000 } from './ledger.js';
import { AccountLogo1798848000000 } from './account-logo.js';
import { Imports1798761600000 } from './imports.js';
import { FirstRun1798416000000, Users1798329600000 } from './users.js';
import { DataSource, type DataSourceOptions } from 'typeorm';
import type { Config } from '../config.js';
import { Account, Transaction } from './entities.js';
import {
  Init1766600000000,
  Sessions1798156800000,
  Categories1798243200000,
  SignedAmounts1798675200000,
} from './migration.js';

export const dbOptions = (config: Config): DataSourceOptions => ({
  type: 'postgres',
  ...config.db,
  entities: [Account, Transaction],
  migrations: [
    Init1766600000000,
    Sessions1798156800000,
    Categories1798243200000,
    Users1798329600000,
    FirstRun1798416000000,
    Ledger1798502400000,
    Sync1798588800000,
    SignedAmounts1798675200000,
    Imports1798761600000,
    AccountLogo1798848000000,
    SyncChanges1798934400000,
  ],
});

/** Con varias réplicas, un advisory lock garantiza que solo una migre a la vez. */
export async function migrate(config: Config, attempts = 30): Promise<void> {
  const ds = new DataSource(dbOptions(config));
  for (let i = 1; ; i++) {
    try {
      await ds.initialize();
      break;
    } catch (error) {
      if (i >= attempts) throw error;
      const { host, port, database, username } = config.db;
      const reason = (error as Error).message || (error as { code?: string }).code;
      console.log(
        `No se pudo conectar a ${database} en ${host}:${port} como ${username} (${reason}), reintento ${i}/${attempts}`,
      );
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  const lock = ds.createQueryRunner();
  try {
    await lock.query('SELECT pg_advisory_lock(727100)');
    await ds.runMigrations({ transaction: 'all' });
  } finally {
    await lock.query('SELECT pg_advisory_unlock(727100)');
    await lock.release();
    await ds.destroy();
  }
}
