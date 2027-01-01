<script setup lang="ts">
import { ref, watch } from 'vue';
import { CreditCard, Wallet } from '@lucide/vue';
import { validLogo } from '../../../../src/shared/logo';

const props = defineProps<{ url?: string; type: string; size?: number }>();
const loaded = ref(false);
const failed = ref(false);
watch(() => props.url, () => {
  loaded.value = false;
  failed.value = false;
});
</script>

<template>
  <img
    v-if="url && validLogo(url) && !failed"
    v-show="loaded"
    :key="url"
    :src="url"
    alt=""
    referrerpolicy="no-referrer"
    :width="size ?? 40"
    :height="size ?? 40"
    @load="loaded = true"
    @error="failed = true; loaded = false"
  />
  <template v-if="!loaded">
    <CreditCard v-if="type === 'credit'" aria-hidden="true" />
    <Wallet v-else aria-hidden="true" />
  </template>
</template>

<style scoped>
img {
  flex: none;
  aspect-ratio: 1;
  object-fit: contain;
  border-radius: 50%;
  background: white;
  padding: 3px;
}
</style>
