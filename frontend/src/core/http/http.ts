export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly rows: { row: number; errors: string[] }[] = [],
  ) {
    super(message);
  }
}
export async function api<T = void>(path: string, method = 'GET', payload?: object): Promise<T> {
  const headers: Record<string, string> = { 'X-Requested-With': 'fetch', 'X-Web-Session': '1' };

  if (payload && !(payload instanceof FormData)) headers['Content-Type'] = 'application/json';
  const response = await fetch(path, {
    method,
    signal:
      path.startsWith('/api/sync') || path === '/auth/me'
        ? AbortSignal.timeout(path === '/auth/me' ? 8000 : 30000)
        : undefined,
    headers,
    body: payload instanceof FormData ? payload : JSON.stringify(payload),
    cache: 'no-store',
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/'))
      window.dispatchEvent(new Event('expired'));
    throw new ApiError(
      [data?.message || 'No se pudo completar la operación'].flat().join('. '),
      response.status,
      data?.errors,
    );
  }
  return data;
}
