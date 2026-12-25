import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Init1766600000000 implements MigrationInterface {
  name = 'Init1766600000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE accounts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar(80) NOT NULL,
        type varchar(10) NOT NULL CHECK (type IN ('cash','bank','savings','credit','other')),
        currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
        initial_balance bigint NOT NULL DEFAULT 0,
        archived boolean NOT NULL DEFAULT false,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX accounts_name_uq ON accounts (lower(name))`);
    await q.query(`
      CREATE TABLE transactions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        type varchar(10) NOT NULL CHECK (type IN ('income','expense','transfer')),
        date date NOT NULL,
        account_id uuid NOT NULL REFERENCES accounts(id),
        destination_account_id uuid REFERENCES accounts(id),
        amount bigint NOT NULL CHECK (amount > 0),
        destination_amount bigint CHECK (destination_amount > 0),
        category varchar(60) NOT NULL DEFAULT '',
        description varchar(250) NOT NULL DEFAULT '',
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK (
          (type = 'transfer' AND destination_account_id IS NOT NULL
             AND destination_amount IS NOT NULL AND destination_account_id <> account_id)
          OR (type <> 'transfer' AND destination_account_id IS NULL AND destination_amount IS NULL)
        )
      )`);
    await q.query(`CREATE INDEX transactions_date_idx ON transactions (date DESC, created_at DESC)`);
    await q.query(`CREATE INDEX transactions_account_idx ON transactions (account_id)`);
    await q.query(`CREATE INDEX transactions_destination_idx ON transactions (destination_account_id)`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE transactions`);
    await q.query(`DROP TABLE accounts`);
  }
}

export class Sessions1798156800000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE web_sessions (
      token_hash text PRIMARY KEY,
      expires_at timestamptz NOT NULL
    )`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE web_sessions');
  }
}
