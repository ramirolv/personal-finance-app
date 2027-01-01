<script setup lang="ts">
import { CircleAlert, Inbox, LoaderCircle, RotateCw } from '@lucide/vue';
defineProps<{ error?: string; loading?: boolean; message: string; retry?: boolean }>();
defineEmits<{ retry: [] }>();
</script>
<template>
  <div class="view-state" :role="error ? 'alert' : 'status'">
    <CircleAlert v-if="error" class="negative" aria-hidden="true" />
    <LoaderCircle v-else-if="loading" aria-hidden="true" class="motion-safe:animate-spin" />
    <Inbox v-else aria-hidden="true" />
    <span>{{ error || message }}</span>
    <button v-if="error && retry" type="button" @click="$emit('retry')">
      <RotateCw :size="16" aria-hidden="true" /> Reintentar
    </button>
    <slot />
  </div>
</template>
<style scoped>
.view-state {
  display: grid;
  justify-items: center;
  gap: 8px;
  text-align: center;
  padding: 24px 12px;
  color: var(--hint);
}
button {
  color: var(--ink);
  text-decoration: underline;
}
</style>
