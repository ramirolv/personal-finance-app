import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AccountLogo1798848000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query('ALTER TABLE accounts ADD COLUMN logo_url varchar(2048)');
  }
  async down(q: QueryRunner) {
    await q.query('ALTER TABLE accounts DROP COLUMN logo_url');
  }
}
