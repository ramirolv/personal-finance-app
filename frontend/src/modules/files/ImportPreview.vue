<script setup lang="ts">
import { computed, ref } from 'vue';
import { money, types, type ImportItem, type ImportPreview } from '../../shared/types';
const props = defineProps<{ result: ImportPreview }>();
const chosen = defineModel<number[]>({ required: true });
const fresh = computed(() => props.result.items.filter((i) => !i.repeated));
const repeated = computed(() => props.result.items.filter((i) => i.repeated));
const PAGE = 20;
const shown = ref(PAGE),
  shownRepeated = ref(PAGE);
const day = (date: string) =>
  new Date(date + 'T12:00:00').toLocaleDateString('es-GT', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
const title = (i: ImportItem) => i.category || types[i.type];
const place = (i: ImportItem) => i.account + (i.destination ? ' → ' + i.destination : '');
function toggleAll(event: Event) {
  chosen.value = (event.target as HTMLInputElement).checked ? repeated.value.map((i) => i.row) : [];
}
</script>
<template>
  <div class="grid gap-4">
    <div v-if="result.errorCount" class="notice" role="alert">
      <b>Filas por corregir: {{ result.errorCount }}</b>
      <p>Corrígelas en tu archivo y vuelve a subirlo. Todavía no se agregó nada.</p>
      <ul>
        <li v-for="e in result.errors" :key="e.row">
          <b>Fila {{ e.row }}:</b> {{ e.errors.join('; ') }}
        </li>
      </ul>
      <p v-if="result.errorCount > result.errors.length">
        Se muestran las primeras {{ result.errors.length }}.
      </p>
    </div>
    <div v-if="result.newCategories.length" class="notice">
      <b>Categorías que se van a crear</b>
      <p>{{ result.newCategories.map((c) => c.name).join(', ') }}</p>
      <small>Si alguna es un error de escritura, corrígela en el archivo antes de seguir.</small>
    </div>
    <p v-if="result.dayFirst" class="notice">
      Leímos las fechas como día/mes/año. Revisa que estén bien.
    </p>
    <fieldset v-if="repeated.length" class="notice">
      <legend class="sr-only">Posibles repetidos</legend>
      <b>Posibles repetidos: {{ repeated.length }}</b>
      <p>No se agregarán, a menos que los marques.</p>
      <label v-if="repeated.length > 1" class="check"
        ><input
          type="checkbox"
          :checked="chosen.length === repeated.length"
          @change="toggleAll"
        /><b>Marcar todos</b></label
      >
      <label v-for="i in repeated.slice(0, shownRepeated)" :key="i.row" class="check">
        <input v-model="chosen" type="checkbox" :value="i.row" />
        <span class="grow"
          ><b>{{ title(i) }}</b> {{ money(i.amount, i.currency) }}
          <small
            >{{ day(i.date) }} · {{ place(i)
            }}{{ i.description ? ' · ' + i.description : '' }}</small
          >
          <small
            >Fila {{ i.row }}:
            {{ i.repeated === 'history' ? 'ya lo tienes registrado' : 'igual a otra fila' }}</small
          ></span
        >
      </label>
      <button v-if="shownRepeated < repeated.length" type="button" @click="shownRepeated += PAGE">
        Ver más repetidos
      </button>
    </fieldset>
    <div v-if="fresh.length">
      <b>Movimientos nuevos: {{ fresh.length }}</b>
      <ul>
        <li v-for="i in fresh.slice(0, shown)" :key="i.row" class="item">
          <span
            ><b>{{ title(i) }}</b
            ><small
              >{{ day(i.date) }} · {{ place(i)
              }}{{ i.description ? ' · ' + i.description : '' }}</small
            ></span
          >
          <strong>{{ money(i.amount, i.currency) }}</strong>
        </li>
      </ul>
      <button v-if="shown < fresh.length" type="button" class="w-full" @click="shown += PAGE">
        Ver más movimientos
      </button>
    </div>
  </div>
</template>
<style scoped>
.notice {
  display: grid;
  gap: 6px;
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--page);
}
.check {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  color: var(--ink);
  font-size: 1rem;
  cursor: pointer;
}
.check input {
  flex: none;
  width: 24px;
  height: 24px;
  min-height: 0;
  padding: 0;
  appearance: auto;
  accent-color: var(--accent);
}
.item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
}
.item + .item {
  border-top: 1px solid var(--line);
}
.item strong {
  flex: none;
  white-space: nowrap;
}
</style>
