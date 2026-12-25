import { owner } from '../identity.js';
import { BadRequestException, Controller, Get, Injectable, Query } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AccountsService } from '../accounts/accounts.js';
import { businessDate, fromCents, toCents } from '../money.js';

const MONTH = /^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/;

@Injectable()
export class DashboardService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly accounts: AccountsService,
  ) {}

  /** Todo se agrupa por moneda: sumar GTQ con USD daría un número sin sentido. */
  async summary(month: string) {
    const first = `${month}-01`;
    const today = businessDate();
    const end = new Date(first + 'T12:00:00Z');
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    const cutoff = end.toISOString().slice(0, 10) < today ? end.toISOString().slice(0, 10) : today;
    const accounts = (await this.accounts.list(cutoff)).filter((a) => !a.archived);

    const flows: any[] = await this.db.query(
      `
      SELECT a.currency, to_char(t.date, 'YYYY-MM') AS month, t.type, SUM(ABS(t.amount)) AS total
      FROM transactions t JOIN accounts a ON a.id = t.account_id
      WHERE t.owner_id=$2 AND t.date<=$3 AND t.type <> 'transfer'
        AND t.date >= $1::date - interval '5 months' AND t.date < $1::date + interval '1 month'
      GROUP BY 1, 2, 3`,
      [first, owner(), cutoff],
    );

    const categories: any[] = await this.db.query(
      `
      SELECT a.currency, COALESCE(NULLIF(t.category, ''), 'Sin categoría') AS category, SUM(ABS(t.amount)) AS total
      FROM transactions t JOIN accounts a ON a.id = t.account_id
      WHERE t.owner_id=$2 AND t.date<=$3 AND t.type = 'expense' AND t.date >= $1::date AND t.date < $1::date + interval '1 month'
      GROUP BY 1, 2 ORDER BY total DESC, category`,
      [first, owner(), cutoff],
    );

    const [y, m] = month.split('-').map(Number);
    const months = Array.from({ length: 6 }, (_, i) =>
      new Date(Date.UTC(y, m - 6 + i, 1)).toISOString().slice(0, 7),
    );

    const currencies = [
      ...new Set([...accounts.map((a) => a.currency), ...flows.map((r): string => r.currency)]),
    ]
      .sort()
      .map((currency) => {
        const total = (mo: string, type: string) =>
          Number(
            flows.find((f) => f.currency === currency && f.month === mo && f.type === type)
              ?.total ?? 0,
          );
        const balance = accounts
          .filter((a) => a.currency === currency)
          .reduce((sum, a) => sum + toCents(a.balance)!, 0);
        return {
          currency,
          balance: fromCents(balance),
          income: fromCents(total(month, 'income')),
          expense: fromCents(total(month, 'expense')),
          net: fromCents(total(month, 'income') - total(month, 'expense')),
          trend: months.map((mo) => ({
            month: mo,
            income: fromCents(total(mo, 'income')),
            expense: fromCents(total(mo, 'expense')),
          })),
          categories: categories
            .filter((c) => c.currency === currency)
            .map((c) => ({ category: c.category, total: fromCents(c.total) })),
        };
      });
    return { month, cutoff, currencies, accounts };
  }
}

@Controller('api/dashboard')
export class DashboardController {
  constructor(private readonly service: DashboardService) {}

  @Get()
  get(@Query('month') month = businessDate().slice(0, 7)) {
    if (typeof month !== 'string' || !MONTH.test(month))
      throw new BadRequestException('month debe ser AAAA-MM');
    return this.service.summary(month);
  }
}
