<script setup lang="ts">
import { ref } from 'vue';
import { Download, FileUp } from '@lucide/vue';
import { api, ApiError } from '../services/api';
import { useFinance } from '../stores/finance';
const filename = ref('');
const store = useFinance(),
  preview = ref(false),
  skipped = ref<number[]>([]),
  busy = ref(false),
  message = ref(''),
  errors = ref<ApiError['rows']>([]);
async function upload(event: SubmitEvent) {
  const check = (event.submitter as HTMLButtonElement).value === 'check';
  if (!check && !preview.value) return;
  preview.value = false;
  skipped.value = [];
  busy.value = true;
  errors.value = [];
  message.value = '';
  try {
    const r = await api<{ imported: number; skipped: number; rows: number; skippedRows: number[] }>(
      '/api/csv/import' + (check ? '?dryRun=true' : ''),
      'POST',
      new FormData(event.target as HTMLFormElement),
    );
    skipped.value = r.skippedRows;
    preview.value = check && r.imported > 0;
    message.value =
      (check ? 'Se importarían ' : 'Importados ') +
      r.imported +
      ' de ' +
      r.rows +
      ' · Omitidos ' +
      r.skipped;
    if (!check) await store.changed('Importación completada');
  } catch (e) {
    message.value = (e as Error).message;
    if (e instanceof ApiError) errors.value = e.rows;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <section>
    <h1>Archivos</h1>
    <article class="panel">
      <h2>Exportar</h2>
      <a class="row" download href="/api/csv/export"><Download />Descargar movimientos.csv</a>
    </article>
    <article class="panel">
      <h2>Importar CSV</h2>
      <a href="/api/csv/template" download class="row"
        ><Download />Descargar plantilla personalizada</a
      >
      <p>
        Completa las primeras ocho columnas. Las tres últimas contienen tus cuentas y categorías
        activas como referencia.
      </p>
      <p>
        Usa las columnas fecha (AAAA-MM-DD), tipo (gasto, ingreso o transferencia), cuenta y monto.
        Las cuentas deben existir.
      </p>
      <p>Opcionales: cuenta_destino, monto_destino, categoria y descripcion.</p>
      <p>
        Se omiten coincidencias por fecha, tipo, cuenta de origen, monto y categoría. El destino y
        la descripción no distinguen duplicados.
      </p>
      <form v-validate @submit.prevent="upload" class="grid gap-3 mt-4">
        <label class="file-field"
          ><span class="flex items-center gap-3"
            ><FileUp />{{ filename || 'Elegir archivo CSV' }}</span
          ><input
            class="sr-only"
            name="file"
            type="file"
            :disabled="busy"
            @change="
              filename = ($event.target as HTMLInputElement).files?.[0]?.name ?? '';
              preview = false;
              message = '';
              errors = [];
              skipped = [];
            "
            accept=".csv,text/csv"
            required /></label
        ><button :disabled="busy" value="check">Validar sin guardar</button
        ><button class="add" :disabled="busy || !preview" value="import">Importar</button>
      </form>
      <p role="status">{{ message }}</p>
      <details v-if="skipped.length">
        <summary>Filas duplicadas</summary>
        {{ skipped.join(', ') }}
      </details>
      <ul>
        <li v-for="e in errors" :key="e.row">Fila {{ e.row }} · {{ e.errors.join(', ') }}</li>
      </ul>
    </article>
  </section>
</template>
