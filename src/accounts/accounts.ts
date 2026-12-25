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
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Length, ValidateIf } from 'class-validator';
import { EntityManager, Repository } from 'typeorm';
import { Account, ACCOUNT_TYPES, type AccountType } from '../db/entities.js';
import { businessDate, businessZone, currencies, fromCents, toCents } from '../money.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const defined = (_: object, value: unknown) => value !== undefined;

export class CreateAccountDto {
  @Transform(trim) @IsString() @Length(1, 80) name: string;
  @IsIn(ACCOUNT_TYPES) type: AccountType;
  @ValidateIf(defined)
  @IsIn(currencies, { message: 'currency debe ser un código ISO como GTQ o USD' })
  currency?: string;
  @IsOptional() initialBalance?: string | number;
}

export class UpdateAccountDto {
  @ValidateIf(defined) @Transform(trim) @IsString() @Length(1, 80) name?: string;
  @ValidateIf(defined) @IsIn(ACCOUNT_TYPES) type?: AccountType;
  @ValidateIf(defined) balance?: string | number;
  @ValidateIf(defined) expectedBalance?: string | number;
  @ValidateIf(defined) @Transform(trim) @IsString() @Length(1, 250) reason?: string;
  @ValidateIf(defined) initialBalance?: string | number;
  @ValidateIf(defined) @IsBoolean() archived?: boolean;
}

export interface AccountView {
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
  ): Promise<AccountView[]> {
    const rows: any[] = await manager.query(
      `
      SELECT a.id, a.name, a.type, a.currency, a.initial_balance, a.archived,
             a.initial_balance + COALESCE(m.total, 0) AS balance
      FROM accounts a
      LEFT JOIN (
        SELECT account_id, SUM(delta) AS total FROM (
          SELECT account_id, CASE WHEN type = 'income' THEN amount ELSE -amount END AS delta FROM transactions WHERE owner_id=$1 AND date<=$2
          UNION ALL
          SELECT destination_account_id, destination_amount FROM transactions WHERE owner_id=$1 AND type = 'transfer' AND date<=$2
          UNION ALL SELECT account_id,target-previous FROM balance_adjustments WHERE owner_id=$1 AND effective_date<=$2
        ) d GROUP BY account_id
      ) m ON m.account_id = a.id
      WHERE a.owner_id=$1 ORDER BY a.archived, lower(a.name)`,
      [owner(), cutoff],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      currency: r.currency,
      archived: r.archived,
      initialBalance: fromCents(r.initial_balance),
      balance: fromCents(r.balance),
    }));
  }

  async create(dto: CreateAccountDto, id?: string) {
    if (id) {
      await this.accounts.insert({ ownerId: owner(), id, name: dto.name, type: dto.type,
        currency: dto.currency ?? this.defaultCurrency, initialBalance: parseBalance(dto.initialBalance ?? 0)
      }).catch(duplicateName);
      return this.view(id);
    }
    const saved = await this.accounts
      .save(
        this.accounts.create({
          ownerId: owner(),
          name: dto.name,
          type: dto.type,
          currency: dto.currency ?? this.defaultCurrency,
          initialBalance: parseBalance(dto.initialBalance ?? 0),
        }),
      )
      .catch(duplicateName);
    return this.view(saved.id);
  }

  async update(id: string, dto: UpdateAccountDto) {
    return this.accounts.manager.transaction(async (m) => {
      const account = await m.findOne(Account, {
        where: { id, ownerId: owner() },
        lock: { mode: 'pessimistic_write' },
      });
      if (!account) throw new NotFoundException('Cuenta no encontrada');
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
