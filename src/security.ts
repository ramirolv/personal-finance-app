import type { DataSource } from 'typeorm';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const digest = (s: string) => createHash('sha256').update(s).digest();

export function security(user: string, password: string, db: DataSource) {
  const expected = digest(`${user}:${password}`);

  // La firma funciona entre réplicas que comparten las credenciales.
  const sessionHash = (value: string) => createHmac('sha256', expected).update('session:' + value).digest('base64url');
  const lifetime = 8 * 3600;

  return async (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'");
    res.setHeader('Cache-Control', 'no-store');

    const path = req.path;
    const read = ['GET', 'HEAD'].includes(req.method);
    if (read && (['/', '/index.html', '/styles.css', '/app.js', '/manifest.webmanifest',
      '/service-worker.js', '/offline.html', '/health'].includes(path) ||
      /^\/icons\/[a-z0-9.-]+$/.test(path))) return next();

    if (!read && !req.headers['x-requested-with']) {
      res.status(403).json({ message: 'Falta el header X-Requested-With' });
      return;
    }
    const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const options = { httpOnly: true, sameSite: 'strict' as const, secure, path: '/' };
    const token = req.headers.cookie?.match(/(?:^|; *)fin_session=([^;]+)/)?.[1];
    if (path === '/auth/logout' && req.method === 'POST') {
      if (token) await db.query('DELETE FROM web_sessions WHERE token_hash = $1', [sessionHash(token)]);
      res.clearCookie('fin_session', options).sendStatus(204);
      return;
    }

    const [scheme, encoded] = (req.headers.authorization ?? '').split(' ');
    const given = scheme === 'Basic' && encoded ? Buffer.from(encoded, 'base64').toString('utf8') : '';
    const basic = timingSafeEqual(digest(given), expected);
    if (path === '/auth/login' && req.method === 'POST') {
      if (!basic) {
        res.status(401).json({ message: 'Usuario o contraseña incorrectos' });
        return;
      }
      const fresh = randomBytes(32).toString('base64url');
      await db.query('DELETE FROM web_sessions WHERE expires_at <= now() OR token_hash = $1',
        [token ? sessionHash(token) : null]);
      await db.query("INSERT INTO web_sessions VALUES ($1, now() + $2 * interval '1 second')",
        [sessionHash(fresh), lifetime]);
      res.cookie('fin_session', fresh, { ...options, maxAge: lifetime * 1000 });
      res.sendStatus(204);
      return;
    }

    // El navegador puede reenviar credenciales Basic de una versión anterior.
    const externalBasic = basic && !req.headers['sec-fetch-mode'] &&
      !req.headers['x-web-session'] && path.startsWith('/api/');
    const valid = token && (await db.query(
      'SELECT 1 FROM web_sessions WHERE token_hash = $1 AND expires_at > now()', [sessionHash(token)],
    )).length > 0;
    if (!valid && !externalBasic) {
      res.status(401).json({ statusCode: 401, message: 'Inicia sesión para continuar' });
      return;
    }
    next();
  };
}
