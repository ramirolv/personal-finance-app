<script setup lang="ts">
import TrendChart from './TrendChart.vue';
import CategoryBreakdown from './CategoryBreakdown.vue';
import ViewState from '../../shared/components/ViewState.vue';
import AccountIcon from '../accounts/AccountIcon.vue';
import { useUi } from '../../core/state/ui';
import { useDrafts } from '../editor/drafts';
import { useSettings } from '../../core/state/settings';
import PickField from '../../shared/components/PickField.vue';
import { computed, ref, watch } from 'vue';
import { ArrowDownLeft, ArrowUpRight } from '@lucide/vue';
import { useFinance } from '../../core/state/finance';
import { api } from '../../core/http/api';
import { balanceText, money, today, tone, type Account, type Summary } from '../../shared/types';

const drafts = useDrafts();
const preferences = useSettings();
const store = useFinance();
const ui = useUi();
const retry = ref(0);
const month = ref(ui.summaryMonth || today().slice(0, 7)),
  currency = ref(ui.summaryCurrency || preferences.settings!.currency),
  accounts = ref<Account[]>([]),
  cutoff = ref(''),
  summaries = ref<Summary[]>([]),
  loading = ref(false),
  error = ref('');
watch(
  [month, retry, () => store.revision],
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
const fmt = (v: string) => money(v, currency.value);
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
function showBreakdown(kind: 'income' | 'expense') {
  const panel = document.getElementById(kind + '-categories');
  panel?.focus({ preventScroll: true });
  panel?.scrollIntoView({
    block: 'start',
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}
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
    <ViewState
      v-if="error || loading"
      :error="error"
      :loading="loading"
      message="Actualizando resumen…"
      retry
      @retry="retry++"
    />
    <template v-else-if="data">
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="hero col-span-2 row-span-2">
          <span>{{ heading }}</span><strong :class="tone(data.balance)">{{
            fmt(data.balance)
          }}</strong>
          <span v-if="owes" class="text-sm">Ya descontamos lo que debes en tarjetas</span>
        </div>
        <button
          type="button"
          class="panel metric"
          aria-controls="income-categories"
          @click="showBreakdown('income')"
        >
          <span><ArrowDownLeft />Ingresos</span><strong>{{ fmt(data.income) }}</strong>
        </button>
        <button
          type="button"
          class="panel metric"
          aria-controls="expense-categories"
          @click="showBreakdown('expense')"
        >
          <span><ArrowUpRight />Gastos</span><strong>{{ fmt(data.expense) }}</strong>
        </button>
        <div class="panel flex justify-between col-span-2">
          <span
            >{{ Number(data.net) < 0 ? 'Gastaste de más' : 'Te quedó' }}
            {{ current ? 'este mes' : 'ese mes' }}</span
          ><b>{{ fmt(data.net.replace('-', '')) }}</b>
        </div>
      </div>
      <div class="grid gap-4 lg:grid-cols-2 items-start">
        <CategoryBreakdown type="expense" :summary="data" :cutoff="cutoff" />
        <CategoryBreakdown type="income" :summary="data" :cutoff="cutoff" />
      </div>
      <div class="grid gap-4 lg:grid-cols-2 items-start">
        <TrendChart :summary="data" @select="month = $event" />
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
      </div>
    </template>
    <div v-else class="panel grid gap-4">
      <h2>Empieza con tu primera cuenta</h2>
      <button class="add" @click="drafts.account()">Crear cuenta</button>
    </div>
  </section>
</template>

<style scoped>
.metric {
  display: block;
  text-align: left;
}
.metric:hover {
  border-color: var(--accent);
}
@media (max-width: 460px) {
  .heading {
    flex-wrap: wrap;
    gap: 0 12px;
  }
  .heading h1 {
    width: 100%;
  }
  .heading :deep(.compact:first-of-type) {
    margin-left: 0;
    margin-right: auto;
  }
}
</style>
