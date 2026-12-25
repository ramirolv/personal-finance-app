<script setup lang="ts">
import DeleteButton from '../components/DeleteButton.vue';
import { ref } from 'vue';
import { Plus, Wallet } from '@lucide/vue';
import { api } from '../services/api';
import { useFinance } from '../stores/finance';
import { money, kinds, type Account } from '../types';
const store = useFinance();
async function update(a: Account, remove = false) {
  await api(
    '/api/accounts/' + a.id,
    remove ? 'DELETE' : 'PATCH',
    remove ? undefined : { archived: !a.archived },
  );
  await store.changed(remove ? 'Cuenta eliminada' : 'Cuenta actualizada');
}
const historyDialog = ref<HTMLDialogElement>();
const selected = ref<Account>();
const history = ref<{ previous: string; target: string; reason: string; date: string }[]>([]);
async function showHistory(a: Account) {
  history.value = await api('/api/accounts/' + a.id + '/adjustments');
  selected.value = a;
  historyDialog.value?.showModal();
}
</script>
<template>
  <section>
    <div class="heading">
      <h1>Cuentas</h1>
      <button class="add ml-auto" @click="store.editor = { kind: 'account' }">
        <Plus />Cuenta
      </button>
    </div>
    <article class="panel">
      <p v-if="!store.accounts.length">Aún no tienes cuentas.</p>
      <div class="record" v-for="a in store.accounts" :key="a.id">
        <Wallet />
        <div>
          <b>{{ a.name }}</b><small
            >{{ kinds[a.type] }} · {{ a.currency }} {{ a.archived ? '· Archivada' : '' }}</small
          >
        </div>
        <strong>{{ money(a.balance, a.currency) }}</strong>
        <div class="actions flex-wrap">
          <button @click="showHistory(a)">Ajustes</button>
          <button @click="store.editor = { kind: 'account', item: a }">Editar</button
          ><button @click="update(a)">{{ a.archived ? 'Reactivar' : 'Archivar' }}</button
          ><DeleteButton :subject="'la cuenta ' + a.name" @accept="update(a, true)" />
        </div>
      </div>
    </article>
    <dialog ref="historyDialog" aria-label="Historial de ajustes">
      <template v-if="selected"
        ><h2>Ajustes · {{ selected.name }}</h2>
        <p>Saldo inicial {{ money(selected.initialBalance, selected.currency) }}</p>
        <p v-if="!history.length" class="my-4">No hay ajustes registrados.</p>
        <div v-for="h in history" :key="h.date" class="my-4">
          <small>{{
            new Date(h.date).toLocaleString('es-GT', { timeZone: store.settings?.timeZone })
          }}</small>
          <strong
            >{{ money(h.previous, selected.currency) }} →
            {{ money(h.target, selected.currency) }}</strong
          >
          <p>{{ h.reason }}</p>
        </div></template
      >
      <button class="add w-full" @click="historyDialog?.close()">Cerrar</button>
    </dialog>
  </section>
</template>
