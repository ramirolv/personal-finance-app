<script setup lang="ts">
import { ref } from 'vue';
defineProps<{ subject: string }>();
const emit = defineEmits(['accept']);
defineOptions({ inheritAttrs: false });
const dialog = ref<HTMLDialogElement>();
</script>
<template>
  <button type="button" v-bind="$attrs" @click="dialog?.showModal()">Borrar</button>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="delete-title">
      <h2 id="delete-title">¿Borrar {{ subject }}?</h2>
      <p>Esta acción no se puede deshacer.</p>
      <div class="flex justify-end gap-5 mt-5">
        <button autofocus @click="dialog?.close()">Cancelar</button>
        <button
          class="danger"
          @click="
            dialog?.close();
            emit('accept');
          "
        >
          Borrar
        </button>
      </div>
    </dialog>
  </Teleport>
</template>
