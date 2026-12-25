import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const digest = (s: string) => createHash('sha256').update(s).digest();

/**
 * Autenticación Basic + protección CSRF para toda la app (API y dashboard).
 * El navegador reenvía las credenciales Basic automáticamente, así que las
 * escrituras exigen un header propio que un formulario de otro sitio no puede poner.
 */
export function security(user: string, password: string) {
  const expected = digest(`${user}:${password}`);

  return (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'");
    res.setHeader('Cache-Control', 'no-store');

    if (req.path === '/health') return next();

    const [scheme, encoded] = (req.headers.authorization ?? '').split(' ');
    const given = scheme === 'Basic' && encoded ? Buffer.from(encoded, 'base64').toString('utf8') : '';
    if (!timingSafeEqual(digest(given), expected)) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Finanzas", charset="UTF-8"');
      res.status(401).json({ statusCode: 401, message: 'No autorizado' });
      return;
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.headers['x-requested-with']) {
      res.status(403).json({ statusCode: 403, message: 'Falta el header X-Requested-With' });
      return;
    }
    next();
  };
}
