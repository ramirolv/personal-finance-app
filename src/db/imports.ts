import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Agrupa los movimientos de cada archivo para poder deshacer la importación completa. */
export class Imports1798761600000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
      CREATE TABLE imports(
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        owner_id uuid NOT NULL REFERENCES finance_owners(id),
        filename varchar(200) NOT NULL,
        total integer NOT NULL CHECK (total > 0),
        new_categories jsonb NOT NULL DEFAULT '[]',
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (owner_id, id));
      ALTER TABLE transactions
        ADD import_id uuid,
        ADD import_edited boolean NOT NULL DEFAULT false,
        ADD CONSTRAINT transaction_import_fk
          FOREIGN KEY (owner_id, import_id) REFERENCES imports(owner_id, id);
      CREATE INDEX tx_import ON transactions(owner_id, import_id) WHERE import_id IS NOT NULL;
    `);
  }
  async down(q: QueryRunner) {
    await q.query(`
      ALTER TABLE transactions DROP COLUMN import_id, DROP COLUMN import_edited;
      DROP TABLE imports;
    `);
  }
}
