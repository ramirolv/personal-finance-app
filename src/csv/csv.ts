import { owner } from '../identity.js';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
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
import type { TxData } from '../shared/transactions.js';
import { DataSource } from 'typeorm';
import { Account, Transaction } from '../db/entities.js';
import { IsOptional, IsUUID, Matches } from 'class-validator';
import { fromCents, isDate } from '../money.js';
import { validateTx } from '../shared/transactions.js';
import { decode, fold, readAmount, readDate } from './normalize.js';
import {
  buildTemplate,
  isOldExcel,
  isZip,
  readSheet,
  serialDate,
  type Sheet,
  XLSX_TYPE,
} from './xlsx.js';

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
/** Un movimiento es posible repetido solo si coincide en todo lo que se puede ver. */
const identity = (t: TxData) =>
  JSON.stringify([
    t.date,
    t.type,
    t.accountId,
    t.destinationAccountId,
    t.amount,
    t.destinationAmount,
    fold(t.category),
    fold(t.description),
  ]);
/** Busca por nombre exacto y, si no hay, sin acentos ni mayúsculas cuando solo hay un candidato. */
function finder<T extends { name: string }>(items: T[]) {
  return (name: string) => {
    const exact = items.find((i) => i.name === name);
    if (exact) return exact;
    const close = items.filter((i) => fold(i.name) === fold(name));
    return close.length === 1
      ? close[0]
      : close.find((i) => i.name.toLowerCase() === name.toLowerCase());
  };
}
interface Row {
  excel?: boolean;
  line: number;
  values: Record<string, string>;
}
// Evita que Excel/Sheets ejecute como fórmula un texto que empiece con = + - @
const escapeCell = (v: string) => (/^'*[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const unescapeCell = (v: string) => (/^'+[=+\-@\t\r]/.test(v) ? v.slice(1) : v);

export class ExportQueryDto {
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
}

@Injectable()
export class CsvService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async export({ accountId, from, to }: ExportQueryDto) {
    for (const d of [from, to])
      if (d && !isDate(d)) throw new BadRequestException('Fecha inválida');
    if (from && to && from > to) throw new BadRequestException('La fecha inicial supera la final');
    const accounts = new Map(
      (await this.db.getRepository(Account).findBy({ ownerId: owner() })).map((a) => [
        a.id,
        a.name,
      ]),
    );
    if (accountId && !accounts.has(accountId)) throw new NotFoundException('Cuenta no encontrada');
    const query = this.db
      .getRepository(Transaction)
      .createQueryBuilder('t')
      .where('t.ownerId=:owner', { owner: owner() });
    // Una transferencia pertenece a sus dos cuentas.
    if (accountId)
      query.andWhere('(t.accountId=:a OR t.destinationAccountId=:a)', {
        a: accountId,
      });
    if (from) query.andWhere('t.date>=:from', { from });
    if (to) query.andWhere('t.date<=:to', { to });
    const txs = await query
      .orderBy('t.date')
      .addOrderBy('t.createdAt')
      .addOrderBy('t.id')
      .getMany();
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
    const csv = '\uFEFF' + stringify([COLUMNS, ...rows]);
    const account = accountId && fold(accounts.get(accountId)!).replace(/[^a-z0-9]+/g, '-');
    const name = [
      'movimientos',
      account && account.replace(/^-|-$/g, ''),
      from && (to ? from : `desde-${from}`),
      to && (from ? `a-${to}` : `hasta-${to}`),
    ];
    return { csv, filename: name.filter(Boolean).join('-') + '.csv' };
  }

  async template() {
    const accounts = await this.db.query(
      'SELECT name,currency FROM accounts WHERE owner_id=$1 AND NOT archived ORDER BY lower(name)',
      [owner()],
    );
    const categories: { type: string; name: string }[] = await this.db.query(
      'SELECT type,name FROM categories WHERE owner_id=$1 AND NOT archived ORDER BY lower(name)',
      [owner()],
    );
    const names = (type: string) => categories.filter((c) => c.type === type).map((c) => c.name);
    return buildTemplate({
      accounts,
      expense: names('expense'),
      income: names('income'),
    });
  }

  /**
   * Todo o nada: si una fila falla, no se guarda ninguna. Los posibles repetidos se omiten,
   * salvo las filas indicadas en `include`. `dryRun` devuelve el detalle sin guardar.
   */
  async import(buffer: Buffer, dryRun: boolean, include: number[] = [], filename = '') {
    const records = this.read(buffer);
    return this.db.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [owner()]);
      // Incluye las archivadas: una exportación propia siempre se puede volver a leer.
      const accounts = await manager.findBy(Account, { ownerId: owner() });
      const byId = new Map(accounts.map((a) => [a.id, a]));
      const account = finder(accounts);
      const lookup = (name: string) => (name ? (account(name)?.id ?? 'desconocida') : '');
      const known: { type: string; name: string }[] = await manager.query(
        'SELECT type,name FROM categories WHERE owner_id=$1',
        [owner()],
      );
      const created: { type: string; name: string }[] = [];

      const errors: { row: number; errors: string[] }[] = [];
      const pending: Array<TxData & { row: number }> = [];
      let dayFirst = false;
      for (const { line, values: r, excel } of records) {
        if (!COLUMNS.some((k) => r[k])) continue;
        const text = (key: string) => r[key] ?? '';
        const type = TYPE_FROM[fold(text('tipo'))];
        const date = readDate(text('fecha'));
        const { data, errors: found } = validateTx(
          {
            type,
            date: date?.date,
            accountId: lookup(text('cuenta')),
            destinationAccountId: lookup(text('cuenta_destino')),
            amount: readAmount(text('monto'), excel) ?? '',
            destinationAmount: text('monto_destino')
              ? (readAmount(text('monto_destino'), excel) ?? 'inválido')
              : '',
            category: text('categoria'),
            description: text('descripcion'),
          },
          byId,
        );
        if (!data) {
          errors.push({
            row: line,
            errors: found.map((e) => this.explain(e, text)),
          });
          continue;
        }
        dayFirst ||= !!date?.ambiguous;
        if (data.category) {
          const same = finder([...known, ...created].filter((c) => c.type === type))(data.category);
          if (same) data.category = same.name;
          else created.push({ type, name: data.category });
        }
        pending.push({ ...data, row: line });
      }

      if (errors.length && !dryRun) {
        throw new BadRequestException({
          message: `${errors.length} fila(s) con errores; no se importó nada`,
          errors: errors.slice(0, 50),
        });
      }
      if (!pending.length && !errors.length)
        throw new BadRequestException(
          'El archivo no tiene movimientos. Escríbelos en la hoja Movimientos de la plantilla.',
        );

      // Cuenta coincidencias: dos filas iguales solo están en el historial si allí también hay dos.
      const dates = pending.map((t) => t.date).sort();
      const stored = new Map<string, number>();
      if (dates.length) {
        const history = await manager
          .createQueryBuilder(Transaction, 't')
          .where('t.ownerId=:owner AND t.date BETWEEN :from AND :to', {
            owner: owner(),
            from: dates[0],
            to: dates[dates.length - 1],
          })
          .getMany();
        for (const t of history) stored.set(identity(t), (stored.get(identity(t)) ?? 0) + 1);
      }
      const seen = new Map<string, number>();
      const chosen = new Set(include);
      const items = pending.map((t) => {
        const key = identity(t);
        const n = (seen.get(key) ?? 0) + 1;
        seen.set(key, n);
        const repeated = n <= (stored.get(key) ?? 0) ? 'history' : n > 1 ? 'file' : null;
        return { t, repeated };
      });
      const accepted = items.filter((i) => !i.repeated || chosen.has(i.t.row)).map((i) => i.t);
      const omitted = items.filter((i) => i.repeated && !chosen.has(i.t.row)).map((i) => i.t.row);
      if (!dryRun && accepted.length) {
        const [{ id: importId }] = await manager.query(
          'INSERT INTO imports(owner_id,filename,total) VALUES($1,$2,$3) RETURNING id',
          [owner(), filename || 'Archivo', accepted.length],
        );
        for (let i = 0; i < accepted.length; i += 500)
          await manager.insert(
            Transaction,
            accepted
              .slice(i, i + 500)
              .map(({ row, ...t }) => ({ ...t, ownerId: owner(), importId })),
          );
        // Las crea el disparador de la base al insertar; se anotan para quitarlas al deshacer.
        if (created.length)
          await manager.query(
            `UPDATE imports SET new_categories=COALESCE((
               SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name)) FROM categories c
               JOIN jsonb_to_recordset($3::jsonb) AS n(type text,name text)
                 ON n.type=c.type AND n.name=c.name
               WHERE c.owner_id=$1),'[]') WHERE owner_id=$1 AND id=$2`,
            [owner(), importId, JSON.stringify(created)],
          );
      }
      const summary = {
        dryRun,
        rows: pending.length,
        imported: accepted.length,
        skipped: omitted.length,
        skippedRows: omitted,
      };
      if (!dryRun) return summary;
      return {
        ...summary,
        dayFirst,
        errorCount: errors.length,
        errors: errors.slice(0, 50),
        newCategories: created,
        items: items.map(({ t, repeated }) => ({
          row: t.row,
          date: t.date,
          type: t.type,
          account: byId.get(t.accountId)!.name,
          currency: byId.get(t.accountId)!.currency,
          destination: t.destinationAccountId ? byId.get(t.destinationAccountId)!.name : null,
          amount: fromCents(t.amount),
          category: t.category,
          description: t.description,
          repeated,
        })),
      };
    });
  }

  /** Las importaciones de las que todavía queda algún movimiento. */
  imports() {
    return this.db.query(
      `SELECT i.id, i.filename, i.total, i.created_at AS "createdAt",
         count(*)::int AS remaining,
         (count(*) FILTER (WHERE t.import_edited))::int AS edited,
         EXISTS(
           SELECT 1 FROM balance_adjustments b JOIN transactions x
             ON x.owner_id=b.owner_id AND b.account_id IN (x.account_id,x.destination_account_id)
           WHERE b.owner_id=i.owner_id AND x.import_id=i.id AND b.created_at>i.created_at
         ) AS adjusted
       FROM imports i JOIN transactions t ON t.owner_id=i.owner_id AND t.import_id=i.id
       WHERE i.owner_id=$1 GROUP BY i.id ORDER BY i.created_at DESC LIMIT 10`,
      [owner()],
    );
  }

  /** Borra lo que queda de una importación y las categorías que creó, si nadie más las usa. */
  undo(id: string) {
    return this.db.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [owner()]);
      const [found] = await manager.query(
        'SELECT new_categories::text AS categories FROM imports WHERE owner_id=$1 AND id=$2',
        [owner(), id],
      );
      if (!found) throw new NotFoundException('Esta importación ya no existe');
      const { affected } = await manager.delete(Transaction, {
        ownerId: owner(),
        importId: id,
      });
      // Una categoría renombrada, archivada o personalizada ya es de la persona: se conserva.
      await manager.query(
        `DELETE FROM categories c USING jsonb_to_recordset($2::jsonb) AS n(id uuid,name text)
         WHERE c.owner_id=$1 AND c.id=n.id AND c.name=n.name AND NOT c.archived
           AND c.icon='tag' AND c.color='#526b81'
           AND NOT EXISTS(SELECT 1 FROM transactions t WHERE t.owner_id=$1 AND t.category_id=c.id)`,
        [owner(), found.categories],
      );
      await manager.query('DELETE FROM imports WHERE owner_id=$1 AND id=$2', [owner(), id]);
      return { deleted: affected ?? 0 };
    });
  }

  /** Traduce los errores de la API a lo que la persona ve en su archivo. */
  private explain(error: string, text: (key: string) => string) {
    for (const [start, key, missing] of [
      ['fecha inválida', 'fecha', 'falta la fecha'],
      ['tipo inválido', 'tipo', 'falta el tipo'],
      ['monto debe', 'monto', 'falta el monto'],
      ['la cuenta no existe', 'cuenta', 'falta la cuenta'],
    ])
      if (error.startsWith(start) && !text(key)) return missing;
    if (error.startsWith('fecha inválida'))
      return `la fecha «${text('fecha')}» no es válida; usa día/mes/año, por ejemplo 25/12/2026`;
    if (error.startsWith('tipo inválido'))
      return `el tipo «${text('tipo')}» no es válido; usa gasto, ingreso o transferencia`;
    if (error.startsWith('monto debe'))
      return `el monto «${text('monto')}» no es válido; escribe por ejemplo 1234.50`;
    if (error === 'la cuenta no existe') return `no tienes una cuenta «${text('cuenta')}»`;
    if (error === 'la cuenta destino no existe')
      return `no tienes una cuenta destino «${text('cuenta_destino')}»`;
    return error;
  }

  private read(buffer: Buffer): Row[] {
    if (isOldExcel(buffer))
      throw new BadRequestException(
        'Este archivo es de un Excel antiguo o tiene contraseña. Guárdalo como .xlsx sin contraseña.',
      );
    const rows = isZip(buffer) ? this.readExcel(buffer) : this.readCsv(buffer);
    if (!rows.length) throw new BadRequestException('El archivo no tiene filas');
    if (rows.length > MAX_ROWS)
      throw new BadRequestException(`Máximo ${MAX_ROWS} filas por archivo`);
    return rows;
  }

  private readExcel(buffer: Buffer): Row[] {
    let sheet: Sheet;
    try {
      sheet = readSheet(buffer);
    } catch {
      throw new BadRequestException('No se pudo leer el Excel. Ábrelo y vuelve a guardarlo.');
    }
    // El encabezado puede no estar en la primera fila si la persona agregó un título.
    const names = (cells: Map<number, { text: string }>) =>
      new Map([...cells].map(([i, c]) => [i, fold(c.text).replaceAll(' ', '_')]));
    const at = sheet.rows
      .slice(0, 10)
      .findIndex((r) => REQUIRED.every((c) => [...names(r.cells).values()].includes(c)));
    if (at < 0)
      throw new BadRequestException(
        `La hoja debe tener los encabezados ${REQUIRED.join(', ')}. Usa la plantilla.`,
      );
    const columns = names(sheet.rows[at].cells);
    return sheet.rows.slice(at + 1).map(({ line, cells }) => {
      const values: Record<string, string> = {};
      for (const [i, cell] of cells) {
        const key = columns.get(i);
        if (!key) continue;
        values[key] =
          !cell.number || ((key === 'monto' || key === 'monto_destino') && !/[eE]/.test(cell.text))
            ? cell.text
            : key === 'fecha'
              ? serialDate(Number(cell.text), sheet.dayOffset)
              : // Excel guarda 0.1+0.2 como 0.30000000000000004.
                String(Number(Number(cell.text).toPrecision(15)));
      }
      return { line, values, excel: true };
    });
  }

  private readCsv(buffer: Buffer): Row[] {
    const content = decode(buffer).replace(/^\uFEFF/, '');
    if (content.includes('\uFFFD'))
      throw new BadRequestException(
        'El archivo tiene letras dañadas. Vuelve a guardarlo desde Excel como CSV UTF-8.',
      );
    // Las líneas vacías cuentan para que el número de fila coincida con el de Excel.
    const blank = /^(?:[ \t]*\r?\n)*/.exec(content)![0];
    const first = blank.split('\n').length;
    const body = content.slice(blank.length);
    const header = body.split(/\r?\n/, 1)[0];
    let records: Record<string, string>[];
    try {
      records = parse(body, {
        delimiter: [';', '\t'].find((d) => header.includes(d)) ?? ',',
        columns: (cols: string[]) => {
          const names = cols.map((c) => fold(c).replaceAll(' ', '_'));
          const missing = REQUIRED.filter((c) => !names.includes(c));
          if (missing.length) throw new Error(`faltan columnas: ${missing.join(', ')}`);
          return names;
        },
        relax_column_count_less: true,
        trim: true,
      }) as Record<string, string>[];
    } catch (error) {
      const { code, message, records: done } = error as Error & { code?: string; records?: number };
      if (code === 'CSV_RECORD_INCONSISTENT_COLUMNS')
        throw new BadRequestException(
          `La fila ${first + 1 + (done ?? 0)} tiene más columnas que el encabezado. ` +
            'Si un texto o monto lleva comas, escríbelo entre comillas.',
        );
      throw new BadRequestException(`No se pudo leer el CSV: ${message}`);
    }
    return records.map((record, i) => ({
      line: first + 1 + i,
      values: Object.fromEntries(Object.entries(record).map(([k, v]) => [k, unescapeCell(v)])),
    }));
  }
}

@Controller('api/csv')
export class CsvController {
  constructor(private readonly service: CsvService) {}

  @Get('template')
  async template(@Res() res: Response) {
    res
      .attachment('plantilla-movimientos.xlsx')
      .type(XLSX_TYPE)
      .send(await this.service.template());
  }

  @Get('export')
  async export(@Query() query: ExportQueryDto, @Res() res: Response) {
    const { csv, filename } = await this.service.export(query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  }

  @Get('imports') imports() {
    return this.service.imports();
  }

  @Delete('imports/:id') undo(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.undo(id);
  }

  @Post('import')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    }),
  )
  import(
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query('dryRun') dryRun?: string,
    @Body('include') include?: unknown,
  ) {
    if (!file) throw new BadRequestException('Adjunta el archivo en el campo "file"');
    if (include && (typeof include !== 'string' || !/^\d{1,6}(,\d{1,6})*$/.test(include)))
      throw new BadRequestException('include debe ser una lista de filas separadas por coma');
    return this.service.import(
      file.buffer,
      dryRun === 'true',
      include ? String(include).split(',').map(Number) : [],
      // Multer entrega el nombre en latin1 aunque el navegador lo envía en UTF-8.
      Buffer.from(file.originalname, 'latin1')
        .toString('utf8')
        .replace(/\p{Cc}/gu, '')
        .slice(0, 200),
    );
  }
}
