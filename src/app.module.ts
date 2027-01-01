import { SyncController } from './sync/controller.js';
import { UsersController } from './users.js';
import { CategoriesController } from './categories.js';
import { type DynamicModule, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountsController, AccountsService } from './accounts/accounts.js';
import type { Config } from './config.js';
import { CsvController, CsvService } from './csv/csv.js';
import { DashboardController, DashboardService } from './dashboard/dashboard.js';
import { Account, Transaction } from './db/entities.js';
import { dbOptions } from './db/options.js';
import { HealthController } from './health.js';
import { TransactionsController, TransactionsService } from './transactions/transactions.js';

@Module({})
export class AppModule {
  static register(config: Config): DynamicModule {
    return {
      module: AppModule,
      imports: [
        TypeOrmModule.forRoot(dbOptions(config)),
        TypeOrmModule.forFeature([Account, Transaction]),
      ],
      controllers: [
        SyncController,
        UsersController,
        CategoriesController,
        AccountsController,
        TransactionsController,
        CsvController,
        DashboardController,
        HealthController,
      ],
      providers: [
        { provide: 'DEFAULT_CURRENCY', useValue: config.currency },
        AccountsService,
        TransactionsService,
        CsvService,
        DashboardService,
      ],
    };
  }
}
