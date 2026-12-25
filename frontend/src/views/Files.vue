<script setup lang="ts">
import { ref } from 'vue';
import { Download } from '@lucide/vue';
import { api, ApiError } from '../services/api';
import { useFinance } from '../stores/finance';
const store = useFinance(),
  busy = ref(false),
  message = ref(''),
  errors = ref<ApiError['rows']>([]);
async function upload(event: SubmitEvent) {
  const check = (event.submitter as HTMLButtonElement).value === 'check';
  busy.value = true;
  errors.value = [];
  message.value = '';
  try {
    const r = await api<{ imported: number; skipped: number; rows: number }>(
      '/api/csv/import' + (check ? '?dryRun=true' : ''),
      'POST',
      new FormData(event.target as HTMLFormElement),
    );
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
      <p>
        Usa las columnas fecha (AAAA-MM-DD), tipo (gasto, ingreso o transferencia), cuenta y monto.
        Las cuentas deben existir.
      </p>
      <p>Opcionales: id, cuenta_destino, monto_destino, categoria y descripcion.</p>
      <form @submit.prevent="upload" class="grid gap-3 mt-4">
        <label>Archivo<input name="file" type="file" accept=".csv,text/csv" required /></label
        ><button :disabled="busy" value="check">Validar sin guardar</button
        ><button class="add" :disabled="busy" value="import">Importar</button>
      </form>
      <p role="status">{{ message }}</p>
      <ul>
        <li v-for="e in errors" :key="e.row">Fila {{ e.row }} · {{ e.errors.join(', ') }}</li>
      </ul>
    </article>
  </section>
</template>
