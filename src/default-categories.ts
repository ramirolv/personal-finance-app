import type { EntityManager } from 'typeorm';

/** Las mismas que recibe el primer administrador en la migración Categories. */
const DEFAULTS = [
  ['expense', 'Vivienda', 'home', '#c05919'],
  ['expense', 'Comida', 'food', '#8356b3'],
  ['expense', 'Transporte', 'bus', '#2972bc'],
  ['expense', 'Salud', 'health', '#ce404a'],
  ['expense', 'Educación', 'book', '#177d83'],
  ['expense', 'Compras', 'bag', '#b14079'],
  ['income', 'Salario', 'pay', '#08795d'],
  ['income', 'Trabajo independiente', 'work', '#2972bc'],
  ['income', 'Regalos', 'gift', '#8356b3'],
].map(([type, name, icon, color]) => ({ type, name, icon, color }));

export function addDefaultCategories(manager: EntityManager, ownerId: string) {
  return manager.query(
    `INSERT INTO categories(owner_id,type,name,icon,color)
     SELECT $1,type,name,icon,color
     FROM jsonb_to_recordset($2::jsonb) AS d(type text,name text,icon text,color text)`,
    [ownerId, JSON.stringify(DEFAULTS)],
  );
}
