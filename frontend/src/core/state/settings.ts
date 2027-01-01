import { defineStore } from 'pinia';
import { api } from '../http/api';
import { setZone } from '../../shared/types';
import type { Ledger } from '../sync/ledger';
export const useSettings = defineStore('settings', {
  state: () => ({ settings: null as Ledger['settings'] | null }),
  actions: {
    async load() {
      const settings = await api<Ledger['settings']>('/api/accounts/settings');
      this.settings = settings;
      setZone(settings.timeZone);
    },
  },
});
