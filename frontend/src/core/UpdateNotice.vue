<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';

const available = ref(false);
let registration: ServiceWorkerRegistration | undefined;
let applying = false;
let timer: number | undefined;

function check() {
  if (navigator.onLine && !document.hidden && !registration?.installing) {
    // Una conexión intermitente no debe impedir el uso de la copia local.
    void registration?.update().catch(() => {});
  }
}

function watchInstallation() {
  const worker = registration?.installing;
  worker?.addEventListener('statechange', () => {
    if (worker.state === 'installed' && navigator.serviceWorker.controller)
      available.value = true;
  });
}

function controllerChanged() {
  // Otra pestaña puede haber activado la actualización mientras se edita aquí.
  if (applying) location.reload();
  else available.value = true;
}

function applyUpdate() {
  if (!registration?.waiting) return location.reload();
  applying = true;
  registration.waiting.postMessage({ type: 'SKIP_WAITING' });
}

onMounted(async () => {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  registration = await navigator.serviceWorker
    .register('/service-worker.js', { updateViaCache: 'none' })
    .catch(() => undefined);
  if (!registration) return;
  available.value = Boolean(registration.waiting && navigator.serviceWorker.controller);
  registration.addEventListener('updatefound', watchInstallation);
  watchInstallation();
  navigator.serviceWorker.addEventListener('controllerchange', controllerChanged);
  document.addEventListener('visibilitychange', check);
  window.addEventListener('online', check);
  timer = window.setInterval(check, 60 * 60 * 1000);
});

onUnmounted(() => {
  window.clearInterval(timer);
  registration?.removeEventListener('updatefound', watchInstallation);
  navigator.serviceWorker?.removeEventListener('controllerchange', controllerChanged);
  document.removeEventListener('visibilitychange', check);
  window.removeEventListener('online', check);
});
</script>

<template>
  <div v-if="available" role="status" class="toast z-50">
    Nueva versión disponible
    <button type="button" @click="applyUpdate">Actualizar</button>
    <button type="button" @click="available = false">Después</button>
  </div>
</template>
