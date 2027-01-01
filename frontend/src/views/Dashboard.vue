<script setup lang="ts">
import AccountIcon from '../components/AccountIcon.vue';
import { useRouter } from 'vue-router';
import { useTransactions } from '../stores/transactions';
import { useUi } from '../stores/ui';
import { useDrafts } from '../stores/drafts';
import { useSettings } from '../stores/settings';
import PickField from '../components/PickField.vue';
import { computed, ref, watch } from 'vue';
import { ArrowDownLeft, ArrowUpRight, ChevronRight } from '@lucide/vue';
import { useCategories } from '../stores/categories';
import { useFinance } from '../stores/finance';
import { api } from '../services/api';
import { balanceText, money, today, tone, type Account, type Summary } from '../types';

const drafts = useDrafts();
const preferences = useSettings();
const store = useFinance();
const router = useRouter();
const transactions = useTransactions();
const ui = useUi();
const month = ref(ui.summaryMonth || today().slice(0, 7)),
  currency = ref(ui.summaryCurrency || preferences.settings!.currency),
  accounts = ref<Account[]>([]),
  cutoff = ref(''),
  summaries = ref<Summary[]>([]),
  loading = ref(false),
  error = ref('');
watch(
  [month, () => store.revision],
  async (_, __, cleanup) => {
    let active = true;
    cleanup(() => (active = false));
    loading.value = true;
    error.value = '';
    try {
      const {
        currencies,
        accounts: rows,
        cutoff: date,
      } = await api<{ currencies: Summary[]; accounts: Account[]; cutoff: string }>(
        '/api/dashboard?month=' + (month.value || today().slice(0, 7)),
      );
      if (!active) return;
      accounts.value = rows;
      cutoff.value = date;
      summaries.value = currencies;
      if (!currencies.some((c) => c.currency === currency.value))
        currency.value = currencies[0]?.currency ?? preferences.settings!.currency;
    } catch {
      if (active) error.value = 'No se pudo cargar el resumen.';
    } finally {
      if (active) loading.value = false;
    }
  },
  { immediate: true },
);
const data = computed(() => summaries.value.find((c) => c.currency === currency.value));
const max = computed(() =>
  Math.max(1, ...(data.value?.trend ?? []).flatMap((t) => [+t.income, +t.expense])),
);
const fmt = (v: string) => money(v, currency.value);
const categories = useCategories();
const spending = computed(() => {
  const total = Number(data.value?.expense) || 1;
  return (data.value?.categories ?? []).map((c) => ({
    ...c,
    percent: Math.round((100 * Number(c.total)) / total),
    color:
      categories.categories.find((x) => x.type === 'expense' && x.name === c.category)?.color ??
      '#526b81',
  }));
});
function showExpenses(category: string) {
  ui.summaryMonth = cutoff.value.slice(0, 7);
  ui.summaryCurrency = currency.value;
  transactions.reset();
  Object.assign(transactions.filters, {
    category,
    currency: currency.value,
    type: 'expense',
    from: ui.summaryMonth + '-01',
    to: cutoff.value,
  });
  void router.push('/movimientos');
}
const current = computed(() => (month.value || today().slice(0, 7)) === today().slice(0, 7));
const heading = computed(() => {
  if (current.value) return Number(data.value?.balance) < 0 ? 'Saldo de hoy' : 'Tienes hoy';
  const day = new Date(cutoff.value + 'T12:00:00').toLocaleDateString('es-GT', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return (Number(data.value?.balance) < 0 ? 'Saldo al ' : 'Tenías al ') + day;
});
const owes = computed(() =>
  accounts.value.some(
    (a) => a.currency === currency.value && a.type === 'credit' && Number(a.balance) < 0,
  ),
);
const label = (m: string) => new Date(m + '-15').toLocaleDateString('es-GT', { month: 'short' });
</script>
<template>
  <section>
    <div class="heading">
      <h1>Resumen</h1>
      <PickField compact label="Mes" mode="month" :max="today().slice(0, 7)" v-model="month" />
      <PickField
        compact
        label="Moneda"
        v-if="summaries.length"
        v-model="currency"
        :options="Object.fromEntries(summaries.map((c) => [c.currency, c.currency]))"
      />
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" role="status">Actualizando…</p>
    <template v-else-if="data">
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="hero col-span-2 row-span-2">
          <span>{{ heading }}</span><strong :class="tone(data.balance)">{{
            fmt(data.balance)
          }}</strong>
          <span v-if="owes" class="text-sm">Ya descontamos lo que debes en tarjetas</span>
        </div>
        <div class="panel metric">
          <span><ArrowDownLeft />Ingresos</span><strong>{{ fmt(data.income) }}</strong>
        </div>
        <div class="panel metric">
          <span><ArrowUpRight />Gastos</span><strong>{{ fmt(data.expense) }}</strong>
        </div>
        <div class="panel flex justify-between col-span-2">
          <span
            >{{ Number(data.net) < 0 ? 'Gastaste de más' : 'Te quedó' }}
            {{ current ? 'este mes' : 'ese mes' }}</span
          ><b>{{ fmt(data.net.replace('-', '')) }}</b>
        </div>
      </div>
      <article class="panel">
        <h2>Mis cuentas</h2>
        <RouterLink
          :to="'/cuentas/' + a.id"
          class="row"
          v-for="a in accounts.filter((a) => a.currency === currency)"
          :key="a.id"
          ><AccountIcon :url="a.logoUrl" :type="a.type" :size="28" /><b>{{ a.name }}</b
          ><strong class="ml-auto text-right" :class="tone(a.balance)">{{
            balanceText(a.balance, a)
          }}</strong></RouterLink
        >
        <p v-if="!accounts.some((a) => a.currency === currency)">
          No hay cuentas activas en esta moneda.
        </p>
      </article>
      <div class="grid gap-4 lg:grid-cols-2">
        <article class="panel">
          <h2>Últimos 6 meses</h2>
          <small
            ><span class="text-teal-600">●</span> Ingresos　<span class="text-orange-600">●</span>
            Gastos</small
          >
          <div class="flex gap-2 my-4" aria-hidden="true">
            <div class="flex-1 text-center" v-for="t in data.trend" :key="t.month">
              <div class="bars">
                <i :style="{ height: (100 * Number(t.income)) / max + '%' }" /><i
                  :style="{ height: (100 * Number(t.expense)) / max + '%' }"
                />
              </div>
              <small>{{ label(t.month) }}</small>
            </div>
          </div>
          <details>
            <summary>Ver tabla</summary>
            <div class="overflow-auto">
              <table class="w-full">
                <thead>
                  <tr>
                    <th>Mes</th>
                    <th>Ingresos</th>
                    <th>Gastos</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="t in data.trend" :key="t.month">
                    <td>{{ t.month }}</td>
                    <td>{{ fmt(t.income) }}</td>
                    <td>{{ fmt(t.expense) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </details>
        </article>
        <article class="panel">
          <h2>Gastos por categoría</h2>
          <p v-if="!spending.length">Sin gastos este mes</p>
          <button
            v-for="c in spending"
            :key="c.category"
            type="button"
            class="category-link"
            @click="showExpenses(c.category)"
          >
            <span class="grow min-w-0">
            <span class="flex justify-between gap-2">
              <span
                >{{ c.category }} <small class="inline">{{ c.percent || '<1' }} %</small></span
              ><b>{{ fmt(c.total) }}</b>
            </span>
            <span class="meter block" aria-hidden="true">
              <i :style="{ width: c.percent + '%', background: c.color }" />
            </span>
            </span>
            <ChevronRight class="shrink-0" :size="18" aria-hidden="true" />
          </button>
        </article>
      </div>
    </template>
    <div v-else class="panel grid gap-4">
      <h2>Empieza con tu primera cuenta</h2>
      <button class="add" @click="drafts.account()">Crear cuenta</button>
    </div>
  </section>
</template>

<style scoped>
.category-link {
  width: 100%;
  text-align: left;
  padding: 12px 4px;
  border-radius: 10px;
}
.category-link:hover,
.category-link:focus-visible {
  background: var(--wash);
}
</style>
