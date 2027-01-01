// Workbox compara pathname + search. Nest solo compara pathname.
export const pageRoute =
  /^\/(?:(?:movimientos|archivos|cuentas(?:\/[a-zA-Z0-9_-]+)?)\/?|index\.html)?(?:\?.*)?$/;

export function legacyRoute(path: string, hash: string) {
  if ((path !== '/' && path !== '/index.html') || !hash.startsWith('#/')) return;
  const target = hash.slice(1);
  return pageRoute.test(target) ? target : undefined;
}
