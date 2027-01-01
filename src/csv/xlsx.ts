import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Parser } from 'saxen';

/** Solo lo que necesita la plantilla: leer valores de una hoja y escribir listas desplegables. */
export const SHEET = 'Movimientos';
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_UNZIPPED = 60 * 1024 * 1024;
const TEMPLATE_ROWS = 2001;

export const isZip = (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4]));
/** Formato .xls antiguo o libro protegido con contraseña. */
export const isOldExcel = (b: Buffer) =>
  b.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]));

// ---------------------------------------------------------------------------- Lectura

interface Handlers {
  open?: (name: string, attrs: Record<string, string>) => void;
  close?: (name: string) => void;
  text?: (value: string) => void;
}
function walk(xml: string, h: Handlers) {
  const local = (name: string) => name.slice(name.indexOf(':') + 1);
  let failure: Error | undefined;
  new Parser()
    .on('openTag', (name, attrs, decode) => {
      if (!h.open) return;
      const plain = Object.entries(attrs()).map(([k, v]) => [k, decode(v)]);
      h.open(local(name), Object.fromEntries(plain));
    })
    .on('closeTag', (name) => h.close?.(local(name)))
    .on('text', (value, decode) => h.text?.(decode(value)))
    .on('cdata', (value) => h.text?.(value))
    .on('error', (error) => (failure ??= error))
    .parse(xml);
  if (failure) throw failure;
}

/** Une los fragmentos <t> de cada elemento; ignora las guías fonéticas <rPh>. */
function sharedStrings(xml: string) {
  const list: string[] = [];
  let value = '';
  let reading = false;
  let phonetic = false;
  walk(xml, {
    open(name) {
      if (name === 'si') value = '';
      else if (name === 'rPh') phonetic = true;
      else if (name === 't') reading = !phonetic;
    },
    text(text) {
      if (reading) value += text;
    },
    close(name) {
      if (name === 't') reading = false;
      else if (name === 'rPh') phonetic = false;
      else if (name === 'si') list.push(value);
    },
  });
  return list;
}

function columnIndex(ref: string) {
  let n = 0;
  for (const letter of /^[A-Z]+/.exec(ref)?.[0] ?? '') n = n * 26 + letter.charCodeAt(0) - 64;
  return n - 1;
}

export interface Cell {
  text: string;
  number: boolean;
}
export interface Sheet {
  rows: { line: number; cells: Map<number, Cell> }[];
  /** Días que separan el calendario del libro del habitual de Excel. */
  dayOffset: number;
}

/** Lee la hoja «Movimientos» o, si no existe, la primera. Ignora filas sin datos. */
export function readSheet(buffer: Buffer): Sheet {
  let size = 0;
  const files = unzipSync(buffer, {
    filter(file) {
      if (
        !/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(
          file.name,
        )
      )
        return false;
      size += file.originalSize;
      if (size > MAX_UNZIPPED) throw new Error('El libro es demasiado grande');
      return true;
    },
  });
  const read = (name: string) => {
    const key = Object.keys(files).find((k) => k.toLowerCase() === name.toLowerCase());
    return key ? strFromU8(files[key]) : undefined;
  };
  const workbook = read('xl/workbook.xml');
  const relations = read('xl/_rels/workbook.xml.rels');
  if (!workbook || !relations) throw new Error('No es un libro de Excel');

  const sheets: { name: string; id: string }[] = [];
  let dayOffset = 0;
  walk(workbook, {
    open(name, a) {
      if (name === 'sheet') {
        const id = Object.keys(a).find((k) => k.endsWith(':id'));
        sheets.push({ name: a.name, id: id ? a[id] : '' });
      }
      if (name === 'workbookPr' && /^(1|true)$/.test(a.date1904 ?? '')) dayOffset = 1462;
    },
  });
  const chosen =
    sheets.find((s) => s.name.trim().toLowerCase() === SHEET.toLowerCase()) ?? sheets[0];
  let target = '';
  walk(relations, {
    open(name, a) {
      if (name === 'Relationship' && a.Id === chosen?.id) target = a.Target;
    },
  });
  const xml = read(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
  if (!xml) throw new Error('El libro no tiene hojas');
  const strings = sharedStrings(read('xl/sharedStrings.xml') ?? '<sst/>');

  const rows: Sheet['rows'] = [];
  let line = 0;
  let column = -1;
  let cells = new Map<number, Cell>();
  let type = '';
  let value = '';
  let reading = false;
  walk(xml, {
    open(name, a) {
      if (name === 'row') {
        line = a.r ? Number(a.r) : line + 1;
        column = -1;
        cells = new Map();
      } else if (name === 'c') {
        column = a.r ? columnIndex(a.r) : column + 1;
        type = a.t ?? 'n';
        value = '';
      } else if (name === 'v' || name === 't') reading = true;
    },
    text(text) {
      if (reading) value += text;
    },
    close(name) {
      if (name === 'v' || name === 't') reading = false;
      else if (name === 'c' && value !== '') {
        const text = (type === 's' ? (strings[Number(value)] ?? '') : value).trim();
        if (text) cells.set(column, { text, number: type === 'n' });
      } else if (name === 'row' && cells.size) rows.push({ line, cells });
    },
  });
  return { rows, dayOffset };
}

/** 46381 -> "2026-12-25" */
export function serialDate(serial: number, dayOffset = 0) {
  const date = new Date(Date.UTC(1899, 11, 30) + (Math.floor(serial) + dayOffset) * 86_400_000);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------- Escritura

const escape = (value: string) =>
  value
    // Excel rechaza el libro entero si contiene caracteres de control.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';

// Índices de cellXfs en styles.xml
const STYLE = {
  text: 0,
  required: 1,
  optional: 2,
  date: 3,
  money: 4,
  title: 5,
  wrap: 6,
};
const styles = `${HEAD}<styleSheet xmlns="${MAIN}">
<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="3"><font><sz val="12"/><name val="Calibri"/></font><font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="12"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF075E55"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF53696C"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

type Value = { v: string | number; s?: number } | null;
const letter = (i: number) => String.fromCharCode(65 + i);
function sheetXml(o: {
  rows: Value[][];
  columns: { width: number; style?: number }[];
  frozen?: boolean;
  extra?: string;
}) {
  const cols = o.columns
    .map(
      (c, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${c.width}" style="${c.style ?? 0}" customWidth="1"/>`,
    )
    .join('');
  const rows = o.rows
    .map((row, r) => {
      const cells = row.map((cell, c) => {
        if (!cell) return '';
        const at = `r="${letter(c)}${r + 1}" s="${cell.s ?? 0}"`;
        return typeof cell.v === 'number'
          ? `<c ${at}><v>${cell.v}</v></c>`
          : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${escape(cell.v)}</t></is></c>`;
      });
      return `<row r="${r + 1}">${cells.join('')}</row>`;
    })
    .join('');
  const view = o.frozen
    ? '<sheetView workbookViewId="0" tabSelected="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView>'
    : '<sheetView workbookViewId="0"/>';
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews>${view}</sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${cols}</cols><sheetData>${rows}</sheetData>${o.extra ?? ''}</worksheet>`;
}

/** Los límites son de Excel: 32 caracteres el título y 255 el mensaje. */
function rule(
  column: string,
  type: string,
  formulas: string[],
  o: { prompt: string; error: string; operator?: string; soft?: boolean },
) {
  return (
    `<dataValidation type="${type}"${o.soft ? ' errorStyle="warning"' : ''}` +
    `${o.operator ? ` operator="${o.operator}"` : ''} allowBlank="1" showInputMessage="1" showErrorMessage="1"` +
    ` errorTitle="Revisa este dato" error="${escape(o.error)}" prompt="${escape(o.prompt)}" sqref="${column}2:${column}${TEMPLATE_ROWS}">` +
    formulas.map((f, i) => `<formula${i + 1}>${escape(f)}</formula${i + 1}>`).join('') +
    '</dataValidation>'
  );
}

export interface TemplateData {
  accounts: { name: string; currency: string }[];
  expense: string[];
  income: string[];
}
export function buildTemplate({ accounts, expense, income }: TemplateData): Buffer {
  const text = (v: string, s?: number): Value => ({ v, s });
  const need = (v: string) => text(v, STYLE.required);
  const maybe = (v: string) => text(v, STYLE.optional);
  const header = [
    need('Fecha'),
    need('Tipo'),
    need('Cuenta'),
    maybe('Cuenta destino'),
    need('Monto'),
    maybe('Monto destino'),
    maybe('Categoría'),
    maybe('Descripción'),
  ];
  const columns = [
    { width: 14, style: STYLE.date },
    { width: 16 },
    { width: 24 },
    { width: 24 },
    { width: 14, style: STYLE.money },
    { width: 16, style: STYLE.money },
    { width: 24 },
    { width: 36 },
  ];
  const day = (iso: string) => Date.parse(iso) / 86_400_000 + 25_569;
  const example = (
    d: string,
    t: string,
    a: string,
    to: string,
    n: number,
    got: number | null,
    c: string,
    about: string,
  ): Value[] => [
    { v: day(d), s: STYLE.date },
    text(t),
    text(a),
    to ? text(to) : null,
    { v: n, s: STYLE.money },
    got ? { v: got, s: STYLE.money } : null,
    c ? text(c) : null,
    text(about),
  ];

  const rules = [
    rule('A', 'date', [String(day('1900-03-01')), String(day('2199-12-31'))], {
      operator: 'between',
      prompt: 'Escribe la fecha, por ejemplo 25/12/2026.',
      error: 'Escribe una fecha válida.',
    }),
    rule('B', 'list', ['"gasto,ingreso,transferencia"'], {
      prompt: 'Elige de la lista.',
      error: 'Elige gasto, ingreso o transferencia.',
    }),
    rule('C', 'list', ['cuentas'], {
      prompt: 'Elige la cuenta. En una transferencia, es de donde sale el dinero.',
      error: 'Elige una de tus cuentas de la lista.',
    }),
    rule('D', 'list', ['cuentas'], {
      prompt: 'Solo para transferencias: a dónde llega el dinero.',
      error: 'Elige una de tus cuentas de la lista.',
    }),
    rule('E', 'decimal', ['0'], {
      operator: 'notEqual',
      prompt: 'Se usa el valor absoluto redondeado a dos decimales. El tipo determina el signo.',
      error: 'Escribe un número distinto de cero.',
    }),
    rule('F', 'decimal', ['0'], {
      operator: 'notEqual',
      prompt: 'Solo si las dos cuentas tienen monedas distintas: cuánto llegó.',
      error: 'Escribe un número distinto de cero.',
    }),
    rule('G', 'list', ['IF($B2="ingreso",categorias_ingreso,categorias_gasto)'], {
      soft: true,
      prompt: 'Opcional. Elige primero el tipo para ver sus categorías.',
      error: 'Esa categoría no está en tu lista. Si continúas, se creará al importar.',
    }),
    rule('H', 'textLength', ['250'], {
      operator: 'lessThanOrEqual',
      prompt: 'Opcional.',
      error: 'Usa como máximo 250 caracteres.',
    }),
  ];
  const main = sheetXml({
    rows: [header],
    columns,
    frozen: true,
    extra: `<dataValidations count="${rules.length}">${rules.join('')}</dataValidations>`,
  });
  const examples = sheetXml({
    columns,
    rows: [
      [
        text(
          'Ejemplos. Esta hoja no se importa: escribe tus movimientos en la hoja Movimientos.',
          STYLE.title,
        ),
      ],
      [],
      header,
      example('2026-12-01', 'ingreso', 'Banco', '', 8500, null, 'Salario', 'Sueldo de diciembre'),
      example('2026-12-02', 'gasto', 'Efectivo', '', 45.5, null, 'Comida', 'Almuerzo'),
      example(
        '2026-12-03',
        'transferencia',
        'Banco',
        'Efectivo',
        500,
        null,
        '',
        'Retiro del cajero',
      ),
      example(
        '2026-12-04',
        'transferencia',
        'Banco',
        'Ahorro en dólares',
        780,
        100,
        '',
        'Monedas distintas: salen Q780 y llegan $100',
      ),
      [],
      [text('Los encabezados verdes son obligatorios y los grises, opcionales.')],
    ],
  });
  const length = Math.max(accounts.length, expense.length, income.length);
  const lists = sheetXml({
    columns: [{ width: 28 }, { width: 12 }, { width: 28 }, { width: 28 }],
    rows: [
      ['Cuentas', 'Moneda', 'Categorías de gasto', 'Categorías de ingreso'].map((v) =>
        text(v, STYLE.title),
      ),
      ...Array.from({ length }, (_, i): Value[] => [
        accounts[i] ? text(accounts[i].name) : null,
        accounts[i] ? text(accounts[i].currency) : null,
        expense[i] ? text(expense[i]) : null,
        income[i] ? text(income[i]) : null,
      ]),
    ],
  });
  const names = [SHEET, 'Ejemplos', 'Listas'];
  const range = (column: string, n: number) =>
    `Listas!$${column}$2:$${column}$${Math.max(2, n + 1)}`;
  const workbook = `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${names
    .map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join(
      '',
    )}</sheets><definedNames><definedName name="categorias_gasto">${range('C', expense.length)}</definedName><definedName name="categorias_ingreso">${range('D', income.length)}</definedName><definedName name="cuentas">${range('A', accounts.length)}</definedName></definedNames></workbook>`;
  const relationships = `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${names
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('')}<Relationship Id="rId4" Type="${REL}/styles" Target="styles.xml"/></Relationships>`;
  const content = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return Buffer.from(
    zipSync({
      '[Content_Types].xml': strToU8(
        `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${content}.sheet.main+xml"/>${names
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${content}.worksheet+xml"/>`,
          )
          .join(
            '',
          )}<Override PartName="/xl/styles.xml" ContentType="${content}.styles+xml"/></Types>`,
      ),
      '_rels/.rels': strToU8(
        `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
      'xl/workbook.xml': strToU8(workbook),
      'xl/_rels/workbook.xml.rels': strToU8(relationships),
      'xl/styles.xml': strToU8(styles),
      'xl/worksheets/sheet1.xml': strToU8(main),
      'xl/worksheets/sheet2.xml': strToU8(examples),
      'xl/worksheets/sheet3.xml': strToU8(lists),
    }),
  );
}
