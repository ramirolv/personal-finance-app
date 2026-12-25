import { defineStore } from 'pinia';
import { today, type Account, type Tx } from '../types';
import { useAccounts } from './accounts';
import { useSettings } from './settings';
import { useSync } from './sync';
import { useUi } from './ui';
import { ref, watch } from 'vue';

type Target = { kind: 'account'; item?: Account } | { kind: 'tx'; item?: Tx };
function create(target: Target) {
  const account = target.kind === 'account' ? target.item : undefined;
  const tx = target.kind === 'tx' ? target.item : undefined;
  const from = tx?.accountId ?? useAccounts().active[0]?.id ?? '';
  const to = tx?.destinationAccountId ?? '';
  return {
    ...target,
    fields: {
      balance: account?.balance ?? '0',
      accountName: account?.name ?? '',
      reason: '',
      amount: tx
        ? tx.type === 'income'
          ? tx.amount
          : !String(tx.amount).startsWith('-')
            ? '-' + tx.amount
            : tx.amount
        : '',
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
  function account(item?: Account) {
    editor.value = create({ kind: 'account', item });
  }
  function movement(item?: Tx) {
    if (!item && !useAccounts().active.length) {
      account();
      ui.notice = 'Crea una cuenta para registrar movimientos.';
    } else editor.value = create({ kind: 'tx', item });
  }
  function restore() {
    const saved = sync.readDraft();
    if (saved) {
      editor.value = saved;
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
  return { editor, account, movement, restore, discard, reset, flush };
});
