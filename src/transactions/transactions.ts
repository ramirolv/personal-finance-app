import {owner} from '../identity.js';
import {
  BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable,
  NotFoundException, Param, ParseUUIDPipe, Post, Put, Query,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { Repository } from 'typeorm';
import { Account, Transaction, TX_TYPES } from '../db/entities.js';
import { fromCents, isDate } from '../money.js';
import { type TxInput, validateTx } from './rules.js';

export class TxDto {
  @IsOptional() type?: unknown;
  @IsOptional() date?: unknown;
  @IsOptional() accountId?: unknown;
  @IsOptional() destinationAccountId?: unknown;
  @IsOptional() amount?: unknown;
  @IsOptional() destinationAmount?: unknown;
  @IsOptional() category?: unknown;
  @IsOptional() description?: unknown;
}

export class TxQueryDto {
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @IsIn(TX_TYPES) type?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}

const view = (t: Transaction) => ({
  id: t.id, type: t.type, date: t.date,
  accountId: t.accountId, destinationAccountId: t.destinationAccountId,
  amount: fromCents(t.amount),
  destinationAmount: t.destinationAmount === null ? null : fromCents(t.destinationAmount),
  category: t.type === 'transfer' ? '' : t.category, description: t.description,
});

@Injectable()
export class TransactionsService {
  constructor(
    @InjectRepository(Transaction) private readonly txs: Repository<Transaction>,
    @InjectRepository(Account) private readonly accounts: Repository<Account>,
  ) {}

  async list(f: TxQueryDto) {
    for (const d of [f.from, f.to]) if (d && !isDate(d)) throw new BadRequestException('Fecha inválida');
    const page = f.page ?? 1;
    const limit = f.limit ?? 50;
    const query = this.txs.createQueryBuilder('t').where('t.ownerId = :owner',{owner:owner()});
    if (f.accountId) query.andWhere('(t.accountId = :a OR t.destinationAccountId = :a)', { a: f.accountId });
    if (f.type) query.andWhere('t.type = :type', { type: f.type });
    if (f.from) query.andWhere('t.date >= :from', { from: f.from });
    if (f.to) query.andWhere('t.date <= :to', { to: f.to });
    if (f.q) {
      query.andWhere('(t.description ILIKE :q OR (t.type <> \'transfer\' AND t.category ILIKE :q))', { q: `%${f.q.replace(/[\\%_]/g, '\\$&')}%` });
    }
    const [items, total] = await query
      .orderBy('t.date', 'DESC').addOrderBy('t.createdAt', 'DESC').addOrderBy('t.id', 'ASC')
      .skip((page - 1) * limit).take(limit)
      .getManyAndCount();
    return { items: items.map(view), total, page, limit };
  }

  async create(input: TxInput) {
    return view(await this.txs.save(this.txs.create({...await this.validate(input),ownerId:owner()})));
  }

  async replace(id: string, input: TxInput) {
    const existing = await this.txs.findOneBy({ id,ownerId:owner() });
    if (!existing) throw new NotFoundException('Movimiento no encontrado');
    const keep = [existing.accountId, existing.destinationAccountId];
    return view(await this.txs.save(Object.assign(existing, await this.validate(input, keep))));
  }

  async remove(id: string) {
    const result = await this.txs.delete({ id,ownerId:owner() });
    if (!result.affected) throw new NotFoundException('Movimiento no encontrado');
  }

  private async validate(input: TxInput, allowArchived: (string | null)[] = []) {
    const all = await this.accounts.findBy({ownerId:owner()});
    const usable = all.filter((a) => !a.archived || allowArchived.includes(a.id));
    const { data, errors } = validateTx(input, new Map(usable.map((a) => [a.id, a])));
    if (!data) throw new BadRequestException(errors);
    return data;
  }
}

@Controller('api/transactions')
export class TransactionsController {
  constructor(private readonly service: TransactionsService) {}

  @Get() list(@Query() query: TxQueryDto) { return this.service.list(query); }
  @Post() create(@Body() dto: TxDto) { return this.service.create(dto); }
  @Put(':id') replace(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TxDto) {
    return this.service.replace(id, dto);
  }
  @Delete(':id') @HttpCode(204) remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
