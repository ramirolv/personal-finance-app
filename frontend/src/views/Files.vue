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
    const repeated = r.skipped ? ` Repetidos que no se agregan: ${r.skipped}.` : '';
    message.value = check
      ? r.imported
        ? `Todo bien. Movimientos listos para agregar: ${r.imported}.${repeated}`
        : `No hay movimientos nuevos.${repeated}`
      : `Movimientos agregados: ${r.imported}.${repeated}`;
    if (!check) await store.changed('Movimientos agregados');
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
      <h2>Guardar una copia</h2>
      <p>Descarga todos tus movimientos para abrirlos en Excel u otra hoja de cálculo.</p>
      <a class="row" download href="/api/csv/export"><Download />Descargar mis movimientos</a>
    </article>
    <article class="panel">
      <h2>Agregar muchos movimientos a la vez</h2>
      <form v-validate @submit.prevent="upload">
        <ol class="steps">
          <li>
            <b>Descarga la plantilla</b>
            <a href="/api/csv/template" download class="row"
              ><Download />Descargar plantilla con mis cuentas</a
            >
          </li>
          <li>
            <b>Llénala en Excel y guárdala como CSV</b>
            <p>Escribe un movimiento por fila: fecha, tipo, cuenta y monto.</p>
            <details>
              <summary>Ver cómo llenar cada columna</summary>
              <ul class="help">
                <li><b>fecha:</b> año-mes-día, por ejemplo 2026-12-25.</li>
                <li><b>tipo:</b> gasto, ingreso o transferencia.</li>
                <li><b>cuenta:</b> el nombre de una cuenta que ya exista.</li>
                <li><b>monto:</b> con punto decimal y sin separador de miles.</li>
                <li>
                  <b>Opcionales:</b> categoria, descripcion y, en transferencias, cuenta_destino y
                  monto_destino.
                </li>
                <li>Las tres últimas columnas son una guía con tus cuentas y categorías.</li>
                <li>
                  No se agrega una fila si ya existe otra con la misma fecha, tipo, cuenta, monto y
                  categoría, aunque cambie la descripción o el destino.
                </li>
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
                @change="
                  filename = ($event.target as HTMLInputElement).files?.[0]?.name ?? '';
                  preview = false;
                  message = '';
                  errors = [];
                  skipped = [];
                "
                accept=".csv,text/csv"
                required
            /></label>
            <button v-if="!preview" class="add" :disabled="busy" value="check">
              {{ busy ? 'Un momento…' : 'Revisar archivo' }}
            </button>
            <button v-else class="add" :disabled="busy" value="import">Agregar movimientos</button>
          </li>
        </ol>
      </form>
      <p role="status">{{ message }}</p>
      <details v-if="skipped.length">
        <summary>Ver filas repetidas</summary>
        {{ skipped.join(', ') }}
      </details>
      <ul>
        <li v-for="e in errors" :key="e.row">Fila {{ e.row }} · {{ e.errors.join(', ') }}</li>
      </ul>
    </article>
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
