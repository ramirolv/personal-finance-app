<script setup lang="ts">
import { useDrafts } from '../stores/drafts';
import { useCategories } from '../stores/categories';
import { useAccounts } from '../stores/accounts';
import PickField from '../components/PickField.vue';
import DeleteButton from '../components/DeleteButton.vue';
import { useInfiniteScroll } from '../composables/useInfiniteScroll';
import { onUnmounted, watch, computed, ref } from 'vue';
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, ChevronDown } from '@lucide/vue';
import { icons as categoryIcons } from '../components/categoryIcons';
import { storeToRefs } from 'pinia';
import { useTransactions } from '../stores/transactions';
import { useFinance } from '../stores/finance';
import { useUi } from '../stores/ui';
import { today, money, types, type Tx } from '../types';

const drafts = useDrafts();
const categoryStore = useCategories();
const accountStore = useAccounts();
const store = useFinance();
const ui = useUi();
const transactions = useTransactions();
const { items, more, loading, error } = storeToRefs(transactions);
const { filters, load } = transactions;
const accounts = computed(() => new Map(accountStore.accounts.map((a) => [a.id, a])));
const icons = { income: ArrowDownLeft, expense: ArrowUpRight, transfer: ArrowLeftRight };
const categories = computed(() => new Map(categoryStore.categories.map((c) => [c.id, c])));
const category = (t: Tx) => categories.value.get(t.categoryId ?? '');
watch([filters, () => store.revision], transactions.refresh, { immediate: true, deep: true });
onUnmounted(transactions.cancel);
const sentinel = useInfiniteScroll(load);
function week(date: string) {
  const monday = new Date(date + 'T12:00:00');
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday.toLocaleDateString('es-GT', { day: 'numeric', month: 'short', year: 'numeric' });
}
const groups = computed(() => {
  const result = new Map<string, Tx[]>();
  for (const t of items.value) {
    const key = week(t.date);
    if (!result.has(key)) result.set(key, []);
    result.get(key)!.push(t);
  }
  return [...result];
});
const periods = computed(() => {
  const [y, m, d] = today().split('-').map(Number);
  const iso = (year: number, month: number, day: number) =>
    new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
  const monday = d - ((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7);
  return [
    { label: 'Esta semana', from: iso(y, m - 1, monday), to: iso(y, m - 1, monday + 6) },
    { label: 'Este mes', from: iso(y, m - 1, 1), to: iso(y, m, 0) },
    { label: 'Este año', from: iso(y, 0, 1), to: iso(y, 11, 31) },
    { label: 'Todo', from: '', to: '' },
  ];
});
// Con una cuenta archivada no se podría volver a crear: en ese caso se pide confirmación.
const restorable = (t: Tx) =>
  [t.accountId, t.destinationAccountId].every((id) => !id || !accounts.value.get(id)?.archived);
const removing = ref(false);
async function remove(t: Tx) {
  if (removing.value) return;
  removing.value = true;
  try {
    const undo = restorable(t) ? () => void restore(t) : null;
    await transactions.remove(t.id);
    await store.changed('Movimiento borrado', undo);
  } finally {
    removing.value = false;
  }
}
async function restore(t: Tx) {
  ui.undo = null;
  try {
    await transactions.save({
      type: t.type,
      date: t.date,
      accountId: t.accountId,
      amount: t.amount,
      description: t.description ?? '',
      ...(t.categoryId ? { categoryId: t.categoryId } : {}),
      ...(t.destinationAccountId
        ? { destinationAccountId: t.destinationAccountId, destinationAmount: t.destinationAmount }
        : {}),
    });
    await store.changed('Movimiento recuperado');
  } catch {
    ui.notice = 'No se pudo recuperar. Inténtalo de nuevo.';
    ui.undo = () => void restore(t);
  }
}
</script>
<template>
  <section>
    <div class="heading">
      <h1>Movimientos</h1>
    </div>
    <article class="panel">
      <details>
        <summary>Filtrar movimientos</summary>
        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3 my-4">
          <PickField
            label="Cuenta"
            v-model="filters.accountId"
            :options="{
              '': 'Todas',
              ...Object.fromEntries(accountStore.accounts.map((a) => [a.id, a.name])),
            }"
          />
          <PickField label="Tipo" v-model="filters.type" :options="{ '': 'Todos', ...types }" />
          <PickField label="Desde" mode="date" clearable v-model="filters.from" />
          <PickField label="Hasta" mode="date" clearable v-model="filters.to" />
          <label>Buscar<input type="search" maxlength="100" v-model="filters.q" /></label>
        </div>
      </details>
      <div class="flex flex-wrap justify-between gap-1 mb-3">
        <button
          v-for="p in periods"
          :key="p.label"
          class="range"
          :aria-pressed="filters.from === p.from && filters.to === p.to"
          @click="Object.assign(filters, { from: p.from, to: p.to })"
        >
          {{ p.label }}
        </button>
      </div>
      <div v-for="[start, rows] in groups" :key="start">
        <h2 class="week">Semana del {{ start }}</h2>
        <details v-for="t in rows" :key="t.id" class="entry">
          <summary>
            <span class="badge" :style="{ background: category(t)?.color }"
              ><component :is="categoryIcons[category(t)?.icon ?? ''] ?? icons[t.type]"
            /></span>
            <span
              ><b>{{ t.category || types[t.type] }}</b>
              <small
                >{{ accounts.get(t.accountId)?.name }}
                <template v-if="t.destinationAccountId"
                  >→ {{ accounts.get(t.destinationAccountId)?.name }}</template
                ></small
              >
              <small v-if="t.description"
                ><i>{{ t.description }}</i></small
              ></span
            >
            <span class="text-right"
              ><strong :class="t.type"
                >{{ t.type === 'income' ? '+' : ''
                }}{{ money(t.amount, accounts.get(t.accountId)?.currency) }}</strong
              >
              <small v-if="t.destinationAccountId && t.destinationAmount"
                >→ +{{
                  money(t.destinationAmount, accounts.get(t.destinationAccountId)?.currency)
                }}</small
              >
              <small>{{
                t.date === today()
                  ? 'Hoy'
                  : new Date(t.date + 'T12:00:00').toLocaleDateString('es-GT', {
                      day: 'numeric',
                      month: 'short',
                    })
              }}</small></span
            >
            <ChevronDown class="chevron" />
          </summary>
          <div class="actions justify-end">
            <span>{{ types[t.type] }}</span><button @click="drafts.movement(t)">Editar</button
            ><button v-if="restorable(t)" :disabled="removing" @click="remove(t)">Borrar</button
            ><DeleteButton v-else subject="este movimiento" @accept="remove(t)" />
          </div>
        </details>
      </div>
      <p v-if="error" role="alert">
        {{ error }}
        <button v-if="!filters.to || filters.from <= filters.to" @click="load">Reintentar</button>
      </p>
      <p v-else-if="loading" role="status">Cargando movimientos…</p>
      <button v-else-if="more" ref="sentinel" class="w-full" @click="load">Cargar más</button>
      <p v-else-if="!items.length">Sin movimientos</p>
    </article>
  </section>
</template>
<style scoped>
.week {
  background: var(--page);
  font-size: 0.875rem;
  padding: 9px 12px;
  border-radius: 10px;
  color: var(--hint);
}
.entry summary {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) minmax(0, auto) 18px;
  gap: 10px;
  align-items: center;
  list-style: none;
  color: var(--ink);
  padding: 15px 0;
}
.entry summary::-webkit-details-marker {
  display: none;
}
.entry + .entry {
  border-top: 1px solid var(--line);
}
.entry:last-child {
  margin-bottom: 14px;
}
.entry summary > .text-right {
  max-width: 36vw;
}
.chevron {
  width: 18px;
  color: var(--hint);
}
.entry[open] .chevron {
  rotate: 180deg;
}
.expense {
  color: var(--red);
}
.income {
  color: #07815d;
}
@media (prefers-color-scheme: dark) {
  .income {
    color: #69d8ad;
  }
}
.range {
  flex: 1;
  line-height: 1.2;
  padding: 4px 6px;
  font-size: 0.875rem;
  border-radius: 10px;
  background: var(--page);
}
.range[aria-pressed='true'] {
  background: var(--accent);
  color: white;
}
.range:not([aria-pressed='true']):hover,
.range:not([aria-pressed='true']):focus-visible {
  background: var(--wash);
}
</style>
