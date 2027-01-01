import { owner } from '../identity.js';
import { BadRequestException, Controller, Get, Injectable, Query } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AccountsService } from '../accounts/accounts.js';
import { businessDate } from '../money.js';
import { summaryPeriod, summarize } from '../shared/summary.js';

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
    const period = summaryPeriod(month, businessDate());
    const { cutoff } = period;
    const accounts = await this.accounts.list(cutoff);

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

    return summarize(period, accounts, flows, categories);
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
