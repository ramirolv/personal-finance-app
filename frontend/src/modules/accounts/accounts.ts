import { defineStore } from 'pinia';
import type { Account, Statement } from '../../shared/types';
import { api } from '../../core/http/api';
type Adjustment = { previous: string; target: string; reason: string; date: string };
export const useAccounts = defineStore('accounts', {
  state: () => ({ accounts: [] as Account[] }),
  getters: { active: (s) => s.accounts.filter((a) => !a.archived) },
  actions: {
    async load() {
      this.accounts = await api<Account[]>('/api/accounts');
    },
    save(data: object, id?: string, clearDraft = false) {
      return api('/api/accounts' + (id ? '/' + id : ''), id ? 'PATCH' : 'POST', data, clearDraft);
    },
    remove(id: string) {
      return api('/api/accounts/' + id, 'DELETE');
    },
    statement(id: string, cursor: string | null, limit: number) {
      const query = new URLSearchParams({ limit: String(limit), ...(cursor ? { cursor } : {}) });
      return api<Statement>('/api/accounts/' + id + '/statement?' + query);
    },
    adjustments(id: string) {
      return api<Adjustment[]>('/api/accounts/' + id + '/adjustments');
    },
  },
});
