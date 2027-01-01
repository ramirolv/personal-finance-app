import type { MigrationInterface, QueryRunner } from 'typeorm';

const tables = ['transactions', 'accounts', 'categories', 'balance_adjustments'];

export class SyncChanges1798934400000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
      CREATE TABLE sync_heads (
        owner_id uuid PRIMARY KEY REFERENCES finance_owners(id) ON DELETE CASCADE,
        revision bigint NOT NULL
      );
      CREATE TABLE sync_changes (
        owner_id uuid NOT NULL REFERENCES sync_heads(owner_id) ON DELETE CASCADE,
        revision bigint NOT NULL,
        token uuid NOT NULL DEFAULT gen_random_uuid(),
        resource text NOT NULL,
        entity_id uuid NOT NULL,
        PRIMARY KEY (owner_id, revision),
        UNIQUE (owner_id, token)
      );
      CREATE FUNCTION record_sync_change() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE
        uid uuid := COALESCE(NEW.owner_id, OLD.owner_id);
        rev bigint;
      BEGIN
        -- El bloqueo de la fila dura hasta COMMIT. Una secuencia global podría
        -- adelantar el cursor a una escritura que aún no se ha confirmado.
        INSERT INTO sync_heads VALUES (uid, 1)
          ON CONFLICT (owner_id) DO UPDATE SET revision = sync_heads.revision + 1
          RETURNING revision INTO rev;
        INSERT INTO sync_changes(owner_id,revision,resource,entity_id)
          VALUES (uid, rev, TG_TABLE_NAME, COALESCE(NEW.id, OLD.id));
        IF rev % 1000 = 0 THEN
          DELETE FROM sync_changes WHERE owner_id=uid AND revision <= rev - 20000;
        END IF;
        RETURN NULL;
      END; $$;
    `);
    for (const table of tables)
      await q.query(`CREATE TRIGGER log_sync AFTER INSERT OR UPDATE OR DELETE ON ${table}
        FOR EACH ROW EXECUTE FUNCTION record_sync_change()`);
  }

  async down(q: QueryRunner) {
    for (const table of tables) await q.query(`DROP TRIGGER log_sync ON ${table}`);
    await q.query('DROP FUNCTION record_sync_change(); DROP TABLE sync_changes, sync_heads');
  }
}
