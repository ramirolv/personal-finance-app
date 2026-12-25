<script setup lang="ts">
import { computed, ref } from 'vue';
import { Settings2, Plus, X } from '@lucide/vue';
import { icons, labels } from './categoryIcons';
import { useFinance } from '../stores/finance';
import { api } from '../services/api';
import type { Category } from '../types';
const palette = [
  '#08795d',
  '#16737e',
  '#2972bc',
  '#5841b1',
  '#8356b3',
  '#b14079',
  '#ce404a',
  '#c05919',
  '#956a0c',
  '#526b81',
];
const props = defineProps<{ kind: Category['type']; initial: string | null }>();
const store = useFinance();
const list = computed(() => store.categories.filter((c) => c.type === props.kind));
const chosen = ref(props.initial ?? undefined);
const selected = computed(() => list.value.find((c) => c.id === chosen.value));
const modal = ref<HTMLDialogElement>(),
  draft = ref<Category>(),
  error = ref(''),
  busy = ref(false);
function edit(c?: Category) {
  draft.value = c
    ? { ...c }
    : { id: '', name: '', icon: 'tag', color: '#08795d', archived: false, type: props.kind };
  error.value = '';
}
async function save(archive = false) {
  if (!draft.value || busy.value) return;
  const { id, ...body } = draft.value;
  if (archive) body.archived = !body.archived;
  busy.value = true;
  try {
    const saved = await api<Category>(
      '/api/categories' + (id ? '/' + id : ''),
      id ? 'PUT' : 'POST',
      body,
    );
    store.categories = [...store.categories.filter((c) => c.id !== saved.id), saved].sort((a, b) =>
      a.name.localeCompare(b.name, 'es'),
    );
    if (!id) chosen.value = saved.id;
    if (saved.archived && chosen.value === id) chosen.value = undefined;
    store.revision++;
    draft.value = undefined;
    if (!id) modal.value?.close();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <div>
    <input type="hidden" v-if="selected" name="categoryId" :value="selected.id" />
    <div class="flex items-center justify-between">
      <b>Categoría</b
      ><button
        type="button"
        @click="
          draft = undefined;
          modal?.showModal();
        "
      >
        <Settings2 />Administrar
      </button>
    </div>
    <div class="grid grid-cols-4 gap-2">
      <button
        v-for="c in list.filter((c) => !c.archived || c.id === chosen)"
        type="button"
        :key="c.id"
        class="choice"
        :aria-pressed="c.id === chosen"
        @click="chosen = chosen === c.id ? undefined : c.id"
      >
        <span class="badge" :style="{ background: c.color }"><component :is="icons[c.icon]" /></span
        >{{ c.name }}
      </button>
      <button
        type="button"
        class="choice"
        @click="
          edit();
          modal?.showModal();
        "
      >
        <span class="badge"><Plus /></span>Nueva
      </button>
    </div>
    <Teleport to="body">
      <dialog ref="modal" aria-labelledby="cat-title" @cancel.prevent="!busy && modal?.close()">
        <div class="flex items-center justify-between">
          <h2 id="cat-title">Categorías de {{ kind === 'expense' ? 'gastos' : 'ingresos' }}</h2>
          <button type="button" aria-label="Cerrar" :disabled="busy" @click="modal?.close()">
            <X />
          </button>
        </div>
        <form v-validate v-if="draft" class="grid gap-4 mt-4" @submit.prevent="save()">
          <label>Nombre<input v-model.trim="draft.name" maxlength="60" required /></label>
          <div class="grid grid-cols-4 gap-2">
            <button
              v-for="(icon, key) in icons"
              :key="key"
              type="button"
              class="choice"
              :aria-label="labels[key]"
              :aria-pressed="draft.icon === key"
              @click="draft.icon = String(key)"
            >
              <span class="badge" :style="{ background: draft.color }"
                ><component :is="icon"
              /></span>
            </button>
          </div>
          <fieldset>
            <legend>Color</legend>
            <div class="grid grid-cols-5 gap-2 my-2">
              <button
                v-for="color in palette"
                type="button"
                :key="color"
                :aria-label="'Color ' + color"
                :aria-pressed="draft.color === color"
                class="choice"
                @click="draft.color = color"
              >
                <span class="badge" :style="{ background: color }">{{
                  draft.color === color ? '✓' : ''
                }}</span>
              </button>
            </div>
            <label
              >Color personalizado<input
                v-model="draft.color"
                maxlength="7"
                required
                pattern="#[0-9A-Fa-f]{6}"
                placeholder="#08795d"
            /></label>
          </fieldset>
          <small v-if="draft.id">El cambio de nombre se aplicará también al historial.</small>
          <p v-if="error" role="alert">{{ error }}</p>
          <button type="submit" class="add" :disabled="busy">Guardar categoría</button>
          <button v-if="draft.id" type="button" :disabled="busy" @click="save(true)">
            {{ draft.archived ? 'Reactivar' : 'Archivar' }}
          </button>
          <button type="button" :disabled="busy" @click="draft = undefined">Volver</button>
        </form>
        <div v-else class="grid gap-2 mt-4">
          <button class="add" type="button" @click="edit()">Nueva categoría</button>
          <button v-for="c in list" :key="c.id" class="row" type="button" @click="edit(c)">
            <span class="badge" :style="{ background: c.color }"
              ><component :is="icons[c.icon]" /></span
            >{{ c.name }} {{ c.archived ? '· Archivada' : '' }}
          </button>
        </div>
      </dialog>
    </Teleport>
  </div>
</template>
<style scoped>
.choice {
  flex-direction: column;
  justify-content: start;
  overflow-wrap: anywhere;
  padding: 6px 2px;
  font-size: 12px;
  border-radius: 14px;
}
.choice[aria-pressed='true'] {
  background: var(--wash);
  outline: 2px solid var(--ink);
}
</style>
