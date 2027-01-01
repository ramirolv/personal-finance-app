<script setup lang="ts">
import AccountIcon from './AccountIcon.vue';
import { computed, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ArrowLeft } from '@lucide/vue';
import CategoryBadge from '../categories/CategoryBadge.vue';
import ListFooter from '../../shared/components/ListFooter.vue';
import { usePages } from '../../shared/composables/usePages';
import { useAccounts } from './accounts';
import { useCategories } from '../categories/categories';
import { useFinance } from '../../core/state/finance';
import { balanceText, money, today, tone, types, type Entry } from '../../shared/types';

const route = useRoute();
const store = useAccounts();
const categoryStore = useCategories();
const finance = useFinance();
const id = computed(() => String(route.params.id ?? ''));
const accounts = computed(() => new Map(store.accounts.map((a) => [a.id, a])));
const account = computed(() => accounts.value.get(id.value));
const categories = computed(() => new Map(categoryStore.categories.map((c) => [c.id, c])));
const category = (e: Entry) => categories.value.get(e.categoryId ?? '');


const initial = ref('');
const { items, more, loading, error, load, refresh, update, cancel } = usePages<Entry>(
  async (cursor, limit) => {
    const current = id.value;
    const result = await store.statement(current, cursor, limit);
    if (current === id.value) initial.value = result.initialBalance;
    return result;
  },
  50,
  'No se pudo cargar el estado de cuenta.',
);
watch(id, (value) => (value ? refresh() : cancel()), { immediate: true });
// Cualquier cambio puede alterar los saldos siguientes, así que se vuelve a pedir todo lo visible.
watch(
  () => finance.revision,
  () => id.value && update(),
);
onUnmounted(cancel);


const amount = (value: string) => money(value, account.value?.currency);
const balance = (value: string) => balanceText(value, account.value);
const isIn = (e: Entry) => !e.amount.startsWith('-');
function title(e: Entry) {
  if (e.kind === 'adjustment') return 'Ajuste de saldo';
  if (e.kind === 'transfer')
    return (
      (isIn(e) ? 'Transferencia desde ' : 'Transferencia a ') +
      (accounts.value.get(e.counterpartId ?? '')?.name ?? 'otra cuenta')
    );
  return e.category || types[e.kind];
}
const day = (date: string) =>
  new Date(date + 'T12:00:00').toLocaleDateString('es-GT', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
</script>
<template>
  <section>
    <div class="heading">
      <RouterLink to="/cuentas" aria-label="Volver a cuentas" class="back"
        ><ArrowLeft
      /></RouterLink>
      <AccountIcon v-if="account" :url="account.logoUrl" :type="account.type" :size="32" />
      <h1>{{ account?.name ?? 'Estado de cuenta' }}</h1>
    </div>
    <div v-if="account" class="hero">
      <span>{{ account.type === 'credit' ? 'Tu tarjeta hoy' : 'Tienes hoy' }}</span>
      <strong :class="tone(account.balance)">{{ balance(account.balance) }}</strong>
    </div>
    <article class="panel">
      <h2>Estado de cuenta</h2>
      <ul>
        <li v-for="e in items" :key="e.id" class="line">
          <CategoryBadge :category="category(e)" :kind="e.kind" />
          <div>
            <b>{{ title(e) }}</b>
            <small>{{ day(e.date) }}{{ e.date > today() ? ' · Fecha futura' : '' }}</small>
            <small v-if="e.description"
              ><i>{{ e.description }}</i></small
            >
          </div>
          <div class="text-right">
            <strong :class="isIn(e) ? 'in' : 'out'"
              >{{ isIn(e) ? '+' : '' }}{{ amount(e.amount) }}</strong
            >
          </div>
          <small class="running">
            <span
              >Antes: <span :class="tone(e.previous)">{{ balance(e.previous) }}</span></span
            >
            <span
              >Después: <span :class="tone(e.balance)">{{ balance(e.balance) }}</span></span
            >
          </small>
        </li>
      </ul>
      <ListFooter :error="error" :loading="loading" :more="more" message="Cargando estado de cuenta…" retry @load="load">
        <div class="line opening">
          <b>Saldo inicial</b>
          <strong class="text-right" :class="tone(initial)">{{ balance(initial) }}</strong>
        </div>
      </ListFooter>
    </article>
  </section>
</template>
<style scoped>
.back {
  min-width: 44px;
}
.line {
  display: grid;
  grid-template-columns: 40px minmax(0, 1fr) minmax(0, auto);
  gap: 10px;
  align-items: center;
  padding: 15px 0;
}
.line + .line,
.opening {
  border-top: 1px solid var(--line);
}
.running {
  grid-column: 2/-1;
  display: flex;
  flex-wrap: wrap;
  gap: 0 16px;
}
.opening {
  grid-template-columns: 1fr auto;
}
.out {
  color: var(--red);
}
.in {
  color: #07815d;
}
@media (prefers-color-scheme: dark) {
  .in {
    color: #69d8ad;
  }
}
</style>
