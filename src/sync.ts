import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Post,
  ValidationPipe,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { isUUID } from 'class-validator';
import { isDeepStrictEqual } from 'node:util';
import { owner } from './identity.js';
import { Account, Transaction } from './db/entities.js';
import { AccountsService, CreateAccountDto, UpdateAccountDto } from './accounts/accounts.js';
import { TransactionsService, TxDto, view } from './transactions/transactions.js';
import { CategoriesController, CategoryDto } from './categories.js';
import { fromCents } from './money.js';

const validate = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});
// Conserva los microsegundos: la copia local ordena igual que el servidor.
const stamp = `to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
interface Operation {
  ownerId: string;
  opId: string;
  resource: string;
  method: string;
  id: string;
  payload: object;
  before?: object;
}

@Controller('api/sync')
export class SyncController {
  constructor(
    @InjectDataSource() private db: DataSource,
    @Inject('DEFAULT_CURRENCY') private currency: string,
  ) {}
  @Get() snapshot() {
    return this.db.transaction('REPEATABLE READ', async (m) => {
      const accounts = new AccountsService(m.getRepository(Account), this.currency);
      const rows = await m.query(
        `SELECT id,account_id AS "accountId",previous,target,${stamp} AS date,effective_date::text AS day,reason FROM balance_adjustments WHERE owner_id=$1 ORDER BY created_at DESC`,
        [owner()],
      );
      const created = new Map<string, string>(
        (
          await m.query(`SELECT id,${stamp} AS at FROM transactions WHERE owner_id=$1`, [owner()])
        ).map((r: { id: string; at: string }) => [r.id, r.at]),
      );
      return {
        ownerId: owner(),
        settings: accounts.settings(),
        accounts: await accounts.list(),
        categories: await new CategoriesController(m).list(),
        transactions: (await m.findBy(Transaction, { ownerId: owner() })).map((t) => ({
          ...view(t),
          createdAt: created.get(t.id),
        })),
        adjustments: rows.map((r: any) => ({
          ...r,
          previous: fromCents(r.previous),
          target: fromCents(r.target),
        })),
      };
    });
  }
  @Post() apply(@Body() op: Operation) {
    if (op?.ownerId !== owner())
      throw new ForbiddenException('Vuelve a entrar con la cuenta original.');
    const { id, opId, resource, method, before, payload } = op;
    if (!isUUID(id, '4') || !isUUID(opId, '4') || (method === 'POST' && id !== opId))
      throw new BadRequestException();
    const dto = (metatype: new () => object) =>
      validate.transform(payload, { type: 'body', metatype });
    return this.db.transaction('SERIALIZABLE', async (m) => {
      const receipt = await m.query(
        'INSERT INTO sync_receipts VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING op_id',
        [owner(), opId],
      );
      if (!receipt.length) return { ok: true };
      const accounts = new AccountsService(m.getRepository(Account), this.currency);
      const categories = new CategoriesController(m);
      const tx = new TransactionsService(m.getRepository(Transaction), m.getRepository(Account));
      function check(row: object | null | undefined) {
        if (!row || !isDeepStrictEqual(row, before))
          throw new ConflictException('El registro cambió en otro dispositivo.');
      }
      if (resource === 'transactions') {
        if (method === 'POST') await tx.create(await dto(TxDto), id);
        else {
          const row = await m.findOneBy(Transaction, { ownerId: owner(), id });
          check(row && view(row));
          if (method === 'PUT') await tx.replace(id, await dto(TxDto));
          else if (method === 'DELETE') await tx.remove(id);
          else throw new BadRequestException();
        }
      } else if (resource === 'accounts') {
        if (method === 'POST') await accounts.create(await dto(CreateAccountDto), id);
        else {
          const row = (await accounts.list()).find((a) => a.id === id);
          if (!row) throw new ConflictException();
          const { balance, ...metadata } = row;
          check(metadata);
          if (method === 'PATCH') await accounts.update(id, await dto(UpdateAccountDto));
          else if (method === 'DELETE') await accounts.remove(id);
          else throw new BadRequestException();
        }
      } else if (resource === 'categories') {
        if (method === 'POST') await categories.save(await dto(CategoryDto), undefined, id);
        else if (method === 'PUT') {
          check((await categories.list()).find((c: { id: string }) => c.id === id));
          await categories.update(id, await dto(CategoryDto));
        } else throw new BadRequestException();
      } else throw new BadRequestException();
      return { ok: true };
    });
  }
}
