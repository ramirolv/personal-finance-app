<script setup lang="ts">
import AccountIcon from './AccountIcon.vue';
import { useDrafts } from '../editor/drafts';
import { useSettings } from '../../core/state/settings';
import ViewState from '../../shared/components/ViewState.vue';
import DeleteButton from '../../shared/components/DeleteButton.vue';
import { ref } from 'vue';
import { Ellipsis, Plus, X } from '@lucide/vue';
import { useAccounts } from './accounts';
import { useFinance } from '../../core/state/finance';
import { balanceText, money, kinds, tone, type Account } from '../../shared/types';

const drafts = useDrafts();
const preferences = useSettings();
const accounts = useAccounts();
const store = useFinance();
const menu = ref<HTMLDialogElement>();
const historyDialog = ref<HTMLDialogElement>();
const selected = ref<Account>();
const history = ref<{ previous: string; target: string; reason: string; date: string }[]>([]);
function openMenu(a: Account) {
  selected.value = a;
  menu.value?.showModal();
}
async function update(a: Account, remove = false) {
  menu.value?.close();
  if (remove) await accounts.remove(a.id);
  else await accounts.save({ archived: !a.archived }, a.id);
  await store.changed(remove ? 'Cuenta borrada' : 'Cuenta actualizada');
}
async function showHistory(a: Account) {
  menu.value?.close();
  history.value = await accounts.adjustments(a.id);
  historyDialog.value?.showModal();
}
function edit(a: Account) {
  menu.value?.close();
  drafts.account(a);
}
</script>
<template>
  <section>
    <div class="heading">
      <h1>Cuentas</h1>
      <button class="add ml-auto" @click="drafts.account()"><Plus />Cuenta</button>
    </div>
    <article class="panel">
      <ViewState v-if="!accounts.accounts.length" message="Aún no tienes cuentas." />
      <div class="account" v-for="a in accounts.accounts" :key="a.id">
        <RouterLink :to="'/cuentas/' + a.id">
          <span class="badge"><AccountIcon :url="a.logoUrl" :type="a.type" /></span>
          <span class="name"
            ><b>{{ a.name }}</b
            ><small
              >{{ kinds[a.type] }} · {{ a.currency }}{{ a.archived ? ' · Archivada' : '' }}</small
            ></span
          >
          <strong :class="tone(a.balance)">{{ balanceText(a.balance, a) }}</strong>
        </RouterLink>
        <button :aria-label="'Más opciones de ' + a.name" @click="openMenu(a)"><Ellipsis /></button>
      </div>
    </article>
    <dialog ref="menu" aria-labelledby="menu-title">
      <template v-if="selected">
        <div class="flex items-center justify-between">
          <h2 id="menu-title">{{ selected.name }}</h2>
          <button aria-label="Cerrar" @click="menu?.close()"><X /></button>
        </div>
        <div class="menu">
          <button @click="edit(selected)">Editar cuenta o corregir saldo</button>
          <button @click="showHistory(selected)">Ver historial de ajustes</button>
          <button @click="update(selected)">
            {{ selected.archived ? 'Volver a usar' : 'Archivar (dejar de usar)' }}
          </button>
          <DeleteButton
            class="danger"
            :subject="'la cuenta ' + selected.name"
            @accept="update(selected, true)"
          />
        </div>
      </template>
    </dialog>
    <dialog ref="historyDialog" aria-label="Historial de ajustes">
      <template v-if="selected"
        ><h2>Ajustes · {{ selected.name }}</h2>
        <p>
          Saldo inicial:
          <span :class="tone(selected.initialBalance)">{{
            balanceText(selected.initialBalance, selected)
          }}</span>
        </p>
        <p v-if="!history.length" class="my-4">No hay ajustes registrados.</p>
        <div v-for="h in history" :key="h.date" class="my-4">
          <small>{{
            new Date(h.date).toLocaleString('es-GT', { timeZone: preferences.settings?.timeZone })
          }}</small>
          <strong
            ><span :class="tone(h.previous)">{{ money(h.previous, selected.currency) }}</span> →
            <span :class="tone(h.target)">{{ money(h.target, selected.currency) }}</span></strong
          >
          <p>{{ h.reason }}</p>
        </div></template
      >
      <button class="add w-full" @click="historyDialog?.close()">Cerrar</button>
    </dialog>
  </section>
</template>
<style scoped>
.account {
  display: flex;
  align-items: center;
}
.account + .account {
  border-top: 1px solid var(--line);
}
.account > a {
  display: grid;
  flex: 1;
  grid-template-columns: 40px minmax(0, 1fr);
  justify-content: stretch;
  gap: 4px 12px;
  min-width: 0;
  padding: 14px 0;
}
.account > button {
  width: 44px;
  flex: none;
}
.name b {
  font-size: 1rem;
}
.account strong {
  grid-column: 2;
  font-size: 1.0625rem;
}
@media (min-width: 640px) {
  .account > a {
    grid-template-columns: 40px minmax(0, 1fr) auto;
  }
  .account strong {
    grid-column: 3;
  }
}
.badge {
  background: #dcf7ed;
  color: #036854;
}
.badge svg {
  filter: none;
}
.menu {
  display: grid;
  margin-top: 8px;
}
.menu :deep(button) {
  justify-content: start;
  min-height: 52px;
  font-size: 1rem;
}
.menu :deep(button + button) {
  border-top: 1px solid var(--line);
}
</style>
