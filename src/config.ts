import { currencies } from './money.js';
import { readFileSync } from 'node:fs';

/** Lee VAR, o el archivo indicado en VAR_FILE (Docker secrets). */
function env(name: string, fallback?: string): string {
  const file = process.env[`${name}_FILE`];
  const value = file ? readFileSync(file, 'utf8').trim() : process.env[name];
  if (value) return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`Falta la variable ${name} (o ${name}_FILE)`);
}

export function loadConfig() {
  const config = {
    port: Number(env('PORT', '3000')),
    db: {
      host: env('DB_HOST', '127.0.0.1'),
      port: Number(env('DB_PORT', '5432')),
      database: env('DB_NAME', 'finanzas'),
      username: env('DB_USER', 'finanzas'),
      password: env('DB_PASSWORD'),
    },
    currency: env('DEFAULT_CURRENCY', 'GTQ'),
  };
  if (!currencies.includes(config.currency))
    throw new Error('DEFAULT_CURRENCY no es una moneda válida');
  return config;
}

export type Config = ReturnType<typeof loadConfig>;
