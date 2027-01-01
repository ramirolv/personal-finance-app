import { today } from './types';

/** Rangos de fechas habituales, calculados con la fecha de hoy. */
export function periods() {
  const [y, m, d] = today().split('-').map(Number);
  const iso = (year: number, month: number, day: number) =>
    new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
  const monday = d - ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7);
  return {
    week: { from: iso(y, m - 1, monday), to: iso(y, m - 1, monday + 6) },
    month: { from: iso(y, m - 1, 1), to: iso(y, m, 0) },
    lastMonth: { from: iso(y, m - 2, 1), to: iso(y, m - 1, 0) },
    year: { from: iso(y, 0, 1), to: iso(y, 11, 31) },
    all: { from: '', to: '' },
  };
}
