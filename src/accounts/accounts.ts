import { byName } from '../shared/order.js';
import { validLogo } from '../shared/logo.js';
import { owner } from '../identity.js';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  isUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { EntityManager, Repository } from 'typeorm';
import { Account, ACCOUNT_TYPES, type AccountType } from '../db/entities.js';
import { businessDate, businessZone, currencies, fromCents, isDate, toCents } from '../money.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const defined = (_: object, value: unknown) => value !== undefined;

class AccountLogoDto {
  @ValidateIf(defined) @Transform(trim) @IsString() @MaxLength(2048) logoUrl?: string;
}

function parseLogo(value = '') {
  if (!validLogo(value)) throw new BadRequestException('Usa un enlace HTTPS público para el logo.');
  return value || null;
}

export class CreateAccountDto extends AccountLogoDto {
  @Transform(trim) @IsString() @Length(1, 80) name: string;
  @IsIn(ACCOUNT_TYPES) type: AccountType;
  @ValidateIf(defined)
  @IsIn(currencies, { message: 'currency debe ser un código ISO como GTQ o USD' })
  currency?: string;
  @IsOptional() initialBalance?: string | number;
}

export class UpdateAccountDto extends AccountLogoDto {
  @ValidateIf(defined) @Transform(trim) @IsString() @Length(1, 80) name?: string;
  @ValidateIf(defined) @IsIn(ACCOUNT_TYPES) type?: AccountType;
  @ValidateIf(defined) balance?: string | number;
  @ValidateIf(defined) expectedBalance?: string | number;
  @ValidateIf(defined) @Transform(trim) @IsString() @Length(1, 250) reason?: string;
  @ValidateIf(defined) initialBalance?: string | number;
  @ValidateIf(defined) @IsBoolean() archived?: boolean;
}

export class StatementQueryDto {
  @IsOptional() @IsString() @MaxLength(180) cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
}

/**
 * Efecto de cada operación sobre una cuenta ($1 = propietario). Una transferencia aporta
 * dos líneas, una por cuenta. Sumar `amount` da el cambio de saldo.
 */
const ENTRIES = `
  SELECT id, type AS kind, date, created_at, account_id, amount,
         destination_account_id AS counterpart_id, category_id, category, description
  FROM transactions WHERE owner_id=$1
  UNION ALL
  SELECT id, type, date, created_at, destination_account_id, destination_amount,
         account_id, NULL, '', description
  FROM transactions WHERE owner_id=$1 AND type='transfer'
  UNION ALL
  SELECT id, 'adjustment', effective_date, created_at, account_id, target-previous,
         NULL, NULL, '', reason
  FROM balance_adjustments WHERE owner_id=$1`;

export interface AccountView {
  logoUrl?: string;
  id: string;
  name: string;
  type: AccountType;
  currency: string;
  initialBalance: string;
  balance: string;
  archived: boolean;
}

function parseBalance(value: unknown): number {
  const cents = toCents(value);
  if (cents === null) throw new BadRequestException('El saldo no es un monto válido');
  return cents;
}

function duplicateName(error: unknown): never {
  if ((error as { code?: string }).code === '23505')
    throw new ConflictException('Ya existe una cuenta con ese nombre');
  throw error;
}

@Injectable()
export class AccountsService {
  constructor(
    @InjectRepository(Account) private readonly accounts: Repository<Account>,
    @Inject('DEFAULT_CURRENCY') private readonly defaultCurrency: string,
  ) {}

  /** El saldo se calcula desde los movimientos, así nunca se desincroniza. */
  async list(
    cutoff = businessDate(),
    manager: EntityManager = this.accounts.manager,
    ids?: string[],
  ): Promise<AccountView[]> {
    const rows: any[] = await manager.query(
      `
      SELECT a.id, a.name, a.logo_url, a.type, a.currency, a.initial_balance, a.archived,
             a.initial_balance + COALESCE(m.total, 0) AS balance
      FROM accounts a
      LEFT JOIN (
        SELECT account_id, SUM(amount) AS total FROM (${ENTRIES}) e
        WHERE date<=$2 ${ids ? 'AND account_id=ANY($3::uuid[])' : ''} GROUP BY account_id
      ) m ON m.account_id = a.id
      WHERE a.owner_id=$1 ${ids ? 'AND a.id=ANY($3::uuid[])' : ''}`,
      ids ? [owner(), cutoff, ids] : [owner(), cutoff],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      ...(r.logo_url ? { logoUrl: r.logo_url } : {}),
      type: r.type,
      currency: r.currency,
      archived: r.archived,
      initialBalance: fromCents(r.initial_balance),
      balance: fromCents(r.balance),
    })).sort(byName);
  }

  /** Estado de cuenta: el saldo de cada línea se calcula al consultar y nunca se guarda. */
  async statement(id: string, { cursor, limit = 50 }: StatementQueryDto) {
    const account = await this.accounts.findOneBy({ id, ownerId: owner() });
    if (!account) throw new NotFoundException('Cuenta no encontrada');
    const params: unknown[] = [owner(), id, account.initialBalance, limit + 1];
    let after = '';
    if (cursor) {
      const [date, stamp, last, ...extra] = Buffer.from(cursor, 'base64url').toString().split('|');
      if (extra.length || !isDate(date) || !/^\d{1,12}\.\d{6}$/.test(stamp) || !isUUID(last))
        throw new BadRequestException('Cursor inválido');
      params.push(date, stamp, last);
      after = 'WHERE (date,created_at,id) < ($5::date,to_timestamp($6::numeric),$7::uuid)';
    }
    // La ventana recorre toda la cuenta antes de paginar para que el saldo no dependa de la página.
    const rows: any[] = await this.accounts.query(
      `
      SELECT id, kind, date::text AS day, extract(epoch FROM created_at)::text AS stamp, amount,
             balance, counterpart_id, category_id, category, description
      FROM (
        SELECT e.*, $3::bigint + SUM(amount) OVER (ORDER BY date, created_at, id) AS balance
        FROM (${ENTRIES}) e WHERE account_id=$2
      ) s ${after}
      ORDER BY date DESC, created_at DESC, id DESC LIMIT $4`,
      params,
    );
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      initialBalance: fromCents(account.initialBalance),
      items: page.map((r) => ({
        id: r.id,
        kind: r.kind,
        date: r.day,
        amount: fromCents(r.amount),
        previous: fromCents(Number(r.balance) - Number(r.amount)),
        balance: fromCents(r.balance),
        counterpartId: r.counterpart_id,
        categoryId: r.category_id,
        category: r.category,
        description: r.description,
      })),
      nextCursor:
        rows.length > limit
          ? Buffer.from([last.day, last.stamp, last.id].join('|')).toString('base64url')
          : null,
    };
  }

  async create(dto: CreateAccountDto, id?: string) {
    const data = {
      ownerId: owner(),
      name: dto.name,
      type: dto.type,
      logoUrl: parseLogo(dto.logoUrl),
      currency: dto.currency ?? this.defaultCurrency,
      initialBalance: parseBalance(dto.initialBalance ?? 0),
    };
    if (id) {
      await this.accounts.insert({ ...data, id }).catch(duplicateName);
      return this.view(id);
    }
    const saved = await this.accounts.save(this.accounts.create(data)).catch(duplicateName);
    return this.view(saved.id);
  }

  async update(id: string, dto: UpdateAccountDto) {
    return this.accounts.manager.transaction(async (m) => {
      const account = await m.findOne(Account, {
        where: { id, ownerId: owner() },
        lock: { mode: 'pessimistic_write' },
      });
      if (!account) throw new NotFoundException('Cuenta no encontrada');
      if (dto.logoUrl !== undefined) account.logoUrl = parseLogo(dto.logoUrl);
      if (dto.name !== undefined) account.name = dto.name;
      if (dto.type !== undefined) account.type = dto.type;
      if (dto.archived !== undefined) account.archived = dto.archived;
      const date = businessDate();
      if (dto.initialBalance !== undefined || dto.balance !== undefined) {
        if (dto.initialBalance !== undefined && dto.balance !== undefined)
          throw new BadRequestException('Indica un único saldo');
        const current = (await this.list(date, m)).find((a) => a.id === id)!;
        const previous = parseBalance(current.balance);
        if (dto.expectedBalance !== undefined && parseBalance(dto.expectedBalance) !== previous)
          throw new ConflictException('El saldo cambió. Actualiza la cuenta antes de ajustar.');
        const target = parseBalance(dto.balance !== undefined ? dto.balance : dto.initialBalance);
        if (target !== previous) {
          if (account.archived)
            throw new BadRequestException('Reactiva la cuenta antes de ajustar su saldo');
          await m.query(
            'INSERT INTO balance_adjustments(owner_id,account_id,previous,target,reason,effective_date) VALUES ($1,$2,$3,$4,$5,$6)',
            [owner(), id, previous, target, dto.reason ?? 'Ajuste manual', date],
          );
        }
      }
      await m.save(account).catch(duplicateName);
      return (await this.list(date, m)).find((a) => a.id === id);
    });
  }

  settings() {
    return { currency: this.defaultCurrency, currencies, timeZone: businessZone };
  }
  async adjustments(id: string) {
    const rows = await this.accounts.query(
      'SELECT previous,target,reason,created_at FROM balance_adjustments WHERE owner_id=$1 AND account_id=$2 ORDER BY created_at DESC',
      [owner(), id],
    );
    return rows.map((r: any) => ({
      previous: fromCents(r.previous),
      target: fromCents(r.target),
      reason: r.reason,
      date: r.created_at,
    }));
  }

  async remove(id: string) {
    try {
      const result = await this.accounts.delete({ id, ownerId: owner() });
      if (!result.affected) throw new NotFoundException('Cuenta no encontrada');
    } catch (error) {
      if ((error as { code?: string }).code === '23503') {
        throw new ConflictException('La cuenta tiene movimientos; archívala en lugar de borrarla');
      }
      throw error;
    }
  }

  private async view(id: string) {
    return (await this.list()).find((a) => a.id === id)!;
  }
}

@Controller('api/accounts')
export class AccountsController {
  constructor(private readonly service: AccountsService) {}

  @Get('settings') settings() {
    return this.service.settings();
  }
  @Get(':id/adjustments') adjustments(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.adjustments(id);
  }
  @Get(':id/statement') statement(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: StatementQueryDto,
  ) {
    return this.service.statement(id, query);
  }
  @Get() list() {
    return this.service.list();
  }
  @Post() create(@Body() dto: CreateAccountDto) {
    return this.service.create(dto);
  }
  @Patch(':id') update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAccountDto) {
    return this.service.update(id, dto);
  }
  @Delete(':id') @HttpCode(204) remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.remove(id);
  }
}
