import { setZone } from '../types';
type Settings = { currency: string; currencies: string[]; timeZone: string };
import { defineStore } from 'pinia';
import { api } from '../services/api';
import type { Account, Tx, Category } from '../types';
type Editor = { kind: 'account'; item?: Account } | { kind: 'tx'; item?: Tx };
export const useFinance = defineStore('finance', {
  state: () => ({
    settings: null as Settings | null,
    accounts: [] as Account[],
    editor: null as Editor | null,
    revision: 0,
    notice: '',
    categories: [] as Category[],
  }),
  getters: { active: (s) => s.accounts.filter((a) => !a.archived) },
  actions: {
    async load() {
      if (!this.settings) {
        this.settings = await api<Settings>('/api/accounts/settings');
        setZone(this.settings.timeZone);
      }
      [this.accounts, this.categories] = await Promise.all([
        api<Account[]>('/api/accounts'),
        api<Category[]>('/api/categories'),
      ]);
    },
    movement(item?: Tx) {
      this.editor = item || this.active.length ? { kind: 'tx', item } : { kind: 'account' };
      if (!item && !this.active.length) this.notice = 'Crea una cuenta para registrar movimientos.';
    },
    async changed(message: string) {
      this.editor = null;
      this.notice = message;
      this.revision++;
      try {
        await this.load();
      } catch {
        this.notice = 'Cambio guardado. Recarga para actualizar los saldos.';
      }
    },
  },
});
