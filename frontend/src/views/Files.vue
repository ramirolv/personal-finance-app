<script setup lang="ts">
import { computed, ref } from 'vue';
import { Download, FileUp } from '@lucide/vue';
import ExportPanel from '../components/ExportPanel.vue';
import ImportHistory from '../components/ImportHistory.vue';
import ImportPreviewPanel from '../components/ImportPreview.vue';
import { api, ApiError } from '../services/api';
import { useFinance } from '../stores/finance';
import type { ImportPreview } from '../types';
const store = useFinance();
const filename = ref(''),
  preview = ref<ImportPreview>(),
  chosen = ref<number[]>([]),
  busy = ref(false),
  message = ref(''),
  errors = ref<ApiError['rows']>([]);
const total = computed(() => (preview.value?.imported ?? 0) + chosen.value.length);
function clear() {
  preview.value = undefined;
  chosen.value = [];
  message.value = '';
  errors.value = [];
}
// Vaciar el campo permite volver a elegir el mismo archivo después de corregirlo.
function reset(event: Event) {
  (event.target as HTMLInputElement).value = '';
  filename.value = '';
  clear();
}
async function upload(event: SubmitEvent) {
  if (busy.value) return;
  const form = new FormData(event.target as HTMLFormElement);
  const saving = !!preview.value;
  if (saving && (!total.value || preview.value!.errorCount)) return;
  if (chosen.value.length) form.append('include', chosen.value.join(','));
  busy.value = true;
  message.value = '';
  errors.value = [];
  try {
    if (saving) {
      const r = await api<{ imported: number; skipped: number }>('/api/csv/import', 'POST', form);
      clear();
      message.value =
        `Movimientos agregados: ${r.imported}.` +
        (r.skipped ? ` Repetidos que no se agregaron: ${r.skipped}.` : '');
      await store.changed('Movimientos agregados');
    } else {
      preview.value = await api<ImportPreview>('/api/csv/import?dryRun=true', 'POST', form);
      if (!preview.value.items.length) message.value = 'Ninguna fila se pudo leer.';
    }
  } catch (e) {
    message.value =
      e instanceof ApiError
        ? e.message
        : 'No se pudo leer el archivo. Si lo cambiaste, vuelve a elegirlo.';
    if (e instanceof ApiError) errors.value = e.rows;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section>
    <h1>Archivos</h1>
    <ExportPanel />
    <article class="panel">
      <h2>Agregar muchos movimientos a la vez</h2>
      <form v-validate @submit.prevent="upload">
        <ol class="steps">
          <li>
            <b>Descarga la plantilla</b>
            <a href="/api/csv/template" download class="row"
              ><Download />Descargar plantilla de Excel</a
            >
          </li>
          <li>
            <b>Llénala y guárdala</b>
            <p>
              Escribe un movimiento por fila. El tipo, la cuenta y la categoría se eligen de una
              lista.
            </p>
            <details>
              <summary>Ver cómo llenar cada columna</summary>
              <ul class="help">
                <li><b>fecha:</b> día/mes/año, por ejemplo 25/12/2026.</li>
                <li><b>tipo:</b> gasto, ingreso o transferencia.</li>
                <li><b>cuenta:</b> el nombre de una cuenta que ya tengas.</li>
                <li><b>monto:</b> por ejemplo 45.50 o Q1,234.50.</li>
                <li>
                  <b>Opcionales:</b> categoría y descripción. En transferencias, llena también la
                  cuenta destino; el monto destino solo si las monedas son distintas.
                </li>
                <li>La hoja Ejemplos muestra un caso de cada tipo.</li>
                <li>También puedes subir un archivo CSV con las mismas columnas.</li>
              </ul>
            </details>
          </li>
          <li>
            <b>Sube el archivo y revísalo</b>
            <label class="file-field"
              ><span class="flex items-center gap-3"
                ><FileUp />{{ filename || 'Elegir archivo' }}</span
              ><input
                class="sr-only"
                name="file"
                type="file"
                :disabled="busy"
                @click="reset"
                @change="filename = ($event.target as HTMLInputElement).files?.[0]?.name ?? ''"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                required
            /></label>
            <button v-if="!preview" class="add" :disabled="busy">
              {{ busy ? 'Un momento…' : 'Revisar archivo' }}
            </button>
            <template v-else>
              <ImportPreviewPanel v-model="chosen" :result="preview" />
              <button v-if="!preview.errorCount" class="add" :disabled="busy || !total">
                {{
                  busy
                    ? 'Agregando…'
                    : total
                      ? 'Agregar movimientos: ' + total
                      : 'No hay nada nuevo que agregar'
                }}
              </button>
            </template>
          </li>
        </ol>
      </form>
      <p role="status">{{ message }}</p>
      <ul>
        <li v-for="e in errors" :key="e.row">Fila {{ e.row }} · {{ e.errors.join(', ') }}</li>
      </ul>
    </article>
    <ImportHistory />
  </section>
</template>
<style scoped>
.steps {
  counter-reset: step;
  display: grid;
  gap: 22px;
  margin-top: 14px;
}
.steps > li {
  min-width: 0;
  grid-template-columns: minmax(0, 1fr);
  counter-increment: step;
  position: relative;
  display: grid;
  gap: 8px;
  padding-left: 44px;
}
.steps > li::before {
  content: counter(step);
  position: absolute;
  left: 0;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: var(--wash);
  font-weight: 700;
}
.steps .row {
  padding: 4px 0;
  text-align: left;
}
.help {
  display: grid;
  gap: 6px;
  list-style: disc;
  padding-left: 18px;
}
</style>
