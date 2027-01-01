import { defineStore } from 'pinia';
import { ref } from 'vue';
import { useAccounts } from '../../modules/accounts/accounts';
import { useCategories } from '../../modules/categories/categories';
import { useTransactions } from '../../modules/transactions/transactions';
import { useUi } from './ui';
import { useDrafts } from '../../modules/editor/drafts';
import { useSettings } from './settings';

// Coordina las actualizaciones que afectan a varias vistas.
export const useFinance = defineStore('finance', () => {
  const accounts = useAccounts(),
    categories = useCategories(),
    settings = useSettings();
  const ui = useUi(),
    drafts = useDrafts(),
    transactions = useTransactions();
  const revision = ref(0);
  let session = 0;
  async function load() {
    const current = session;
    if (!settings.settings) await settings.load();
    if (current === session) await Promise.all([accounts.load(), categories.load()]);
  }
  async function changed(
    message: string,
    undo: (() => void) | null = null,
    scope: 'all' | 'balances' = 'all',
  ) {
    ui.undo = undo;
    ui.notice = message;
    const current = session;
    try {
      if (scope === 'balances') await accounts.load();
      else await load();
    } catch {
      if (current === session) ui.notice = 'Cambio guardado. Recarga para actualizar los saldos.';
    }
    if (current === session && scope === 'all') revision.value++;
  }
  function reset() {
    session++;
    drafts.reset();
    transactions.reset();
    accounts.$reset();
    categories.$reset();
    settings.$reset();
    ui.$reset();
    revision.value = 0;
  }
  return { revision, load, changed, reset };
});
