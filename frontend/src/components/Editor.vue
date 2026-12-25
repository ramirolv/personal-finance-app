<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { X } from '@lucide/vue';
import { Button } from './ui';
import { useFinance } from '../stores/finance';
import { types, kinds, today } from '../types';
import { api } from '../services/api';
const store = useFinance();
const { editor } = defineProps<{ editor: NonNullable<typeof store.editor> }>();
const account = editor.kind === 'account' ? editor.item : undefined;
const tx = editor.kind === 'tx' ? editor.item : undefined;
const dialog = ref<HTMLDialogElement>(),
  busy = ref(false),
  error = ref('');
const options = store.accounts.filter(
  (a) => !a.archived || a.id === tx?.accountId || a.id === tx?.destinationAccountId,
);
const type = ref(tx?.type ?? 'expense'),
  from = ref(tx?.accountId ?? options[0]?.id),
  to = ref(tx?.destinationAccountId ?? '');
const transfer = computed(() => type.value === 'transfer');
const fx = computed(
  () =>
    transfer.value &&
    !!to.value &&
    options.find((a) => a.id === from.value)?.currency !==
      options.find((a) => a.id === to.value)?.currency,
);
onMounted(() => dialog.value?.showModal());
async function save(event: Event) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  const data = Object.fromEntries(new FormData(event.target as HTMLFormElement));
  try {
    if (editor.kind === 'account')
      await api(
        '/api/accounts' + (account ? '/' + account.id : ''),
        account ? 'PATCH' : 'POST',
        data,
      );
    else await api('/api/transactions' + (tx ? '/' + tx.id : ''), tx ? 'PUT' : 'POST', data);
    await store.changed(editor.kind === 'account' ? 'Cuenta guardada' : 'Movimiento guardado');
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    aria-labelledby="editor-title"
    @cancel.prevent="!busy && (store.editor = null)"
  >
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
      <button aria-label="Cerrar" :disabled="busy" @click="store.editor = null"><X /></button>
    </div>
    <p v-if="store.notice" role="status">{{ store.notice }}</p>
    <form class="grid gap-4 mt-4" @submit.prevent="save">
      <template v-if="editor.kind === 'account'">
        <label
          >Nombre<input name="name" :value="account?.name" maxlength="80" required autofocus
        /></label>
        <label
          >Tipo<select name="type" :value="account?.type ?? 'bank'">
            <option v-for="(label, key) in kinds" :value="key" :key="key">{{ label }}</option>
          </select></label
        >
        <label
          >Moneda<input
            name="currency"
            :value="account?.currency ?? 'GTQ'"
            :disabled="!!account"
            pattern="[A-Z]{3}"
            maxlength="3"
            required
        /></label>
        <label
          >Saldo inicial<input
            type="number"
            step="0.01"
            name="initialBalance"
            :value="account?.initialBalance ?? '0'"
            required
        /></label>
      </template>
      <template v-else>
        <label class="text-center"
          >Monto<input
            class="amount"
            name="amount"
            :value="tx?.amount"
            type="number"
            inputmode="decimal"
            min="0.01"
            step="0.01"
            placeholder="0.00"
            required
            autofocus
        /></label>
        <div class="grid grid-cols-2 gap-3">
          <label
            >Tipo<select name="type" v-model="type">
              <option v-for="(label, key) in types" :value="key" :key="key">{{ label }}</option>
            </select></label
          >
          <label
            >Fecha<input type="date" name="date" :value="tx?.date ?? today()" required
          /></label>
        </div>
        <label
          >Cuenta<select name="accountId" v-model="from" required>
            <option v-for="a in options" :key="a.id" :value="a.id">
              {{ a.name }} · {{ a.currency }}
            </option>
          </select></label
        >
        <label v-if="transfer"
          >Cuenta destino<select name="destinationAccountId" v-model="to" required>
            <option disabled value="">Selecciona una cuenta</option>
            <option v-for="a in options" :key="a.id" :disabled="a.id === from" :value="a.id">
              {{ a.name }} · {{ a.currency }}
            </option>
          </select></label
        >
        <label v-if="fx"
          >Monto recibido<input
            name="destinationAmount"
            :value="tx?.destinationAmount"
            type="number"
            min="0.01"
            step="0.01"
            required
        /></label>
        <label
          >Categoría<input
            name="category"
            :value="tx?.category ?? ''"
            maxlength="60"
            list="categories"
        /></label>
        <datalist id="categories">
          <option v-for="c in store.categories" :key="c" :value="c" />
        </datalist>
        <label
          >Descripción<input name="description" :value="tx?.description ?? ''" maxlength="250"
        /></label>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <Button type="submit" :disabled="busy">{{ busy ? 'Guardando…' : 'Guardar' }}</Button>
    </form>
  </dialog>
</template>
