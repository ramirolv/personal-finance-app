<script setup lang="ts">
import { useInfiniteScroll } from '../composables/useInfiniteScroll';
import ViewState from './ViewState.vue';
defineProps<{ error: string; loading: boolean; more: boolean; message: string; retry?: boolean }>();
const emit = defineEmits<{ load: [] }>();
const sentinel = useInfiniteScroll(async () => emit('load'));
</script>
<template>
  <ViewState
    v-if="error || loading"
    :error="error"
    :loading="loading"
    :message="message"
    :retry="retry"
    @retry="emit('load')"
  />
  <button v-else-if="more" ref="sentinel" class="w-full" type="button" @click="emit('load')">
    Cargar más
  </button>
  <slot v-else />
</template>
