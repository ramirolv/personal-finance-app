<script setup lang="ts">
import { ref, watch } from 'vue';
import { useChart } from '../../shared/composables/useChart';
import { money, type Summary } from '../../shared/types';
import Segmented from '../../shared/components/Segmented.vue';
import { balanceCents, fromCents } from '../../../../src/shared/money';

const props = defineProps<{ summary: Summary }>();
const emit = defineEmits<{ select: [month: string] }>();
const mode = ref('compare');
const monthLabel = (month: string) =>
  new Date(month + '-15T12:00:00').toLocaleDateString('es-GT', { month: 'short' });
const format = (v: string) => money(v, props.summary.currency);
const compact = new Intl.NumberFormat('es-GT', { notation: 'compact', maximumFractionDigits: 1 });
const net = (row: Summary['trend'][number]) =>
  fromCents(balanceCents(row.income) - balanceCents(row.expense));
const income = '#0c9a83',
  expense = '#e07949';
const { canvas, draw } = useChart<'bar'>(({ ink, grid }) => {
  const rows = props.summary.trend;
  const compare = mode.value === 'compare';
  return {
    type: 'bar',
    data: {
      labels: rows.map((r) => monthLabel(r.month)),
      datasets: compare
        ? [
            { label: 'Ingresos', data: rows.map((t) => +t.income), backgroundColor: income },
            { label: 'Gastos', data: rows.map((t) => +t.expense), backgroundColor: expense },
          ]
        : [
            {
              label: 'Neto',
              data: rows.map((t) => +net(t)),
              backgroundColor: rows.map((t) => (+net(t) < 0 ? expense : income)),
            },
          ],
    },
    options: {
      datasets: { bar: { borderRadius: 5, maxBarThickness: 32 } },
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { grid: { display: false }, ticks: { color: ink, maxRotation: 0 } },
        y: {
          beginAtZero: true,
          grid: { color: grid },
          ticks: { color: ink, maxTicksLimit: 5, callback: (v) => compact.format(+v) },
        },
      },
      plugins: {
        tooltip: {
          callbacks: {
            title: ([hit]) => rows[hit.dataIndex].month,
            label: (ctx) => ctx.dataset.label + ' · ' + format(String(ctx.raw)),
            afterBody: ([hit]) => (compare ? 'Neto · ' + format(net(rows[hit.dataIndex])) : ''),
          },
        },
      },
    },
  };
});
watch([mode, () => props.summary], draw, { flush: 'post' });
</script>
<template>
  <article class="panel">
    <h2 class="mb-3">Últimos 6 meses</h2>
    <Segmented
      v-model="mode"
      name="trend"
      label="Vista del gráfico"
      :options="{ compare: 'Comparar', net: 'Neto' }"
    />
    <small class="legend">
      <span
        ><i :style="{ background: income }"></i
        >{{ mode === 'compare' ? 'Ingresos' : 'Superávit' }}</span
      >
      <span
        ><i :style="{ background: expense }"></i
        >{{ mode === 'compare' ? 'Gastos' : 'Déficit' }}</span
      >
      {{ summary.currency }}
    </small>
    <div class="plot">
      <canvas
        ref="canvas"
        role="img"
        aria-label="Evolución mensual. Valores disponibles en Ver tabla."
      ></canvas>
    </div>
    <details>
      <summary>Ver tabla</summary>
      <div class="overflow-auto">
        <table class="w-full text-right">
          <thead>
            <tr>
              <th>Mes</th>
              <th>Ingresos</th>
              <th>Gastos</th>
              <th>Neto</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in summary.trend" :key="r.month">
              <th>
                <button type="button" class="underline" @click="emit('select', r.month)">
                  {{ r.month }}
                </button>
              </th>
              <td>{{ format(r.income) }}</td>
              <td>{{ format(r.expense) }}</td>
              <td>{{ format(net(r)) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </article>
</template>
<style scoped>
.plot {
  position: relative;
  height: 218px;
}
.legend {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
  margin: 16px 0;
}
.legend i {
  display: inline-block;
  border-radius: 50%;
  width: 10px;
  height: 10px;
  margin-right: 5px;
}
td,
th {
  padding: 0 6px;
  white-space: nowrap;
  font-size: 0.86rem;
}
</style>
