<script setup lang="ts">
defineProps<{ label: string; name: string; options: Record<string, string> }>();
const value = defineModel<string>({ required: true });
</script>
<template>
  <div class="segmented" role="radiogroup" :aria-label="label">
    <label v-for="(text, key) in options" :key="key" :class="{ on: value === key }">
      <input v-model="value" type="radio" :name="name" :value="key" />{{ text }}
    </label>
  </div>
</template>
<style scoped>
.segmented {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 4px;
  background: var(--page);
  border-radius: 14px;
}
label {
  position: relative;
  display: grid;
  flex: 1 1 auto;
  place-items: center;
  min-height: 44px;
  padding: 6px 8px;
  border-radius: 11px;
  color: var(--ink);
  font-size: 0.9375rem;
  font-weight: 600;
  cursor: pointer;
}
label.on {
  background: var(--accent);
  color: white;
}
label:focus-within {
  outline: 3px solid #259b92;
  outline-offset: 2px;
}
input {
  position: absolute;
  width: 1px;
  height: 1px;
  min-height: 0;
  padding: 0;
  border: 0;
  opacity: 0;
}
</style>
