<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Download } from '@lucide/vue';
import PickField from '../../shared/components/PickField.vue';
import { periods } from '../../shared/periods';
import { api } from '../../core/http/api';
import { useAccounts } from '../accounts/accounts';
import { useFinance } from '../../core/state/finance';
const store = useFinance(),
  accounts = useAccounts();
const accountId = ref(''),
  period = ref('all'),
  from = ref(''),
  to = ref(''),
  total = ref<number>();
const accountOptions = computed(() => ({
  '': 'Todas',
  ...Object.fromEntries(
    accounts.accounts.map((a) => [a.id, a.name + (a.archived ? ' (archivada)' : '')]),
  ),
}));
const periodOptions = {
  all: 'Todo',
  month: 'Este mes',
  lastMonth: 'Mes pasado',
  year: 'Este año',
  custom: 'Elegir fechas',
};
const range = computed(() =>
  period.value === 'custom'
    ? { from: from.value, to: to.value }
    : periods()[period.value as keyof ReturnType<typeof periods>],
);
const reversed = computed(
  () => !!range.value.from && !!range.value.to && range.value.from > range.value.to,
);
const query = computed(() =>
  new URLSearchParams(
    Object.entries({ accountId: accountId.value, ...range.value }).filter(([, v]) => v),
  ).toString(),
);
let request = 0;
// Muestra cuántos movimientos tendrá el archivo antes de descargarlo.
watch(
  [query, () => store.revision],
  async () => {
    const current = ++request;
    total.value = undefined;
    if (reversed.value) return;
    try {
      const r = await api<{ total: number }>('/api/transactions?limit=1&' + query.value);
      if (current === request) total.value = r.total;
    } catch {
      // Sin el conteo todavía se puede intentar la descarga.
    }
  },
  { immediate: true },
);
</script>
<template>
  <article class="panel">
    <h2>Descargar movimientos</h2>
    <p>Ábrelos en Excel u otra hoja de cálculo.</p>
    <div class="grid grid-cols-2 gap-3 my-4">
      <PickField v-model="accountId" label="Cuenta" :options="accountOptions" />
      <PickField v-model="period" label="Periodo" :options="periodOptions" />
      <template v-if="period === 'custom'">
        <PickField v-model="from" label="Desde" mode="date" clearable />
        <PickField v-model="to" label="Hasta" mode="date" clearable />
      </template>
    </div>
    <p v-if="reversed" role="alert">La fecha «Desde» no puede ser posterior a «Hasta».</p>
    <p v-else-if="total === 0" role="status">No hay movimientos con estos filtros.</p>
    <a v-else class="row" download :href="'/api/csv/export' + (query && '?' + query)"
      ><Download />Descargar{{
        total === undefined
          ? ' movimientos'
          : total === 1
            ? ' 1 movimiento'
            : ` ${total.toLocaleString('es-GT')} movimientos`
      }}</a
    >
    <small
      >No es una copia de seguridad: no incluye tus cuentas, saldos iniciales ni ajustes.</small
    >
  </article>
</template>
