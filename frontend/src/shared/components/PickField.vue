<script setup lang="ts">
import { computed, ref, nextTick } from 'vue';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Check, X } from '@lucide/vue';
import { today } from '../types';
const props = defineProps<{
  label: string;
  name?: string;
  options?: Record<string, string>;
  mode?: 'date' | 'month';
  disabled?: boolean;
  clearable?: boolean;
  compact?: boolean;
  max?: string;
}>();
const value = defineModel<string>({ required: true });
const popup = ref<HTMLDialogElement>();
const query = ref('');
const choices = computed(() =>
  Object.entries(props.options ?? {}).filter(([, label]) =>
    label.toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
);
const year = ref(0),
  month = ref(1);
const pad = (n: number) => String(n).padStart(2, '0');
const period = computed(() => year.value + '-' + pad(month.value));
const months = Array.from({ length: 12 }, (_, i) =>
  new Date(2020, i, 1).toLocaleDateString('es-GT', { month: 'long' }),
);
const days = computed(() => new Date(year.value, month.value, 0).getDate());
const offset = computed(() => (new Date(year.value, month.value - 1, 1).getDay() + 6) % 7);
const caption = computed(() => {
  if (!props.mode) return props.options?.[value.value] ?? 'Seleccionar';
  if (!value.value) return 'Elegir fecha';
  const [y, m, d] = value.value.split('-');
  return d ? [d, m, y].join('/') : months[Number(m) - 1] + ' ' + y;
});
async function open() {
  query.value = '';
  const parts = (value.value || today()).split('-');
  year.value = Number(parts[0]);
  month.value = Number(parts[1]);
  await nextTick();
  popup.value?.showModal();
  popup.value?.querySelector('.choices [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
}
function move(step: number) {
  const date = new Date(year.value, month.value - 1 + step, 1);
  if (date.getFullYear() < 1900 || date.getFullYear() > 2199) return;
  year.value = date.getFullYear();
  month.value = date.getMonth() + 1;
}
function choose(key: string) {
  value.value = key;
  popup.value?.close();
}
</script>
<template>
  <div class="pick" :class="{ compact }">
    <span v-if="!compact">{{ label }}</span>
    <input v-if="name && !disabled" type="hidden" :name="name" :value="value" />
    <button
      type="button"
      class="pick-trigger"
      :disabled="disabled"
      aria-haspopup="dialog"
      :aria-label="label + ' · ' + caption"
      @click="open"
    >
      <span class="truncate">{{ caption }}</span><CalendarDays v-if="mode" /><ChevronDown v-else />
    </button>
    <Teleport to="body">
      <dialog ref="popup" class="picker" :aria-label="label">
        <div class="flex items-center justify-between">
          <h2>{{ label }}</h2>
          <button type="button" aria-label="Cerrar" @click="popup?.close()"><X /></button>
        </div>
        <template v-if="mode">
          <div class="flex items-center justify-between my-3">
            <button type="button" aria-label="Anterior" @click="move(mode === 'month' ? -12 : -1)">
              <ChevronLeft />
            </button>
            <b class="capitalize">{{ mode === 'date' ? months[month - 1] : '' }} {{ year }}</b>
            <button type="button" aria-label="Siguiente" @click="move(mode === 'month' ? 12 : 1)">
              <ChevronRight />
            </button>
          </div>
          <div v-if="mode === 'month'" class="grid grid-cols-3 gap-1">
            <button
              v-for="(text, i) in months"
              :key="text"
              type="button"
              :disabled="!!max && year + '-' + pad(i + 1) > max"
              :aria-pressed="value === year + '-' + pad(i + 1)"
              @click="choose(year + '-' + pad(i + 1))"
            >
              {{ text.slice(0, 3) }}
            </button>
          </div>
          <div v-else class="grid grid-cols-7 text-center">
            <small v-for="w in ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do']" :key="w">{{ w }}</small>
            <span v-for="i in offset" :key="'blank' + i" />
            <button
              v-for="n in days"
              :key="n"
              type="button"
              :aria-pressed="value === period + '-' + pad(n)"
              @click="choose(period + '-' + pad(n))"
            >
              {{ n }}
            </button>
          </div>
          <div class="flex justify-between mt-3">
            <button type="button" @click="choose(mode === 'month' ? today().slice(0, 7) : today())">
              {{ mode === 'month' ? 'Mes actual' : 'Hoy' }}
            </button>
            <button v-if="clearable" type="button" @click="choose('')">Quitar fecha</button>
          </div>
        </template>
        <template v-else>
          <input
            v-if="Object.keys(options ?? {}).length > 8"
            v-model="query"
            placeholder="Buscar…"
            aria-label="Buscar opción"
            autocomplete="off"
          />
          <div class="choices">
            <button
              v-for="[key, text] in choices"
              :key="key"
              type="button"
              :aria-pressed="value === key"
              @click="choose(key)"
            >
              {{ text }}<Check v-if="value === key" />
            </button>
            <small v-if="!choices.length">Sin opciones disponibles</small>
          </div>
        </template>
      </dialog>
    </Teleport>
  </div>
</template>
<style scoped>
.pick {
  min-width: 0;
  display: grid;
  gap: 5px;
  color: var(--hint);
  font-size: 0.875rem;
}
.pick-trigger {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 12px;
  min-height: 46px;
  padding: 9px 11px;
  color: var(--ink);
  background: var(--paper);
  justify-content: space-between;
  font-size: 1rem;
  font-weight: 400;
  min-width: 0;
}
.compact .pick-trigger {
  width: 100%;
  border: 0;
  background: transparent;
  font-size: 0.9375rem;
  font-weight: 600;
  padding: 4px;
  gap: 4px;
}
.compact:first-of-type {
  margin-left: auto;
}
.picker button {
  border-radius: 12px;
}
.picker button[aria-pressed='true'] {
  background: var(--accent);
  color: white;
}
.choices {
  max-height: 55dvh;
  overflow: auto;
  margin-top: 12px;
}
.choices button {
  display: flex;
  justify-content: space-between;
  width: 100%;
  text-align: left;
  padding: 10px 14px;
}
</style>
