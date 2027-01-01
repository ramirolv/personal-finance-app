import { owner } from '../identity.js';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Repository } from 'typeorm';
import { Account, Transaction, TX_TYPES } from '../db/entities.js';
import { fromCents, isDate } from '../money.js';
import { type TxInput, validateTx } from '../shared/transactions.js';

export class TxDto {
  @IsOptional() type?: unknown;
  @IsOptional() date?: unknown;
  @IsOptional() accountId?: unknown;
  @IsOptional() destinationAccountId?: unknown;
  @IsOptional() amount?: unknown;
  @IsOptional() destinationAmount?: unknown;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() category?: unknown;
  @IsOptional() description?: unknown;
}

export class TxQueryDto {
  @IsOptional() @IsString() @MaxLength(60) category?: string;
  @IsOptional() @Matches(/^[A-Z]{3}$/) currency?: string;
  @IsOptional() @IsString() @MaxLength(180) cursor?: string;
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsIn(TX_TYPES) type?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}

export const view = (t: Transaction) => ({
  id: t.id,
  type: t.type,
  date: t.date,
  accountId: t.accountId,
  destinationAccountId: t.destinationAccountId,
  amount: fromCents(t.amount),
  destinationAmount: t.destinationAmount === null ? null : fromCents(t.destinationAmount),
  categoryId: t.categoryId ?? null,
  category: t.type === 'transfer' ? '' : t.category,
  description: t.description,
});

@Injectable()
export class TransactionsService {
  constructor(
    @InjectRepository(Transaction) private readonly txs: Repository<Transaction>,
    @InjectRepository(Account) private readonly accounts: Repository<Account>,
  ) {}

  async list(f: TxQueryDto) {
    for (const d of [f.from, f.to])
      if (d && !isDate(d)) throw new BadRequestException('Fecha inválida');
    if (f.from && f.to && f.from > f.to)
      throw new BadRequestException('La fecha inicial supera la final');
    const page = f.page ?? 1;
    const limit = f.limit ?? 50;
    const query = this.txs.createQueryBuilder('t').where('t.ownerId = :owner', { owner: owner() });
    if (f.accountId)
      query.andWhere('(t.accountId = :a OR t.destinationAccountId = :a)', { a: f.accountId });
    if (f.category)
      query.andWhere("t.type <> 'transfer' AND COALESCE(NULLIF(t.category, ''), 'Sin categoría') = :category", {
        category: f.category,
      });
    if (f.currency)
      query.andWhere(
        't.accountId IN (SELECT id FROM accounts WHERE owner_id = :owner AND currency = :currency)',
        { currency: f.currency },
      );
    if (f.type) query.andWhere('t.type = :type', { type: f.type });
    if (f.from) query.andWhere('t.date >= :from', { from: f.from });
    if (f.to) query.andWhere('t.date <= :to', { to: f.to });
    if (f.q) {
      query.andWhere("(t.description ILIKE :q OR (t.type <> 'transfer' AND t.category ILIKE :q))", {
        q: `%${f.q.replace(/[\\%_]/g, '\\$&')}%`,
      });
    }
    const total = await query.getCount();
    if (f.cursor) {
      const [date, stamp, id, ...extra] = Buffer.from(f.cursor, 'base64url').toString().split('|');
      if (
        extra.length ||
        !isDate(date) ||
        !/^\d{1,12}\.\d{6}$/.test(stamp) ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)
      )
        throw new BadRequestException('Cursor inválido');
      query.andWhere('(t.date,t.created_at,t.id) < (:day,to_timestamp(:stamp),:id)', {
        day: date,
        stamp,
        id,
      });
    } else query.skip((page - 1) * limit);
    const { entities, raw } = await query
      .addSelect('extract(epoch from t.created_at)::text', 'stamp')
      .orderBy('t.date', 'DESC')
      .addOrderBy('t.createdAt', 'DESC')
      .addOrderBy('t.id', 'DESC')
      .take(limit + 1)
      .getRawAndEntities();
    const last = entities[limit - 1];
    const nextCursor =
      entities.length > limit
        ? Buffer.from([last.date, raw[limit - 1].stamp, last.id].join('|')).toString('base64url')
        : null;
    return { items: entities.slice(0, limit).map(view), total, page, limit, nextCursor };
  }

  async create(input: TxInput, id?: string) {
    if (id) {
      await this.txs.insert({ ...(await this.validate(input)), ownerId: owner(), id });
      return view(await this.txs.findOneByOrFail({ id, ownerId: owner() }));
    }
    const saved = await this.txs.save(
      this.txs.create({ ...(await this.validate(input)), ownerId: owner() }),
    );
    return view(await this.txs.findOneByOrFail({ id: saved.id, ownerId: owner() }));
  }

  async replace(id: string, input: TxInput) {
    const existing = await this.txs.findOneBy({ id, ownerId: owner() });
    if (!existing) throw new NotFoundException('Movimiento no encontrado');
    const keep = [existing.accountId, existing.destinationAccountId];
    Object.assign(existing, await this.validate(input, keep));
    existing.importEdited = existing.importId !== null;
    await this.txs.save(existing);
    return view(await this.txs.findOneByOrFail({ id, ownerId: owner() }));
  }

  async remove(id: string) {
    const result = await this.txs.delete({ id, ownerId: owner() });
    if (!result.affected) throw new NotFoundException('Movimiento no encontrado');
  }

  private async validate(input: TxInput, allowArchived: (string | null)[] = []) {
    if (input.categoryId && input.type !== 'transfer') {
      const [category] = await this.txs.query(
        'SELECT name FROM categories WHERE owner_id=$1 AND id=$2 AND type=$3',
        [owner(), input.categoryId, input.type],
      );
      if (!category) throw new BadRequestException('Categoría no disponible para este movimiento');
      input = { ...input, category: category.name };
    }
    const all = await this.accounts.findBy({ ownerId: owner() });
    const usable = all.filter((a) => !a.archived || allowArchived.includes(a.id));
    const { data, errors } = validateTx(input, new Map(usable.map((a) => [a.id, a])));
    if (!data) throw new BadRequestException(errors);
    return data;
  }
}

@Controller('api/transactions')
export class TransactionsController {
  constructor(private readonly service: TransactionsService) {}

  @Get() list(@Query() query: TxQueryDto) {
    return this.service.list(query);
  }
  @Post() create(@Body() dto: TxDto) {
    return this.service.create(dto);
  }
  @Put(':id') replace(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TxDto) {
    return this.service.replace(id, dto);
  }
  @Delete(':id') @HttpCode(204) remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
