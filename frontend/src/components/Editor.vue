<script setup lang="ts">
import PickField from '../components/PickField.vue';
import { useEditor } from '../composables/useEditor';
import { ref, onMounted } from 'vue';
import CategoryPicker from './CategoryPicker.vue';
import { X } from '@lucide/vue';
import { Button } from './ui';
import { useFinance } from '../stores/finance';
import { types, kinds } from '../types';
import { useDrafts, type Draft } from '../stores/drafts';
import { useUi } from '../stores/ui';
import { useSettings } from '../stores/settings';
import { useAccounts } from '../stores/accounts';
import { useTransactions } from '../stores/transactions';
const drafts = useDrafts(),
  ui = useUi(),
  accounts = useAccounts(),
  settings = useSettings(),
  transactions = useTransactions();

const store = useFinance();
const { editor } = defineProps<{ editor: Draft }>();
const {
  balance,
  accountName,
  reason,
  amount,
  description,
  categoryIds,
  type,
  from,
  to,
  received,
  accountType,
  currency,
  date,
  account,
  tx,
  adjusting,
  transfer,
  pair,
  accountLabels,
  fx,
} = useEditor(editor);
const dialog = ref<HTMLDialogElement>(),
  busy = ref(false),
  error = ref('');
onMounted(() => dialog.value?.showModal());
async function save(event: Event) {
  if (busy.value) return;
  if (editor.kind === 'tx' && transfer.value && !to.value) {
    error.value = 'Selecciona una cuenta de destino distinta de la cuenta de origen.';
    return;
  }
  busy.value = true;
  error.value = '';
  const data = Object.fromEntries(new FormData(event.target as HTMLFormElement));
  if (account && !adjusting.value) delete data.balance;
  try {
    drafts.flush();
    if (editor.kind === 'account') await accounts.save(data, account?.id, true);
    else await transactions.save(data, tx?.id, true);
    if (drafts.editor !== editor) return;
    drafts.reset();
    await store.changed(editor.kind === 'account' ? 'Cuenta guardada' : 'Movimiento guardado');
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <dialog ref="dialog" aria-labelledby="editor-title" @cancel.prevent="!busy && drafts.discard()">
    <div class="flex items-center justify-between">
      <h2 id="editor-title">
        {{
          editor.kind === 'account'
            ? account
              ? 'Editar cuenta'
              : 'Nueva cuenta'
            : tx
              ? 'Editar movimiento'
              : 'Nuevo movimiento'
        }}
      </h2>
      <button aria-label="Cerrar" :disabled="busy" @click="drafts.discard()"><X /></button>
    </div>
    <p v-if="ui.notice" role="status">{{ ui.notice }}</p>
    <form v-validate class="grid gap-4 mt-4" @submit.prevent="save">
      <template v-if="editor.kind === 'account'">
        <label
          >Nombre<input name="name" v-model="accountName" maxlength="80" required autofocus
        /></label>
        <PickField label="Tipo" name="type" v-model="accountType" :options="kinds" />
        <PickField
          label="Moneda"
          name="currency"
          v-model="currency"
          :disabled="!!account"
          :options="Object.fromEntries(settings.settings!.currencies.map((c) => [c, c]))"
        />
        <label
          >{{ account ? 'Saldo actual' : 'Saldo inicial'
          }}<input
            type="number"
            step="0.01"
            :name="account ? 'balance' : 'initialBalance'"
            v-model="balance"
            :disabled="account?.archived"
            required
        /></label>
        <template v-if="account && adjusting">
          <input type="hidden" name="expectedBalance" :value="account.balance" />
          <label
            >Motivo del ajuste<input name="reason" v-model="reason" maxlength="250" required
          /></label>
          <small>Se registrará el cambio en Ajustes. No afectará a tus ingresos ni gastos.</small>
        </template>
      </template>
      <template v-else>
        <label class="text-center"
          >Monto
          <input
            class="amount"
            name="amount"
            v-model="amount"
            type="number"
            inputmode="decimal"
            step="0.01"
            :placeholder="type === 'income' ? '0.00' : '-0.00'"
            required
            autofocus
        /></label>
        <small v-if="type === 'expense'">Los gastos se registran como monto negativo.</small>
        <small v-else-if="type === 'transfer'">En transferencias, el monto de origen se registra como negativo.</small>
        <div class="grid grid-cols-2 gap-3">
          <PickField label="Tipo" name="type" v-model="type" :options="types" />
          <PickField label="Fecha" name="date" mode="date" v-model="date" />
        </div>
        <PickField label="Cuenta" name="accountId" v-model="from" :options="accountLabels" />
        <PickField
          v-if="transfer"
          label="Cuenta destino"
          name="destinationAccountId"
          v-model="to"
          :options="Object.fromEntries(Object.entries(accountLabels).filter(([id]) => id !== from))"
        />
        <label v-if="fx"
          >Monto recibido<input
            name="destinationAmount"
            v-model="received[pair]"
            type="number"
            min="0.01"
            step="0.01"
            required
        /></label>
        <CategoryPicker
          v-if="type !== 'transfer'"
          :key="type"
          :kind="type"
          v-model="categoryIds[type]"
        />
        <label>Descripción<input name="description" v-model="description" maxlength="250" /></label>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <Button type="submit" :disabled="busy">{{ busy ? 'Guardando…' : 'Guardar' }}</Button>
    </form>
  </dialog>
</template>
