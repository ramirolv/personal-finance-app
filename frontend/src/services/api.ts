import { useSync } from '../stores/sync';
export { ApiError } from './http';
export function api<T = void>(
  path: string,
  method = 'GET',
  payload?: object,
  clearDraft = false,
): Promise<T> {
  return useSync().api<T>(path, method, payload, clearDraft);
}
