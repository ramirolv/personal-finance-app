import type { TxType } from '../shared/transactions.js';
export { TX_TYPES, type TxType } from '../shared/transactions.js';
import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  type ValueTransformer,
} from 'typeorm';

const cents: ValueTransformer = {
  to: (v: unknown) => v,
  from: (v: string | null) => (v === null ? null : Number(v)),
};

export const ACCOUNT_TYPES = ['cash', 'bank', 'savings', 'credit', 'other'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

@Entity('accounts')
export class Account {
  @Column({ type: 'varchar', name: 'logo_url', length: 2048, nullable: true }) logoUrl: string | null;
  @Column({ type: 'uuid', name: 'owner_id' }) ownerId: string;
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) name: string;
  @Column({ type: 'varchar' }) type: AccountType;
  @Column({ type: 'char', length: 3 }) currency: string;
  @Column({ type: 'bigint', name: 'initial_balance', transformer: cents }) initialBalance: number;
  @Column({ type: 'boolean', default: false }) archived: boolean;
  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' }) createdAt: Date;
}

@Entity('transactions')
export class Transaction {
  @Column({ type: 'uuid', name: 'owner_id', primary: true }) ownerId: string;
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar' }) type: TxType;
  @Column({ type: 'date' }) date: string;
  @Column({ type: 'uuid', name: 'account_id' }) accountId: string;
  @Column({ type: 'uuid', name: 'destination_account_id', nullable: true }) destinationAccountId:
    string | null;
  @Column({ type: 'bigint', transformer: cents }) amount: number;
  @Column({ type: 'bigint', name: 'destination_amount', nullable: true, transformer: cents })
  destinationAmount: number | null;
  @Column({ type: 'uuid', name: 'category_id', nullable: true, insert: false, update: false })
  categoryId: string | null;
  @Column({ type: 'varchar', default: '' }) category: string;
  @Column({ type: 'varchar', default: '' }) description: string;
  @Column({ type: 'uuid', name: 'import_id', nullable: true }) importId: string | null;
  /** Se cambió a mano después de importarlo. */
  @Column({ type: 'boolean', name: 'import_edited', default: false }) importEdited: boolean;
  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' }) createdAt: Date;
}
