<script setup lang="ts">
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Scale } from '@lucide/vue';
import { icons } from './categoryIcons';
import type { Category, Entry } from '../../shared/types';

defineProps<{ category?: Category; kind: Entry['kind']; color?: string }>();
const fallback = {
  income: ArrowDownLeft,
  expense: ArrowUpRight,
  transfer: ArrowLeftRight,
  adjustment: Scale,
};
</script>
<template>
  <span class="badge" aria-hidden="true" :style="{ background: color ?? category?.color }">
    <component :is="icons[category?.icon ?? ''] ?? fallback[kind]" />
  </span>
</template>
