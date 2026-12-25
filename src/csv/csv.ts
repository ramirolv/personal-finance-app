import {owner} from '../identity.js';
import {
  BadRequestException, Controller, Get, Injectable, Post, Query, Res,
  UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectDataSource } from '@nestjs/typeorm';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { Account, Transaction } from '../db/entities.js';
import { fromCents } from '../money.js';
import { validateTx } from '../transactions/rules.js';

export const COLUMNS = ['id', 'fecha', 'tipo', 'cuenta', 'cuenta_destino', 'monto', 'monto_destino', 'categoria', 'descripcion'];
const REQUIRED = ['fecha', 'tipo', 'cuenta', 'monto'];
const TYPE_ES: Record<string, string> = { income: 'ingreso', expense: 'gasto', transfer: 'transferencia' };
const TYPE_FROM: Record<string, string> = {
  ingreso: 'income', gasto: 'expense', transferencia: 'transfer',
  income: 'income', expense: 'expense', transfer: 'transfer',
};
const MAX_ROWS = 20_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Evita que Excel/Sheets ejecute como fórmula un texto que empiece con = + - @
const escapeCell = (v: string) => (/^'*[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const unescapeCell = (v: string) => (/^'+[=+\-@\t\r]/.test(v) ? v.slice(1) : v);

@Injectable()
export class CsvService {
  constructor(@InjectDataSource() private readonly db: DataSource) {}

  async export(): Promise<string> {
    const accounts = new Map((await this.db.getRepository(Account).findBy({ownerId:owner()})).map((a) => [a.id, a.name]));
    const txs = await this.db.getRepository(Transaction).find({ where:{ownerId:owner()}, order: { date: 'ASC', createdAt: 'ASC' } });
    const rows = txs.map((t) => [
      t.id, t.date, TYPE_ES[t.type],
      escapeCell(accounts.get(t.accountId)!),
      t.destinationAccountId ? escapeCell(accounts.get(t.destinationAccountId)!) : '',
      fromCents(t.amount),
      t.destinationAmount === null ? '' : fromCents(t.destinationAmount),
      t.type === 'transfer' ? '' : escapeCell(t.category), escapeCell(t.description),
    ]);
    // BOM para que Excel reconozca UTF-8
    return '\uFEFF' + stringify([COLUMNS, ...rows]);
  }

  /** Todo o nada: si una fila falla, no se guarda ninguna. */
  async import(buffer: Buffer, dryRun: boolean) {
    const records = this.read(buffer);
    return this.db.transaction(async (manager) => {
      const accounts = await manager.findBy(Account,{ownerId:owner()});
      const byId = new Map(accounts.map((a) => [a.id, a]));
      const byName = new Map(accounts.map((a) => [a.name.toLowerCase(), a.id]));
      const lookup = (name = '') => {
        if (!name) return '';
        return byName.get(unescapeCell(name).toLowerCase()) ?? `desconocida:${name}`;
      };

      const errors: { row: number; errors: string[] }[] = [];
      const pending: Partial<Transaction>[] = [];
      records.forEach((r, i) => {
        const id = (r.id ?? '').toLowerCase();
        const { data, errors: found } = validateTx({
          type: TYPE_FROM[(r.tipo ?? '').toLowerCase()],
          date: r.fecha,
          accountId: lookup(r.cuenta),
          destinationAccountId: lookup(r.cuenta_destino),
          amount: r.monto,
          destinationAmount: r.monto_destino,
          category: unescapeCell(r.categoria ?? ''),
          description: unescapeCell(r.descripcion ?? ''),
        }, byId);
        if (id && !UUID.test(id)) found.push('id inválido (déjalo vacío para filas nuevas)');
        if (!data || found.length) errors.push({ row: i + 2, errors: found });
        else pending.push({ ownerId:owner(), ...data, id: id || randomUUID() });
      });

      if (errors.length) {
        throw new BadRequestException({
          message: `${errors.length} fila(s) con errores; no se importó nada`,
          errors: errors.slice(0, 50),
        });
      }

      // Las filas cuyo id ya existe se omiten: reimportar un export no duplica.
      let imported = 0;
      const seen = new Set<string>();
      const unique = pending.filter((t) => !seen.has(t.id!) && seen.add(t.id!));
      for (let i = 0; i < unique.length; i += 500) {
        const result = await manager.createQueryBuilder()
          .insert().into(Transaction).values(unique.slice(i, i + 500))
          .orIgnore().returning('id').execute();
        imported += result.raw.length;
      }
      const summary = { dryRun, rows: records.length, imported, skipped: records.length - imported };
      if (dryRun) throw new DryRun(summary);
      return summary;
    }).catch((error) => {
      if (error instanceof DryRun) return error.summary;
      throw error;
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
        trim: true,
        skip_empty_lines: true,
      }) as Record<string, string>[];
    } catch (error) {
      throw new BadRequestException(`CSV inválido: ${(error as Error).message}`);
    }
    if (!records.length) throw new BadRequestException('El archivo no tiene filas');
    if (records.length > MAX_ROWS) throw new BadRequestException(`Máximo ${MAX_ROWS} filas por archivo`);
    return records;
  }
}

class DryRun extends Error {
  constructor(readonly summary: { dryRun: boolean; rows: number; imported: number; skipped: number }) { super(); }
}

@Controller('api/csv')
export class CsvController {
  constructor(private readonly service: CsvService) {}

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
