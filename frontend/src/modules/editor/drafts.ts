import { defineStore } from 'pinia';
import { today, type Account, type Tx } from '../../shared/types';
import { useAccounts } from '../accounts/accounts';
import { useSettings } from '../../core/state/settings';
import { useSync } from '../../core/sync/sync';
import { useUi } from '../../core/state/ui';
import { ref, watch } from 'vue';

const LAST = 'finanzas-ultima-cuenta';
// Última cuenta usada en este dispositivo; si no hay, una de la moneda principal.
function usualAccount() {
  const active = useAccounts().active;
  const last = localStorage.getItem(LAST);
  const currency = useSettings().settings?.currency;
  return (
    active.find((a) => a.id === last) ??
    active.find((a) => a.currency === currency && a.type !== 'credit') ??
    active[0]
  );
}
const unsigned = (value: unknown) => String(value).replace(/^-/, '');
type Target = { kind: 'account'; item?: Account } | { kind: 'tx'; item?: Tx };
function create(target: Target) {
  const account = target.kind === 'account' ? target.item : undefined;
  const tx = target.kind === 'tx' ? target.item : undefined;
  const from = tx?.accountId ?? usualAccount()?.id ?? '';
  const to = tx?.destinationAccountId ?? '';
  return {
    ...target,
    fields: {
      balance: account?.balance ?? '0',
      accountName: account?.name ?? '',
      logoUrl: account?.logoUrl ?? '',
      reason: '',
      // Se escribe sin signo: el servidor lo pone según el tipo.
      amount: unsigned(tx?.amount ?? ''),
      description: tx?.description ?? '',
      categoryIds: {
        expense: tx?.type === 'expense' ? (tx.categoryId ?? undefined) : undefined,
        income: tx?.type === 'income' ? (tx.categoryId ?? undefined) : undefined,
      },
      type: tx?.type ?? 'expense',
      from,
      to,
      received: { [from + '/' + to]: tx?.destinationAmount ?? '' } as Record<
        string,
        string | number
      >,
      accountType: account?.type ?? 'bank',
      currency: account?.currency ?? useSettings().settings!.currency,
      date: tx?.date ?? today(),
    },
  };
}
export type Draft = ReturnType<typeof create>;
export const useDrafts = defineStore('drafts', () => {
  const editor = ref<Draft | null>(null);
  const sync = useSync();
  const ui = useUi();
  let pristine = '';
  function open(target: Target) {
    editor.value = create(target);
    pristine = JSON.stringify(editor.value.fields);
  }
  const modified = () => !!editor.value && JSON.stringify(editor.value.fields) !== pristine;
  function account(item?: Account) {
    open({ kind: 'account', item });
  }
  function movement(item?: Tx) {
    if (!item && !useAccounts().active.length) {
      account();
      ui.notice = 'Crea una cuenta para registrar movimientos.';
    } else open({ kind: 'tx', item });
  }
  function restore() {
    const saved = sync.readDraft();
    if (saved) {
      saved.fields.logoUrl ??= saved.kind === 'account' ? saved.item?.logoUrl ?? '' : '';
      saved.fields.amount = unsigned(saved.fields.amount);
      editor.value = saved;
      pristine = '';
      ui.notice = 'Borrador recuperado. Revisa los datos antes de guardar.';
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  function flush() {
    clearTimeout(timer);
    if (!dirty || !sync.local.active) return;
    dirty = false;
    void sync.writeDraft(editor.value).catch(() => {
      ui.notice = 'No se pudo guardar el borrador en este dispositivo.';
    });
  }
  watch(
    () => editor.value?.fields,
    (fields, previous) => {
      if (!fields || fields !== previous || !sync.local.active) return;
      dirty = true;
      clearTimeout(timer);
      timer = setTimeout(flush, 180);
    },
    { deep: true, flush: 'sync' },
  );
  function reset() {
    clearTimeout(timer);
    dirty = false;
    editor.value = null;
  }
  function remember(accountId: string) {
    localStorage.setItem(LAST, accountId);
  }
  function discard() {
    reset();
    if (sync.local.active) {
      dirty = true;
      flush();
    }
  }
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush();
  });
  return { editor, account, movement, restore, remember, modified, discard, reset, flush };
});
