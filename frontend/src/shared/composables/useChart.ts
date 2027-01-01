import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  LinearScale,
  Tooltip,
  type ChartConfiguration,
} from 'chart.js';

Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  LinearScale,
  Tooltip,
);

type Theme = { ink: string; grid: string; paper: string };

export function useChart<T extends 'doughnut' | 'bar'>(
  options: (theme: Theme) => ChartConfiguration<T, number[], string> & {
    options: NonNullable<ChartConfiguration<T, number[], string>['options']>;
  },
) {
  const canvas = ref<HTMLCanvasElement>();
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let chart: Chart<T, number[], string> | undefined;
  function draw() {
    chart?.destroy();
    if (!canvas.value) return;
    const css = getComputedStyle(canvas.value);
    const config = options({
      ink: css.getPropertyValue('--hint').trim(),
      grid: css.getPropertyValue('--line').trim(),
      paper: css.getPropertyValue('--paper').trim(),
    });
    Object.assign(config.options, {
      responsive: true,
      maintainAspectRatio: false,
      animation: motion.matches ? false : { duration: 320 },
    });
    chart = new Chart<T, number[], string>(canvas.value, config);
  }
  watch(canvas, draw, { flush: 'post' });
  onMounted(() => {
    dark.addEventListener('change', draw);
    motion.addEventListener('change', draw);
  });
  onBeforeUnmount(() => {
    dark.removeEventListener('change', draw);
    motion.removeEventListener('change', draw);
    chart?.destroy();
  });
  return { canvas, draw };
}
