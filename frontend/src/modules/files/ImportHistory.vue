<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { api, ApiError } from '../../core/http/api';
import { useFinance } from '../../core/state/finance';
import { useSync } from '../../core/sync/sync';
import type { ImportRecord } from '../../shared/types';
const store = useFinance(),
  sync = useSync();
const list = ref<ImportRecord[]>([]),
  selected = ref<ImportRecord>(),
  dialog = ref<HTMLDialogElement>(),
  busy = ref(false),
  message = ref('');
const count = (n: number) => (n === 1 ? '1 movimiento' : `${n} movimientos`);
const when = (date: string) =>
  new Date(date).toLocaleString('es-GT', { dateStyle: 'medium', timeStyle: 'short' });
async function load() {
  try {
    list.value = await api<ImportRecord[]>('/api/csv/imports');
  } catch {
    // Sin conexión no se puede consultar ni deshacer: la sección no se muestra.
    list.value = [];
  }
}
// Editar, borrar o importar cambia lo que queda de cada importación.
watch([() => store.revision, () => sync.local.offline, () => sync.local.snapshotVersion], load, {
  immediate: true,
});
async function ask(item: ImportRecord) {
  message.value = '';
  selected.value = item;
  await nextTick();
  dialog.value?.showModal();
}
async function undo() {
  dialog.value?.close();
  if (busy.value || !selected.value) return;
  busy.value = true;
  try {
    const r = await api<{ deleted: number }>('/api/csv/imports/' + selected.value.id, 'DELETE');
    message.value = `Importación deshecha. Movimientos borrados: ${r.deleted}.`;
    await store.changed('Importación deshecha');
  } catch (e) {
    message.value =
      e instanceof ApiError || (e as Error).message.startsWith('Sincroniza')
        ? (e as Error).message
        : 'No se pudo confirmar. Revisa tu conexión y la lista antes de repetirlo.';
    await load();
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <article v-if="list.length || message" class="panel">
    <h2>Importaciones recientes</h2>
    <p v-if="list.length">Si subiste un archivo por error, puedes quitar todos sus movimientos.</p>
    <ul>
      <li v-for="i in list" :key="i.id" class="item">
        <span
          ><b>{{ i.filename }}</b
          ><small
            >{{ when(i.createdAt) }} ·
            {{
              i.remaining < i.total ? `quedan ${i.remaining} de ${i.total}` : count(i.total)
            }}</small
          ></span
        >
        <button
          type="button"
          :disabled="busy"
          :aria-label="`Deshacer ${i.filename}, ${when(i.createdAt)}`"
          @click="ask(i)"
        >
          Deshacer
        </button>
      </li>
    </ul>
    <p role="status">{{ message }}</p>
    <Teleport to="body">
      <dialog ref="dialog" aria-labelledby="undo-title">
        <template v-if="selected">
          <h2 id="undo-title">¿Deshacer esta importación?</h2>
          <p class="name">
            Se borrarán <b>{{ count(selected.remaining) }}</b> de «{{ selected.filename }}» y se
            actualizarán tus saldos.
          </p>
          <p v-if="selected.edited">
            <b>Cambios tuyos:</b> editaste {{ count(selected.edited) }} después de importar. Esos
            cambios también se borrarán.
          </p>
          <p v-if="selected.adjusted">
            <b>Revisa tus saldos:</b> después de importar ajustaste el saldo de una de estas
            cuentas. Ese ajuste se conserva.
          </p>
          <p>No se puede recuperar, pero puedes volver a subir el archivo.</p>
          <div class="flex justify-end gap-5 mt-5">
            <button autofocus type="button" @click="dialog?.close()">Cancelar</button>
            <button type="button" class="danger" @click="undo">
              Borrar {{ count(selected.remaining) }}
            </button>
          </div>
        </template>
      </dialog>
    </Teleport>
  </article>
</template>
<style scoped>
dialog p {
  margin-top: 10px;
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
.item span {
  min-width: 0;
}
.item b,
.name {
  overflow-wrap: anywhere;
}
.item button {
  flex: none;
}
</style>
