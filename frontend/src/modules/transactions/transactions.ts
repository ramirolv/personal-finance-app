import { defineStore } from 'pinia';
import { reactive } from 'vue';
import { usePages } from '../../shared/composables/usePages';
import { api } from '../../core/http/api';
import type { Tx } from '../../shared/types';
export const useTransactions = defineStore('transactions', () => {
  const defaults = () => ({
    q: '', accountId: '', type: '', category: '', currency: '', from: '', to: '',
  });
  const filters = reactive(defaults());
  const { items, more, loading, error, load, cancel, ...pages } = usePages<Tx>(
    (cursor, limit) => {
      const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
      if (cursor) query.set('cursor', cursor);
      query.set('limit', String(limit));
      return api('/api/transactions?' + query);
    },
    25,
    'No se pudieron cargar los movimientos.',
  );
  const invalid = () => !!filters.from && !!filters.to && filters.from > filters.to;
  function refresh() {
    if (invalid()) {
      pages.clear();
      error.value = 'La fecha inicial no puede superar la final.';
    }
    // La espera evita una consulta por cada letra de la búsqueda.
    else pages.refresh(180);
  }
  async function update() {
    if (!invalid()) await pages.update();
  }
  function reset() {
    Object.assign(filters, defaults());
    pages.clear();
  }
  function save(data: object, id?: string, clearDraft = false) {
    return api('/api/transactions' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', data, clearDraft);
  }
  async function remove(id: string) {
    await api('/api/transactions/' + id, 'DELETE');
    pages.drop(id);
  }
  return {
    filters,
    items,
    more,
    loading,
    error,
    load,
    refresh,
    update,
    cancel,
    reset,
    save,
    remove,
  };
});
