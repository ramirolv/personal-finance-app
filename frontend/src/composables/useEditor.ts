import { toRefs, computed, watch } from 'vue';
import { useAccounts } from '../stores/accounts';
import type { Draft } from '../stores/drafts';
export function useEditor(editor: Draft) {
  const accounts = useAccounts();
  const account = editor.kind === 'account' ? editor.item : undefined;
  const fields = toRefs(editor.fields);
  const { balance, type, from, to } = fields;

  const adjusting = computed(() => account && Number(balance.value) !== Number(account.balance));
  const tx = editor.kind === 'tx' ? editor.item : undefined;
  const options = computed(() =>
    accounts.accounts.filter(
      (a) => !a.archived || a.id === tx?.accountId || a.id === tx?.destinationAccountId,
    ),
  );
  // El importe recibido solo corresponde al par de cuentas elegido.
  const pair = computed(() => from.value + '/' + to.value);
  const accountLabels = computed(() =>
    Object.fromEntries(options.value.map((a) => [a.id, a.name + ' · ' + a.currency])),
  );
  watch(from, (id) => {
    if (id === to.value) to.value = '';
  });
  const transfer = computed(() => type.value === 'transfer');
  const fx = computed(
    () =>
      transfer.value &&
      !!to.value &&
      options.value.find((a) => a.id === from.value)?.currency !==
        options.value.find((a) => a.id === to.value)?.currency,
  );

  return { ...fields, account, tx, adjusting, transfer, pair, accountLabels, fx };
}
