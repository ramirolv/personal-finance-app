import { owner } from '../identity.js';
import {
  BadRequestException,
  Controller,
  Get,
  Injectable,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectDataSource } from '@nestjs/typeorm';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import type { Response } from 'express';
import type { TxData } from '../transactions/rules.js';
import { DataSource } from 'typeorm';
import { Account, Transaction } from '../db/entities.js';
import { fromCents } from '../money.js';
import { validateTx } from '../transactions/rules.js';

export const COLUMNS = [
  'fecha',
  'tipo',
  'cuenta',
  'cuenta_destino',
  'monto',
  'monto_destino',
  'categoria',
  'descripcion',
];
const REQUIRED = ['fecha', 'tipo', 'cuenta', 'monto'];
const TYPE_ES: Record<string, string> = {
  income: 'ingreso',
  expense: 'gasto',
  transfer: 'transferencia',
};
const TYPE_FROM: Record<string, string> = {
  ingreso: 'income',
  gasto: 'expense',
  transferencia: 'transfer',
  income: 'income',
  expense: 'expense',
  transfer: 'transfer',
};
const MAX_ROWS = 20_000;
// Evita que Excel/Sheets ejecute como fórmula un texto que empiece con = + - @
const escapeCell = (v: string) => (/^'*[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const unescapeCell = (v: string) => (/^'+[=+\-@\t\r]/.test(v) ? v.slice(1) : v);

@Injectable()
export class CsvService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async export(): Promise<string> {
    const accounts = new Map(
      (await this.db.getRepository(Account).findBy({ ownerId: owner() })).map((a) => [
        a.id,
        a.name,
      ]),
    );
    const txs = await this.db
      .getRepository(Transaction)
      .find({ where: { ownerId: owner() }, order: { date: 'ASC', createdAt: 'ASC' } });
    const rows = txs.map((t) => [
      t.date,
      TYPE_ES[t.type],
      escapeCell(accounts.get(t.accountId)!),
      t.destinationAccountId ? escapeCell(accounts.get(t.destinationAccountId)!) : '',
      fromCents(t.amount),
      t.destinationAmount === null ? '' : fromCents(t.destinationAmount),
      t.type === 'transfer' ? '' : escapeCell(t.category),
      escapeCell(t.description),
    ]);
    // BOM para que Excel reconozca UTF-8
    return '\uFEFF' + stringify([COLUMNS, ...rows]);
  }

  async template() {
    const accounts = await this.db.query(
      'SELECT name,currency FROM accounts WHERE owner_id=$1 AND NOT archived ORDER BY name',
      [owner()],
    );
    const categories = await this.db.query(
      'SELECT type,name FROM categories WHERE owner_id=$1 AND NOT archived ORDER BY type,name',
      [owner()],
    );
    const refs = [
      ...accounts.map((a: { name: string; currency: string }) => [
        'cuenta',
        escapeCell(a.name),
        a.currency,
      ]),
      ...categories.map((c: { name: string; type: string }) => [
        'categoria',
        escapeCell(c.name),
        TYPE_ES[c.type],
      ]),
    ];
    return (
      '\uFEFF' +
      stringify([
        [...COLUMNS, 'referencia', 'nombre', 'moneda_o_tipo'],
        ...refs.map((r) => [...COLUMNS.map(() => ''), ...r]),
      ])
    );
  }

  /** Todo o nada: si una fila falla, no se guarda ninguna. */
  async import(buffer: Buffer, dryRun: boolean) {
    const records = this.read(buffer);
    return this.db.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [owner()]);
      const accounts = await manager.findBy(Account, { ownerId: owner(), archived: false });
      const byId = new Map(accounts.map((a) => [a.id, a]));
      const byName = new Map(accounts.map((a) => [a.name.toLowerCase(), a.id]));
      const lookup = (name = '') => {
        if (!name) return '';
        return byName.get(unescapeCell(name).toLowerCase()) ?? `desconocida:${name}`;
      };

      const errors: { row: number; errors: string[] }[] = [];
      const pending: Array<TxData & { row: number }> = [];
      records.forEach((r, i) => {
        if (!COLUMNS.some((k) => r[k])) return;
        const { data, errors: found } = validateTx(
          {
            type: TYPE_FROM[(r.tipo ?? '').toLowerCase()],
            date: r.fecha,
            accountId: lookup(r.cuenta),
            destinationAccountId: lookup(r.cuenta_destino),
            amount: unescapeCell(r.monto ?? ''),
            destinationAmount: unescapeCell(r.monto_destino ?? ''),
            category: unescapeCell(r.categoria ?? ''),
            description: unescapeCell(r.descripcion ?? ''),
          },
          byId,
        );

        if (!data || found.length) errors.push({ row: i + 2, errors: found });
        else pending.push({ ...data, row: i + 2 });
      });

      if (errors.length) {
        throw new BadRequestException({
          message: `${errors.length} fila(s) con errores; no se importó nada`,
          errors: errors.slice(0, 50),
        });
      }

      if (!pending.length)
        throw new BadRequestException(
          'Agrega movimientos en las primeras ocho columnas de la plantilla.',
        );
      // Mismo criterio dentro del archivo y frente al historial del propietario.
      const duplicates: { line: number }[] = await manager.query(
        `
        WITH src AS (
          SELECT *,row_number() OVER(PARTITION BY date,type,"accountId",amount,lower(category) ORDER BY "row") AS n
          FROM jsonb_to_recordset($1::jsonb) AS r("row" int,date date,type text,"accountId" uuid,amount bigint,category text)
        )
        SELECT "row" AS line FROM src s WHERE n>1 OR EXISTS(
          SELECT 1 FROM transactions t WHERE t.owner_id=$2 AND t.date=s.date AND t.type=s.type
          AND t.account_id=s."accountId" AND t.amount=s.amount AND lower(t.category)=lower(s.category)
        ) ORDER BY "row"`,
        [JSON.stringify(pending), owner()],
      );
      const omitted = new Set(duplicates.map((d) => d.line));
      const unique = pending
        .filter((t) => !omitted.has(t.row))
        .map(({ row, ...t }) => ({ ...t, ownerId: owner() }));
      if (!dryRun)
        for (let i = 0; i < unique.length; i += 500)
          await manager.insert(Transaction, unique.slice(i, i + 500));
      const summary = {
        dryRun,
        rows: pending.length,
        imported: unique.length,
        skipped: omitted.size,
        skippedRows: [...omitted],
      };
      return summary;
    });
  }

  private read(buffer: Buffer): Record<string, string>[] {
    const content = buffer.toString('utf8');
    if (content.includes('\uFFFD')) throw new BadRequestException('El archivo debe estar en UTF-8');
    const header = content.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0];
    let records: Record<string, string>[];
    try {
      records = parse(content, {
        bom: true,
        delimiter: header.includes(';') ? ';' : ',', // Excel en español suele usar ;
        columns: (cols: string[]) => {
          const names = cols.map((c) => c.trim().toLowerCase());
          const missing = REQUIRED.filter((c) => !names.includes(c));
          if (missing.length) throw new Error(`faltan columnas: ${missing.join(', ')}`);
          return names;
        },
        relax_column_count_less: true,
        trim: true,
        skip_empty_lines: true,
      }) as Record<string, string>[];
    } catch (error) {
      throw new BadRequestException(`CSV inválido: ${(error as Error).message}`);
    }
    if (!records.length) throw new BadRequestException('El archivo no tiene filas');
    if (records.length > MAX_ROWS)
      throw new BadRequestException(`Máximo ${MAX_ROWS} filas por archivo`);
    return records;
  }
}

@Controller('api/csv')
export class CsvController {
  constructor(private readonly service: CsvService) {}

  @Get('template')
  async template(@Res() res: Response) {
    res
      .attachment('plantilla.csv')
      .type('text/csv')
      .send(await this.service.template());
  }

  @Get('export')
  async export(@Res() res: Response) {
    const csv = await this.service.export();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="movimientos.csv"');
    res.send(csv);
  }

  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  import(@UploadedFile() file: Express.Multer.File | undefined, @Query('dryRun') dryRun?: string) {
    if (!file) throw new BadRequestException('Adjunta el archivo en el campo "file"');
    return this.service.import(file.buffer, dryRun === 'true');
  }
}
