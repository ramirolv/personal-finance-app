import type { MigrationInterface, QueryRunner } from 'typeorm';
export class Users1798329600000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
 CREATE TABLE app_users(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),username text NOT NULL,password_hash text,
 role text NOT NULL CHECK(role IN ('admin','user')),enabled boolean NOT NULL DEFAULT true,
 CHECK(password_hash IS NOT NULL OR role='admin'));
 CREATE UNIQUE INDEX app_users_name ON app_users(lower(username));
 INSERT INTO app_users(username,role) VALUES ('bootstrap','admin');
 DELETE FROM web_sessions;
 ALTER TABLE web_sessions ADD user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
 ADD last_seen timestamptz NOT NULL DEFAULT now();
 CREATE INDEX sessions_user ON web_sessions(user_id);
 CREATE TABLE login_limits (key text PRIMARY KEY, attempts integer NOT NULL, until_at timestamptz NOT NULL);
 DROP INDEX accounts_name_uq;
 ALTER TABLE categories DROP CONSTRAINT categories_type_name_key;
 `);
    for (const table of ['accounts', 'transactions', 'categories']) {
      await q.query(`ALTER TABLE ${table} ADD owner_id uuid REFERENCES app_users(id);
 UPDATE ${table} SET owner_id=(SELECT id FROM app_users);
 ALTER TABLE ${table} ALTER COLUMN owner_id SET NOT NULL;`);
    }
    await q.query(`
 CREATE UNIQUE INDEX accounts_name_uq ON accounts(owner_id,lower(name));
 ALTER TABLE accounts ADD UNIQUE(owner_id,id);
 ALTER TABLE transactions DROP CONSTRAINT transactions_pkey,
 ADD PRIMARY KEY(owner_id,id),
 ADD FOREIGN KEY(owner_id,account_id) REFERENCES accounts(owner_id,id),
 ADD FOREIGN KEY(owner_id,destination_account_id) REFERENCES accounts(owner_id,id);
 CREATE INDEX tx_owner_date ON transactions(owner_id,date DESC,created_at DESC,id);
 ALTER TABLE categories ADD UNIQUE(owner_id,type,name);
 CREATE OR REPLACE FUNCTION register_category() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 INSERT INTO categories(owner_id,type,name) VALUES(NEW.owner_id,NEW.type,NEW.category) ON CONFLICT DO NOTHING;
 RETURN NEW;
 END; $$;
 `);
  }
  async down() {
    throw new Error('Restaura el respaldo anterior a la migración multiusuario.');
  }
}

// El historial anterior al registro conserva su propietario sin crear una cuenta de acceso.
export class FirstRun1798416000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
 CREATE TABLE finance_owners(id uuid PRIMARY KEY, pending boolean NOT NULL DEFAULT false);
 INSERT INTO finance_owners SELECT id,password_hash IS NULL FROM app_users;
 CREATE UNIQUE INDEX pending_owner ON finance_owners(pending) WHERE pending;
 ALTER TABLE app_users ADD FOREIGN KEY(id) REFERENCES finance_owners(id);
 CREATE FUNCTION ensure_owner() RETURNS trigger LANGUAGE plpgsql AS $$
 BEGIN
 INSERT INTO finance_owners(id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
 RETURN NEW;
 END; $$;
 CREATE TRIGGER create_owner BEFORE INSERT ON app_users FOR EACH ROW EXECUTE FUNCTION ensure_owner();
 CREATE TABLE setup_codes(hash text PRIMARY KEY,expires_at timestamptz NOT NULL);
 `);
    for (const table of ['accounts', 'transactions', 'categories']) {
      await q.query(`ALTER TABLE ${table} DROP CONSTRAINT ${table}_owner_id_fkey,
 ADD FOREIGN KEY(owner_id) REFERENCES finance_owners(id)`);
    }
    await q.query(`DELETE FROM app_users WHERE password_hash IS NULL;
 ALTER TABLE app_users ALTER COLUMN password_hash SET NOT NULL;`);
  }
  async down() {
    throw new Error('Restaura el respaldo anterior a la configuración inicial.');
  }
}
