<script setup lang="ts">
import { computed, watch } from 'vue';
import { ChevronRight } from '@lucide/vue';
import { useRouter } from 'vue-router';
import { useChart } from '../../shared/composables/useChart';
import { money, type Summary } from '../../shared/types';
import ViewState from '../../shared/components/ViewState.vue';
import CategoryBadge from '../categories/CategoryBadge.vue';
import { useCategories } from '../categories/categories';
import { categoryRoute, type FlowType } from '../transactions/categoryRoute';

const props = defineProps<{ summary: Summary; type: FlowType; cutoff: string }>();
const categories = useCategories();
const router = useRouter();
const title = computed(() => (props.type === 'income' ? 'Ingresos' : 'Gastos'));
const total = computed(() => props.summary[props.type]);
const format = (v: string) => money(v, props.summary.currency);
const parts = computed(() => {
  const rows = props.type === 'income' ? props.summary.incomeCategories : props.summary.categories;
  const tags = new Map(
    categories.categories.filter((c) => c.type === props.type).map((c) => [c.name, c]),
  );
  return (rows ?? []).map((row) => {
    const tag = tags.get(row.category);
    const percent = (Number(row.total) / Number(total.value)) * 100;
    return {
      ...row,
      tag,
      color: tag?.color ?? '#526b81',
      percent:
        percent < 1 ? '<1 %' : percent.toLocaleString('es-GT', { maximumFractionDigits: 1 }) + ' %',
      route: categoryRoute(row.category, props.summary.currency, props.cutoff, props.type),
    };
  });
});
const { canvas, draw } = useChart<'doughnut'>(({ paper }) => ({
  type: 'doughnut',
  data: {
    labels: parts.value.map((p) => p.category),
    datasets: [
      {
        data: parts.value.map((p) => Number(p.total)),
        backgroundColor: parts.value.map((p) => p.color),
        borderColor: paper,
        borderWidth: 2,
        hoverOffset: 7,
      },
    ],
  },
  options: {
    cutout: '73%',
    layout: { padding: 5 },
    onHover: (_, active, chart) => {
      chart.canvas.style.cursor = active.length ? 'pointer' : 'default';
    },
    onClick: (_, [hit]) => {
      if (hit) void router.push(parts.value[hit.index].route);
    },
    plugins: {
      tooltip: {
        callbacks: {
          label: (ctx) => {
            const p = parts.value[ctx.dataIndex];
            return format(p.total) + ' · ' + p.percent;
          },
        },
      },
    },
  },
}));
watch(parts, draw, { flush: 'post' });
</script>
<template>
  <article
    :id="type + '-categories'"
    tabindex="-1"
    class="panel"
    :aria-label="title + ' por categoría'"
  >
    <h2>{{ title }} por categoría</h2>
    <ViewState v-if="!parts.length" :message="'Sin ' + title.toLowerCase() + ' en este período.'" />
    <template v-else>
      <div class="distribution">
        <div class="center">
          <small>{{ title }}</small><strong>{{ format(total) }}</strong>
        </div>
        <canvas
          ref="canvas"
          role="img"
          :aria-label="title + ' por categoría. Detalle en la lista inferior.'"
        ></canvas>
      </div>
      <RouterLink v-for="part in parts" :key="part.category" class="category-link" :to="part.route">
        <CategoryBadge :category="part.tag" :kind="type" :color="part.color" />
        <span class="min-w-0 grow"
          >{{ part.category }}<small>{{ part.percent }}</small></span
        >
        <b class="text-right">{{ format(part.total) }}</b>
        <ChevronRight class="shrink-0" :size="17" aria-hidden="true" />
      </RouterLink>
    </template>
  </article>
</template>
<style scoped>
.distribution {
  position: relative;
  width: min(100%, 224px);
  height: 224px;
  margin: 12px auto 16px;
}
.center {
  position: absolute;
  inset: 16%;
  display: grid;
  align-content: center;
  text-align: center;
  pointer-events: none;
}
.center strong {
  font-size: clamp(1rem, 4vw, 1.18rem);
  letter-spacing: -0.035em;
  overflow-wrap: anywhere;
}
canvas {
  position: absolute;
  inset: 0;
}
.category-link {
  display: flex;
  text-align: left;
  padding: 10px 4px;
  border-top: 1px solid var(--line);
}
.category-link:hover,
.category-link:focus-visible {
  background: var(--wash);
}
.category-link b {
  max-width: 44%;
}
.category-link span {
  overflow-wrap: anywhere;
}
</style>
