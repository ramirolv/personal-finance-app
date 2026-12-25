<script setup lang="ts">
import { ref, reactive, watch, computed } from 'vue';
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Plus } from '@lucide/vue';
import { api } from '../services/api';
import { useFinance } from '../stores/finance';
import { money, types, type Tx } from '../types';
const store = useFinance();
const filters = reactive({ q: '', accountId: '', type: '', from: '', to: '' });
const items = ref<Tx[]>([]),
  page = ref(1),
  pages = ref(1),
  total = ref(0),
  loading = ref(false),
  error = ref('');
const accounts = computed(() => new Map(store.accounts.map((a) => [a.id, a])));
const icons = { income: ArrowDownLeft, expense: ArrowUpRight, transfer: ArrowLeftRight };
watch(filters, () => (page.value = 1));
watch(
  [filters, page, () => store.revision],
  (_, __, cleanup) => {
    let active = true;
    loading.value = true;
    error.value = '';
    const timer = setTimeout(async () => {
      const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v));
      query.set('page', String(page.value));
      query.set('limit', '25');
      try {
        const result = await api<{ items: Tx[]; total: number; limit: number }>(
          '/api/transactions?' + query,
        );
        if (!active) return;
        items.value = result.items;
        total.value = result.total;
        pages.value = Math.max(1, Math.ceil(result.total / result.limit));
        if (page.value > pages.value) page.value = pages.value;
      } catch {
        if (active) error.value = 'No se pudieron cargar los movimientos.';
      } finally {
        if (active) loading.value = false;
      }
    }, 180);
    cleanup(() => {
      active = false;
      clearTimeout(timer);
    });
  },
  { immediate: true, deep: true },
);
async function remove(t: Tx) {
  if (!confirm('¿Borrar este movimiento?')) return;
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
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-else-if="loading">Actualizando…</p>
      <p v-else-if="!total">Sin movimientos</p>
      <template v-else
        ><div v-for="t in items" :key="t.id" class="record">
          <component :is="icons[t.type]" />
          <div>
            <b>{{ types[t.type] }}</b
            ><small
              >{{ t.date }} · {{ accounts.get(t.accountId)?.name }}
              <template v-if="t.destinationAccountId"
                >→ {{ accounts.get(t.destinationAccountId)?.name }}</template
              ></small
            ><small>{{ [t.category, t.description].filter(Boolean).join(' · ') }}</small>
          </div>
          <strong
            >{{ t.type === 'expense' ? '−' : t.type === 'income' ? '+' : ''
            }}{{ money(t.amount, accounts.get(t.accountId)?.currency)
            }}<small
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
            ></strong
          >
          <div class="actions">
            <button @click="store.movement(t)">Editar</button
            ><button @click="remove(t)">Borrar</button>
          </div>
        </div></template
      >
      <div class="flex justify-between items-center mt-4">
        <button :disabled="page <= 1" @click="page--">Anterior</button
        ><small>{{ page }} / {{ pages }} · {{ total }} en total</small
        ><button :disabled="page >= pages" @click="page++">Siguiente</button>
      </div>
    </article>
  </section>
</template>
