import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Ledger1798502400000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
 CREATE TABLE balance_adjustments(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL REFERENCES app_users(id),
 account_id uuid NOT NULL,
 previous bigint NOT NULL,
 target bigint NOT NULL CHECK(target<>previous),
 reason varchar(250) NOT NULL,
 effective_date date NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(owner_id,account_id) REFERENCES accounts(owner_id,id));
 CREATE INDEX adjustments_account ON balance_adjustments(owner_id,account_id,effective_date);
 DROP TRIGGER transaction_category ON transactions;
 UPDATE transactions SET category='' WHERE type='transfer';
 ALTER TABLE categories ADD UNIQUE(owner_id,type,id,name);
 ALTER TABLE transactions ADD category_id uuid;
 UPDATE transactions t SET category_id=c.id FROM categories c
 WHERE t.owner_id=c.owner_id AND t.type=c.type AND t.category=c.name;
 ALTER TABLE transactions ADD CONSTRAINT transaction_category_fk
 FOREIGN KEY(owner_id,type,category_id,category) REFERENCES categories(owner_id,type,id,name) ON UPDATE CASCADE,
 ADD CHECK ((category='')=(category_id IS NULL));
 CREATE OR REPLACE FUNCTION register_category() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 IF NEW.type='transfer' OR NEW.category='' THEN
 NEW.category_id:=NULL; NEW.category:='';
 ELSE
 INSERT INTO categories(owner_id,type,name) VALUES(NEW.owner_id,NEW.type,NEW.category) ON CONFLICT DO NOTHING;
 SELECT id INTO STRICT NEW.category_id FROM categories
 WHERE owner_id=NEW.owner_id AND type=NEW.type AND name=NEW.category;
 END IF;
 RETURN NEW;
 END; $$;
 CREATE TRIGGER transaction_category BEFORE INSERT OR UPDATE OF category,type ON transactions
 FOR EACH ROW EXECUTE FUNCTION register_category();
 CREATE INDEX tx_csv_match ON transactions(owner_id,date,type,account_id,amount,category);
 `);
  }
  async down() {
    throw new Error('Restaura el respaldo para preservar los ajustes históricos.');
  }
}

export class Sync1798588800000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query('CREATE TABLE sync_receipts(owner_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, op_id uuid NOT NULL, PRIMARY KEY(owner_id,op_id))');
  }
  async down(q: QueryRunner) {
    await q.query('DROP TABLE sync_receipts');
  }
}
