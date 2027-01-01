import { pageRoute } from './shared/routes.js';
import type { DataSource } from 'typeorm';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ServiceUnavailableException } from '@nestjs/common';
import { context } from './identity.js';

let active = 0;
async function derive(password: string, salt: string) {
  if (active >= 2) throw new ServiceUnavailableException('Vuelve a intentarlo en unos segundos');
  active++;
  try {
    return await new Promise<Buffer>((resolve, reject) =>
      scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 67108864 }, (err, key) =>
        err ? reject(err) : resolve(key),
      ),
    );
  } finally {
    active--;
  }
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return ['s1', salt, (await derive(password, salt)).toString('hex')].join(':');
}
export async function verify(password: string, stored?: string) {
  const [version, salt, key] = (stored || 's1:00000000000000000000000000000000:').split(':');
  const result = await derive(password, salt);
  return !!stored && version === 's1' && timingSafeEqual(result, Buffer.from(key, 'hex'));
}
export const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const secure = process.env.NODE_ENV === 'production';
export const cookie = secure ? '__Host-fin_session' : 'fin_session';
export const options = { httpOnly: true, sameSite: 'strict' as const, secure, path: '/' };
export function token(req: Request) {
  const part = req.headers.cookie?.split(/; */).find((x) => x.startsWith(cookie + '='));
  return part ? digest(part.slice(cookie.length + 1)) : '';
}

export async function needsSetup(db: DataSource) {
  const [row] = await db.query('SELECT NOT EXISTS(SELECT FROM app_users) AS pending');
  return row.pending as boolean;
}
export async function prepareSetup(db: DataSource) {
  if (!secure || !(await needsSetup(db))) return;
  const code = randomBytes(16).toString('hex');
  await db.query('DELETE FROM setup_codes WHERE expires_at<=now()');
  await db.query("INSERT INTO setup_codes VALUES ($1,now()+interval '1 hour')", [digest(code)]);
  console.info('Código de activación inicial (válido una hora): ' + code);
}
export function security(db: DataSource) {
  return async (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' https:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
    );
    res.setHeader('Cache-Control', 'no-store');
    const path = req.path;
    const read = ['GET', 'HEAD'].includes(req.method);
    if (read && pageRoute.test(path)) {
      req.url = '/index.html';
      return next();
    }
    if (
      read &&
      ([
        '/registerSW.js',
        '/manifest.webmanifest',
        '/service-worker.js',
        '/health',
      ].includes(path) ||
        /^\/(icons|assets)\/[a-zA-Z0-9_.-]+$/.test(path))
    )
      return next();
    if (
      !read &&
      (!req.headers['x-requested-with'] || req.headers['sec-fetch-site'] === 'cross-site')
    ) {
      res.status(403).json({ message: 'Solicitud no permitida' });
      return;
    }
    if (path === '/auth/setup' && ['GET', 'POST'].includes(req.method)) return next();
    if (req.method === 'POST' && path === '/auth/login') return next();
    const hash = token(req);
    if (req.method === 'POST' && path === '/auth/logout') {
      if (hash) await db.query('DELETE FROM web_sessions WHERE token_hash=$1', [hash]);
      res.clearCookie(cookie, options).sendStatus(204);
      return;
    }
    const [user] = hash
      ? await db.query(
          `WITH valid AS (
 UPDATE web_sessions s SET last_seen=now() FROM app_users u
 WHERE s.user_id=u.id AND u.enabled AND s.token_hash=$1 AND s.expires_at>now()
 AND s.last_seen>now()-interval '30 minutes' RETURNING u.id,u.username,u.role)
 SELECT * FROM valid`,
          [hash],
        )
      : [];
    if (!user) {
      res.status(401).json({ message: 'Inicia sesión para continuar' });
      return;
    }
    context.run(user, () => next());
  };
}
