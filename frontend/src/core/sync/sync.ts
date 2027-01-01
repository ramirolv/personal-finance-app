import { reconcile, type SyncResult } from './reconcile';
import { reactive } from 'vue';
import { api as request, ApiError } from '../http/http';
import { openVault, type Identity, type Copy } from './vault';
import { apply, read, type Resource, type Change } from './ledger';
import { defineStore } from 'pinia';
import type { Draft } from '../../modules/editor/drafts';
export const useSync = defineStore('sync', () => {
  const local = reactive({
    offline: !navigator.onLine,
    snapshotVersion: 0,
    active: false,
    count: 0,
    syncing: false,
    issue: '',
    conflict: '',
    stale: false,
  });
  type Vault = Awaited<ReturnType<typeof openVault>>;
  let vault: Vault | undefined;
  let generation = 0;
  let retry: number | undefined;
  let backoff = 5000;
  function update() {
    local.active = !!vault;
    local.count = vault?.data.queue.filter((op) => !op.skipped).length ?? 0;
  }
  function closeVault() {
    generation++;
    clearTimeout(retry);
    vault = undefined;
    Object.assign(local, { syncing: false, issue: '', conflict: '', stale: false });
    update();
  }
  async function snapshot(id: string, cursor?: string) {
    const ledger = await request<SyncResult>(
      cursor ? '/api/sync?since=' + encodeURIComponent(cursor) : '/api/sync',
    );
    if (ledger?.ownerId !== id) throw new ApiError('Comprueba tu sesión.', 403);
    return ledger;
  }
  async function activate(id: string, password: string, me?: Identity) {
    const start = generation;
    const initial = me ? { me: { ...me }, ledger: await snapshot(id), queue: [] } : undefined;
    const opened = await openVault(id, password, initial);
    if (start !== generation) throw Error('La sesión cambió.');
    vault = opened;
    update();
    if (initial) local.snapshotVersion++;
    if (initial) void navigator.storage?.persist?.().catch(() => false);
    return opened.data.me;
  }
  async function disable() {
    if (!vault || vault.data.queue.length || local.syncing)
      throw Error('Sincroniza antes de eliminar la copia.');
    await vault.commit(null);
    closeVault();
  }
  async function save(v: Vault, next: Copy, clearDraft = false) {
    if (vault !== v) throw Error('Sesión cerrada.');
    await v.commit(next, clearDraft);
    update();
  }
  function schedule() {
    clearTimeout(retry);
    retry = window.setTimeout(() => void sync(), backoff);
    backoff = Math.min(backoff * 2, 120000);
  }
  async function sync(discard = false, localDelete?: Change) {
    const v = vault;
    if (!v || local.syncing || !navigator.onLine) return;
    let current: Change | undefined;
    local.syncing = true;
    clearTimeout(retry);
    try {
      // Los reintentos usan los mismos IDs hasta guardar la confirmación en la copia.
      if (discard && local.conflict) {
        const queue = v.data.queue.map((op) =>
          op.opId === local.conflict ? { ...op, skipped: true } : op,
        );
        await save(v, { ...v.data, queue });
        local.conflict = '';
      }
      const batch = v.data.queue;
      for (const op of batch) {
        if (v !== vault) return;
        if (op.skipped) continue;
        current = op;
        await request('/api/sync', 'POST', op);
        current = undefined;
      }
      if (v !== vault) return;
      if (v.data.queue !== batch) return schedule();
      // Descartar una operación requiere recuperar incluso filas sin cambios remotos.
      const previous = v.data.ledger;
      const response = await snapshot(
        v.data.me.id,
        batch.some((op) => op.skipped) ? undefined : previous.cursor,
      );
      if (v !== vault) return;
      // Un cambio local durante la petición invalida esta instantánea.
      if (v.data.queue !== batch) {
        schedule();
        return;
      }
      const diff = response.changed;
      const unchanged =
        diff &&
        previous.cursor === response.cursor &&
        JSON.stringify(previous.settings) === JSON.stringify(response.settings);
      const deletedLocally =
        localDelete &&
        diff &&
        batch.length === 1 &&
        diff.transactions.length === 1 &&
        diff.transactions[0] === localDelete.id &&
        !response.transactions.length &&
        !diff.categories.length &&
        !diff.accounts.length &&
        !diff.adjustments.length;
      if (!unchanged || batch.length) {
        const ledger = reconcile(previous, response, batch);
        await save(v, { ...v.data, ledger, queue: [] });
      }
      if (v !== vault) return;
      Object.assign(local, { issue: '', conflict: '', stale: false });
      backoff = 5000;
      if (!deletedLocally && (!unchanged || batch.length || discard)) local.snapshotVersion++;
    } catch (e) {
      if (v !== vault) return;
      local.conflict =
        current && e instanceof ApiError && [400, 404, 409, 422].includes(e.status)
          ? current.opId
          : '';
      local.issue =
        e instanceof ApiError ? e.message : 'No se pudo sincronizar. Se conserva la copia local.';
      if (current && local.conflict) {
        const item = { ...current.before, ...current.payload } as Record<string, string>;
        const label = { transactions: 'Movimiento', accounts: 'Cuenta', categories: 'Categoría' }[
          current.resource
        ];
        const action =
          current.method === 'DELETE' ? 'eliminar' : current.method === 'POST' ? 'crear' : 'editar';
        local.issue = [
          label,
          action,
          item.name,
          item.date,
          item.amount,
          item.description,
          local.issue,
        ]
          .filter(Boolean)
          .join(' · ');
      }
      local.stale = true;
      if (!local.conflict && (!(e instanceof ApiError) || e.status >= 500)) schedule();
    } finally {
      if (v === vault) local.syncing = false;
    }
  }
  window.addEventListener('online', () => {
    local.offline = false;
    void sync();
  });
  window.addEventListener('offline', () => {
    local.offline = true;
    if (vault) local.stale = true;
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && vault && !local.conflict) void sync();
  });
  async function api<T = void>(
    path: string,
    method = 'GET',
    payload?: object,
    clearDraft = false,
  ): Promise<T> {
    const v = vault;
    const match = path.match(/^\/api\/(transactions|accounts|categories|dashboard)(?:[/?]|$)/);
    if (!v || !match) {
      if (v && path.startsWith('/api/csv') && method !== 'GET' && local.count)
        throw Error('Sincroniza los cambios pendientes antes de continuar.');
      const epoch = generation;
      const result = await request<T>(path, method, payload);
      if (epoch !== generation) throw Error('La sesión cambió.');
      if (v && /^\/api\/csv\/import(s\/|$)/.test(path)) await sync();
      return result;
    }
    if (method === 'GET') return structuredClone(read(v.data.ledger, path)) as T;
    if (local.conflict || v.data.queue.some((op) => op.skipped))
      throw Error('Resuelve el conflicto de sincronización antes de guardar.');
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
    await save(v, next, clearDraft);
    void sync(false, op.resource === 'transactions' && method === 'DELETE' ? op : undefined);
    return structuredClone(result) as T;
  }

  function readDraft() {
    return vault?.readDraft();
  }
  async function writeDraft(draft: Draft | null) {
    await vault?.writeDraft(draft);
  }
  return { local, activate, disable, closeVault, sync, api, readDraft, writeDraft };
});
