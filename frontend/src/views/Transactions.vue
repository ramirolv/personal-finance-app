<script setup lang="ts">
import DeleteButton from '../components/DeleteButton.vue';
import { onUnmounted, ref, reactive, watch, computed } from 'vue';
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Plus } from '@lucide/vue';
import { icons as categoryIcons } from '../components/categoryIcons';
import { api } from '../services/api';
import { useFinance } from '../stores/finance';
import { today, money, types, type Tx } from '../types';
const store = useFinance();
const filters = reactive({ q: '', accountId: '', type: '', from: '', to: '' });
const items = ref<Tx[]>([]),
  more = ref(false),
  loading = ref(false),
  error = ref('');
const accounts = computed(() => new Map(store.accounts.map((a) => [a.id, a])));
const icons = { income: ArrowDownLeft, expense: ArrowUpRight, transfer: ArrowLeftRight };
const categories = computed(() => new Map(store.categories.map((c) => [c.id, c])));
const category = (t: Tx) => categories.value.get(t.categoryId ?? '');
let generation = 0,
  cursor: string | null = null;
async function load() {
  if (loading.value) return;
  const current = generation;
  error.value = '';
  loading.value = true;
  const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
  if (cursor) query.set('cursor', cursor);
  query.set('limit', '25');
  try {
    const result = await api<{ items: Tx[]; nextCursor: string | null }>(
      '/api/transactions?' + query,
    );
    if (current !== generation) return;
    const ids = new Set(items.value.map((t) => t.id));
    items.value.push(...result.items.filter((t) => !ids.has(t.id)));
    cursor = result.nextCursor;
    more.value = !!cursor;
  } catch {
    if (current === generation) error.value = 'No se pudieron cargar los movimientos.';
  } finally {
    if (current === generation) loading.value = false;
  }
}
watch(
  [filters, () => store.revision],
  (_, __, cleanup) => {
    generation++;
    cursor = null;
    items.value = [];
    more.value = false;
    loading.value = true;
    error.value = '';
    if (filters.from && filters.to && filters.from > filters.to) {
      error.value = 'La fecha inicial no puede superar la final.';
      loading.value = false;
      return;
    }
    const timer = setTimeout(() => {
      loading.value = false;
      void load();
    }, 180);
    cleanup(() => clearTimeout(timer));
  },
  { immediate: true, deep: true },
);
onUnmounted(() => generation++);
const sentinel = ref<HTMLButtonElement>();
watch(
  sentinel,
  (button, _, cleanup) => {
    if (!button || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void load();
      },
      { rootMargin: '240px' },
    );
    observer.observe(button);
    cleanup(() => observer.disconnect());
  },
  { flush: 'post' },
);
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
  await api('/api/transactions/' + t.id, 'DELETE');
  await store.changed('Movimiento eliminado');
}
</script>
<template>
  <section>
    <div class="heading">
      <h1>Movimientos</h1>
      <button class="add ml-auto" @click="store.movement()"><Plus />Movimiento</button>
    </div>
    <article class="panel">
      <details>
        <summary>Filtrar movimientos</summary>
        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3 my-4">
          <label
            >Cuenta<select v-model="filters.accountId">
              <option value="">Todas</option>
              <option v-for="a in store.accounts" :key="a.id" :value="a.id">{{ a.name }}</option>
            </select></label
          >
          <label
            >Tipo<select v-model="filters.type">
              <option value="">Todos</option>
              <option v-for="(label, key) in types" :key="key" :value="key">{{ label }}</option>
            </select></label
          >
          <label>Desde<input type="date" v-model="filters.from" /></label
          ><label>Hasta<input type="date" v-model="filters.to" /></label
          ><label>Buscar<input type="search" maxlength="100" v-model="filters.q" /></label>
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
            <span>{{ types[t.type] }}</span><button @click="store.movement(t)">Editar</button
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
