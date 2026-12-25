import { reactive } from 'vue';
import { api as request, ApiError } from './http';
import { openVault, type Identity, type Copy } from './vault';
import { apply, read, type Ledger, type Resource, type Change } from './ledger';
export { ApiError };
export const local = reactive({
  active: false,
  count: 0,
  syncing: false,
  issue: '',
  conflict: false,
  stale: false,
});
type Vault = Awaited<ReturnType<typeof openVault>>;
let vault: Vault | undefined;
let generation = 0;
let retry: number | undefined;
let backoff = 5000;
function update() {
  local.active = !!vault;
  local.count = vault?.data.queue.length ?? 0;
}
export function closeVault() {
  generation++;
  clearTimeout(retry);
  vault = undefined;
  Object.assign(local, { syncing: false, issue: '', conflict: false, stale: false });
  update();
}
async function snapshot(id: string) {
  const ledger = await request<Ledger>('/api/sync');
  if (ledger?.ownerId !== id) throw new ApiError('Comprueba tu sesión.', 403);
  return ledger;
}
export async function activate(id: string, password: string, me?: Identity) {
  const start = generation;
  const initial = me ? { me, ledger: await snapshot(id), queue: [] } : undefined;
  const opened = await openVault(id, password, initial);
  if (start !== generation) throw Error('La sesión cambió.');
  vault = opened;
  update();
  if (initial) void navigator.storage?.persist?.().catch(() => false);
  return opened.data.me;
}
export async function disable() {
  if (!vault || local.count || local.syncing) throw Error('Sincroniza antes de eliminar la copia.');
  await vault.commit(null);
  closeVault();
}
async function save(v: Vault, next: Copy) {
  if (vault !== v) throw Error('Sesión cerrada.');
  await v.commit(next);
  update();
}
function schedule() {
  clearTimeout(retry);
  retry = window.setTimeout(() => void sync(), backoff);
  backoff = Math.min(backoff * 2, 120000);
}
export async function sync(discard = false) {
  const v = vault;
  if (!v || local.syncing || !navigator.onLine) return;
  local.syncing = true;
  clearTimeout(retry);
  try {
    // La cola solo se recorta al guardar la nueva copia. Los reintentos usan los mismos IDs.
    const batch = v.data.queue;
    if (!discard)
      for (const op of batch) {
        if (v !== vault) return;
        await request('/api/sync', 'POST', op);
      }
    const ledger = await snapshot(v.data.me.id);
    if (v !== vault) return;
    // Un cambio local durante la petición invalida esta instantánea.
    if (v.data.queue !== batch) {
      schedule();
      return;
    }
    await save(v, { ...v.data, ledger, queue: [] });
    if (v !== vault) return;
    Object.assign(local, { issue: '', conflict: false, stale: false });
    backoff = 5000;
    window.dispatchEvent(new Event('ledger-refresh'));
  } catch (e) {
    if (v !== vault) return;
    local.conflict = e instanceof ApiError && [400, 404, 409, 422].includes(e.status);
    local.issue =
      e instanceof ApiError ? e.message : 'No se pudo sincronizar. Se conserva la copia local.';
    local.stale = true;
    if (!local.conflict && (!(e instanceof ApiError) || e.status >= 500)) schedule();
  } finally {
    if (v === vault) local.syncing = false;
  }
}
window.addEventListener('online', () => void sync());
window.addEventListener('offline', () => {
  local.stale = true;
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && vault && !local.conflict) void sync();
});
export async function api<T = void>(path: string, method = 'GET', payload?: object): Promise<T> {
  const v = vault;
  const match = path.match(/^\/api\/(transactions|accounts|categories|dashboard)(?:[/?]|$)/);
  if (!v || !match) {
    if (v && path.startsWith('/api/csv') && local.count)
      throw Error('Sincroniza los cambios antes de importar.');
    const result = await request<T>(path, method, payload);
    if (v && path === '/api/csv/import') await sync();
    return result;
  }
  if (method === 'GET') return structuredClone(read(v.data.ledger, path)) as T;
  if (local.conflict) throw Error('Resuelve el conflicto de sincronización antes de guardar.');
  const next = structuredClone(v.data);
  const opId = crypto.randomUUID();
  const op: Change = {
    ownerId: next.me.id,
    opId,
    id: path.split('/')[3] || opId,
    resource: match[1] as Resource,
    method,
    payload: { ...payload } as Change['payload'],
  };
  const result = apply(next.ledger, op);
  next.queue.push(op);
  await save(v, next);
  void sync();
  return structuredClone(result) as T;
}
