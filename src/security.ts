import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const digest = (s: string) => createHash('sha256').update(s).digest();

export function security(user: string, password: string) {
  const expected = digest(`${user}:${password}`);

  // La firma funciona entre réplicas que comparten las credenciales.
  const sign = (value: string) => createHmac('sha256', expected).update('session:' + value).digest('base64url');
  const lifetime = 8 * 3600;

  return (req: Request, res: Response, next: NextFunction) => {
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
    if (path === '/auth/logout' && req.method === 'POST') {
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
      const value = Date.now() + lifetime * 1000 + '.' + randomBytes(16).toString('hex');
      res.cookie('fin_session', value + '.' + sign(value), { ...options, maxAge: lifetime * 1000 });
      res.sendStatus(204);
      return;
    }

    const cookie = req.headers.cookie?.match(/(?:^|; *)fin_session=([^;]+)/)?.[1] ?? '';
    const [expires, nonce, signature = ''] = cookie.split('.');
    const valid = Number(expires) > Date.now() &&
      timingSafeEqual(digest(signature), digest(sign(expires + '.' + nonce)));
    if (!valid && !basic) {
      res.status(401).json({ statusCode: 401, message: 'Inicia sesión para continuar' });
      return;
    }
    next();
  };
}
