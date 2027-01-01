<script setup lang="ts">
import { validLogo } from '../../../../src/shared/logo';
import AccountIcon from '../accounts/AccountIcon.vue';
import PickField from '../../shared/components/PickField.vue';
import Segmented from '../../shared/components/Segmented.vue';
import { useEditor } from './useEditor';
import { ref, onMounted } from 'vue';
import CategoryPicker from '../categories/CategoryPicker.vue';
import { X } from '@lucide/vue';
import { Button } from '../../shared/components/ui';
import { useFinance } from '../../core/state/finance';
import { types, kinds } from '../../shared/types';
import { useDrafts, type Draft } from './drafts';
import { useUi } from '../../core/state/ui';
import { useSettings } from '../../core/state/settings';
import { useAccounts } from '../accounts/accounts';
import { useTransactions } from '../transactions/transactions';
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
  logoUrl,
  reason,
  amount,
  description,
  categoryIds,
  type,
  from,
  to,
  received,
  accountType,
  debt,
  magnitude,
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
const preview = ref(logoUrl.value);
const dialog = ref<HTMLDialogElement>(),
  leaving = ref<HTMLDialogElement>(),
  busy = ref(false),
  error = ref('');
onMounted(() => dialog.value?.showModal());
function close() {
  if (busy.value) return;
  if (drafts.modified()) leaving.value?.showModal();
  else drafts.discard();
}
// El navegador puede cerrar el diálogo con un segundo Escape aunque se cancele el evento.
function reopen() {
  if (drafts.editor === editor) dialog.value?.showModal();
}
async function save(event: Event) {
  if (busy.value) return;
  if (editor.kind === 'tx' && transfer.value && !to.value) {
    error.value = 'Elige a qué cuenta pasas el dinero.';
    return;
  }
  if (editor.kind === 'account' && !validLogo(logoUrl.value.trim())) {
    error.value = 'Usa un enlace HTTPS público para el logo.';
    return;
  }
  busy.value = true;
  error.value = '';
  const data = Object.fromEntries(new FormData(event.target as HTMLFormElement));
  delete data.debt;
  if (account && !adjusting.value) delete data.balance;
  try {
    drafts.flush();
    if (editor.kind === 'account') await accounts.save(data, account?.id, true);
    else {
      await transactions.save(data, tx?.id, true);
      if (!tx) drafts.remember(from.value);
    }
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
  <dialog
    ref="dialog"
    aria-labelledby="editor-title"
    @cancel.self.prevent="close"
    @close.self="reopen"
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
      <button aria-label="Cerrar" :disabled="busy" @click="close"><X /></button>
    </div>
    <p v-if="ui.notice" role="status">{{ ui.notice }}</p>
    <form v-validate class="grid gap-4 mt-4" @submit.prevent="save">
      <template v-if="editor.kind === 'account'">
        <label
          >Nombre<input name="name" v-model="accountName" maxlength="80" required autofocus
        /></label>
        <PickField label="Tipo" name="type" v-model="accountType" :options="kinds" />
        <div class="flex items-center gap-3">
          <span class="badge"><AccountIcon :url="preview" :type="accountType" /></span>
          <label class="grow min-w-0">
            Logo de la cuenta (opcional)
            <input
              type="url"
              name="logoUrl"
              v-model.trim="logoUrl"
              maxlength="2048"
              placeholder="https://banco.com/logo.png"
              @change="preview = logoUrl"
            />
          </label>
        </div>
        <small>Enlace público directo a la imagen. Déjalo vacío para usar el icono predeterminado.</small>
        <PickField
          label="Moneda"
          name="currency"
          v-model="currency"
          :disabled="!!account"
          :options="Object.fromEntries(settings.settings!.currencies.map((c) => [c, c]))"
        />
        <template v-if="accountType === 'credit'">
          <Segmented
            v-if="!account?.archived"
            label="Estado de la tarjeta"
            name="debt"
            v-model="debt"
            :options="{ debt: 'Debo', credit: 'Tengo a favor' }"
          />
          <input
            v-if="!account?.archived"
            type="hidden"
            :name="account ? 'balance' : 'initialBalance'"
            :value="balance"
          />
          <label
            >{{ debt === 'debt' ? '¿Cuánto debes hoy?' : '¿Cuánto tienes a favor?'
            }}<input
              type="number"
              inputmode="decimal"
              min="0"
              step="0.01"
              v-model="magnitude"
              :disabled="account?.archived"
              required
          /></label>
        </template>
        <label v-else
          >{{ account ? '¿Cuánto hay hoy?' : '¿Cuánto tienes ahora?'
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
          <small>Quedará en el historial de ajustes. No cuenta como ingreso ni como gasto.</small>
        </template>
      </template>
      <template v-else>
        <Segmented label="Tipo de movimiento" name="type" v-model="type" :options="types" />
        <label class="text-center"
          >{{
            transfer
              ? '¿Cuánto pasas?'
              : type === 'income'
                ? '¿Cuánto recibiste?'
                : '¿Cuánto gastaste?'
          }}
          <input
            class="amount"
            name="amount"
            v-model="amount"
            type="number"
            inputmode="decimal"
            min="0.01"
            step="0.01"
            placeholder="0.00"
            required
            autofocus
        /></label>
        <PickField
          :label="transfer ? 'Desde la cuenta' : 'Cuenta'"
          name="accountId"
          v-model="from"
          :options="accountLabels"
        />
        <PickField
          v-if="transfer"
          label="Hacia la cuenta"
          name="destinationAccountId"
          v-model="to"
          :options="Object.fromEntries(Object.entries(accountLabels).filter(([id]) => id !== from))"
        />
        <label v-if="fx"
          >Monto recibido<input
            name="destinationAmount"
            inputmode="decimal"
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
        <PickField label="Fecha" name="date" mode="date" v-model="date" />
        <label
          >Descripción (opcional)<input name="description" v-model="description" maxlength="250"
        /></label>
      </template>
      <p v-if="error" role="alert">{{ error }}</p>
      <Button type="submit" class="save" :disabled="busy">{{
        busy ? 'Guardando…' : 'Guardar'
      }}</Button>
    </form>
  </dialog>
  <Teleport to="body">
    <dialog ref="leaving" aria-labelledby="leaving-title">
      <h2 id="leaving-title">¿Salir sin guardar?</h2>
      <p>Perderás lo que escribiste.</p>
      <div class="flex flex-wrap justify-end gap-5 mt-5">
        <button autofocus @click="leaving?.close()">Seguir editando</button>
        <button class="danger" @click="drafts.discard()">Salir sin guardar</button>
      </div>
    </dialog>
  </Teleport>
</template>
<style scoped>
.save {
  position: sticky;
  bottom: 0;
  box-shadow:
    0 0 0 8px var(--paper),
    0 24px 0 8px var(--paper);
}
</style>
