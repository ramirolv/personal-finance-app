<script setup lang="ts">
import { useRoute } from 'vue-router';
import { expenseFilters } from './expenseRoute';
import { useDrafts } from '../editor/drafts';
import { useCategories } from '../categories/categories';
import { useAccounts } from '../accounts/accounts';
import PickField from '../../shared/components/PickField.vue';
import DeleteButton from '../../shared/components/DeleteButton.vue';
import { useInfiniteScroll } from '../../shared/composables/useInfiniteScroll';
import { onUnmounted, watch, computed, ref } from 'vue';
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, ChevronDown } from '@lucide/vue';
import { icons as categoryIcons } from '../categories/categoryIcons';
import { storeToRefs } from 'pinia';
import { useTransactions } from './transactions';
import { useFinance } from '../../core/state/finance';
import { useUi } from '../../core/state/ui';
import { today, money, types, type Tx } from '../../shared/types';
import { periods } from '../../shared/periods';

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
const route = useRoute();
watch(
  () => route.query,
  (query) => {
    if (route.path !== '/movimientos') return;
    const selected = expenseFilters(query);
    if (!selected) {
      if (filters.category) transactions.reset();
      return;
    }
    transactions.reset();
    Object.assign(filters, selected);
    ui.summaryMonth = selected.from.slice(0, 7);
    ui.summaryCurrency = selected.currency;
  },
  { immediate: true },
);
watch(filters, transactions.refresh, { immediate: true, deep: true });
watch(() => store.revision, transactions.update);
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
const ranges = computed(() => {
  const { week, month, year, all } = periods();
  return [
    { label: 'Esta semana', ...week },
    { label: 'Este mes', ...month },
    { label: 'Este año', ...year },
    { label: 'Todo', ...all },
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
    await store.changed('Movimiento borrado', undo, 'balances');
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
      <div v-if="filters.category" class="flex flex-wrap items-center gap-3 mb-3">
        <RouterLink to="/">← Resumen</RouterLink>
        <div class="grow">
          <b>{{ filters.category }} · {{ filters.currency }}</b>
          <small>Gastos · {{ filters.from || 'Inicio' }} – {{ filters.to || 'Sin límite' }}</small>
        </div>
        <RouterLink to="/movimientos" replace>Quitar filtros</RouterLink>
      </div>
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
          <PickField v-if="!filters.category" label="Tipo" v-model="filters.type" :options="{ '': 'Todos', ...types }" />
          <PickField label="Desde" mode="date" clearable v-model="filters.from" />
          <PickField label="Hasta" mode="date" clearable v-model="filters.to" />
          <label>Buscar<input type="search" maxlength="100" v-model="filters.q" /></label>
        </div>
      </details>
      <div class="flex flex-wrap justify-between gap-1 mb-3">
        <button
          v-for="p in ranges"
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
