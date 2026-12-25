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
    await q.query(
      `CREATE INDEX transactions_date_idx ON transactions (date DESC, created_at DESC)`,
    );
    await q.query(`CREATE INDEX transactions_account_idx ON transactions (account_id)`);
    await q.query(
      `CREATE INDEX transactions_destination_idx ON transactions (destination_account_id)`,
    );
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

export class Categories1798243200000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
 CREATE TABLE categories(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 type text NOT NULL CHECK(type IN ('expense','income')),
 name varchar(60) NOT NULL CHECK(name<>''),
 icon text NOT NULL DEFAULT 'tag',
 color text NOT NULL DEFAULT '#526b81',
 archived boolean NOT NULL DEFAULT false,
 UNIQUE(type,name));
 INSERT INTO categories(type,name,icon,color) VALUES
 ('expense','Vivienda','home','#c05919'),('expense','Comida','food','#8356b3'),
 ('expense','Transporte','bus','#2972bc'),('expense','Salud','health','#ce404a'),
 ('expense','Educación','book','#177d83'),('expense','Compras','bag','#b14079'),
 ('income','Salario','pay','#08795d'),('income','Trabajo independiente','work','#2972bc'),
 ('income','Regalos','gift','#8356b3');
 INSERT INTO categories(type,name) SELECT DISTINCT type,category FROM transactions
 WHERE type<>'transfer' AND category<>'' ON CONFLICT DO NOTHING;
 CREATE FUNCTION register_category() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 INSERT INTO categories(type,name) VALUES (NEW.type,NEW.category) ON CONFLICT DO NOTHING;
 RETURN NEW;
 END; $$;
 CREATE TRIGGER transaction_category AFTER INSERT OR UPDATE OF category,type ON transactions
 FOR EACH ROW WHEN (NEW.type<>'transfer' AND NEW.category<>'') EXECUTE FUNCTION register_category();
 `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(
      'DROP TRIGGER transaction_category ON transactions; DROP FUNCTION register_category(); DROP TABLE categories',
    );
  }
}

export class SignedAmounts1798675200000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
      ALTER TABLE transactions DROP CONSTRAINT transactions_amount_check;
      ALTER TABLE transactions DROP CONSTRAINT transactions_destination_amount_check;
      UPDATE transactions SET amount = -amount WHERE type IN ('expense','transfer');
      ALTER TABLE transactions ADD CONSTRAINT transactions_amount_check
        CHECK ((type='income' AND amount > 0)
            OR (type IN ('expense','transfer') AND amount < 0));
      ALTER TABLE transactions ADD CONSTRAINT transactions_destination_amount_check
        CHECK (destination_amount IS NULL OR destination_amount > 0);
    `);
  }
  async down(q: QueryRunner) {
    await q.query(`
      ALTER TABLE transactions DROP CONSTRAINT transactions_amount_check;
      UPDATE transactions SET amount = -amount WHERE type IN ('expense','transfer');
      ALTER TABLE transactions ADD CONSTRAINT transactions_amount_check CHECK (amount > 0);
    `);
  }
}
