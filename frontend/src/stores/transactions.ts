import { defineStore } from 'pinia';
import { ref, reactive } from 'vue';
import { api } from '../services/api';
import type { Tx } from '../types';
export const useTransactions = defineStore('transactions', () => {
  const defaults = () => ({ q: '', accountId: '', type: '', from: '', to: '' });
  const filters = reactive(defaults());
  const items = ref<Tx[]>([]),
    more = ref(false),
    loading = ref(false),
    error = ref('');
  let generation = 0,
    cursor: string | null = null;
  async function load() {
    if (loading.value) return;
    const current = generation;
    error.value = '';
    loading.value = true;
    const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
    if (cursor) query.set('cursor', cursor);
    query.set('limit', '25');
    try {
      const result = await api<{ items: Tx[]; nextCursor: string | null }>(
        '/api/transactions?' + query,
      );
      if (current !== generation) return;
      const ids = new Set(items.value.map((t) => t.id));
      items.value.push(...result.items.filter((t) => !ids.has(t.id)));
      cursor = result.nextCursor;
      more.value = !!cursor;
    } catch {
      if (current === generation) error.value = 'No se pudieron cargar los movimientos.';
    } finally {
      if (current === generation) loading.value = false;
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  function cancel() {
    generation++;
    clearTimeout(timer);
    loading.value = false;
  }
  function refresh() {
    cancel();
    cursor = null;
    items.value = [];
    more.value = false;
    loading.value = true;
    error.value = '';
    if (filters.from && filters.to && filters.from > filters.to) {
      error.value = 'La fecha inicial no puede superar la final.';
      loading.value = false;
      return;
    }
    timer = setTimeout(() => {
      loading.value = false;
      void load();
    }, 180);
  }
  function reset() {
    cancel();
    Object.assign(filters, defaults());
    cursor = null;
    items.value = [];
    more.value = false;
    error.value = '';
  }
  function save(data: object, id?: string, clearDraft = false) {
    return api('/api/transactions' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', data, clearDraft);
  }
  function remove(id: string) {
    return api('/api/transactions/' + id, 'DELETE');
  }
  return { filters, items, more, loading, error, load, refresh, cancel, reset, save, remove };
});
