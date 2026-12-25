<script setup lang="ts">
import { useDrafts } from '../stores/drafts';
import { useCategories } from '../stores/categories';
import { useAccounts } from '../stores/accounts';
import PickField from '../components/PickField.vue';
import DeleteButton from '../components/DeleteButton.vue';
import { useInfiniteScroll } from '../composables/useInfiniteScroll';
import { onUnmounted, watch, computed } from 'vue';
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Plus } from '@lucide/vue';
import { icons as categoryIcons } from '../components/categoryIcons';
import { storeToRefs } from 'pinia';
import { useTransactions } from '../stores/transactions';
import { useFinance } from '../stores/finance';
import { today, money, types, type Tx } from '../types';

const drafts = useDrafts();
const categoryStore = useCategories();
const accountStore = useAccounts();
const store = useFinance();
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
const periods = ['7D', '30D', '12S', '6M', '1A', 'Todo'];
function period(label: string) {
  const days = label === '7D' ? 7 : label === '30D' ? 30 : label === '12S' ? 84 : 0;
  const end = new Date(today() + 'T12:00:00Z');
  end.setUTCDate(end.getUTCDate() - days + 1);
  if (label === '6M' || label === '1A') {
    const day = end.getUTCDate();
    end.setUTCDate(1);
    end.setUTCMonth(end.getUTCMonth() - (label === '6M' ? 6 : 12));
    const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
    end.setUTCDate(Math.min(last, day) + 1);
  }
  filters.from = label === 'Todo' ? '' : end.toISOString().slice(0, 10);
  filters.to = label === 'Todo' ? '' : today();
}
async function remove(t: Tx) {
  await transactions.remove(t.id);
  await store.changed('Movimiento eliminado');
}
</script>
<template>
  <section>
    <div class="heading">
      <h1>Movimientos</h1>
      <button class="add ml-auto" @click="drafts.movement()"><Plus />Movimiento</button>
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
      <div class="flex justify-between gap-1 mb-3">
        <button v-for="label in periods" :key="label" class="range" @click="period(label)">
          {{ label }}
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
                >{{ t.type === 'income' ? '+' : t.type === 'expense' ? '−' : ''
                }}{{ money(t.amount, accounts.get(t.accountId)?.currency) }}</strong
              >
              <small
                v-if="
                  t.destinationAccountId &&
                  t.destinationAmount &&
                  accounts.get(t.destinationAccountId)?.currency !==
                    accounts.get(t.accountId)?.currency
                "
                >→
                {{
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
          </summary>
          <div class="actions justify-end">
            <span>{{ types[t.type] }}</span><button @click="drafts.movement(t)">Editar</button
            ><DeleteButton subject="este movimiento" @accept="remove(t)" />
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
  font-size: 13px;
  padding: 9px 12px;
  border-radius: 10px;
  color: var(--hint);
}
.entry summary {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) minmax(0, auto);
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
.entry summary > span:last-child {
  max-width: 36vw;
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
  font-size: 12px;
  border-radius: 10px;
  background: var(--page);
}
.range:hover,
.range:focus-visible {
  background: var(--wash);
}
</style>
