<script setup lang="ts">
import { ref, watch, defineAsyncComponent, onErrorCaptured } from 'vue';
import { House, ArrowLeftRight, Plus, Wallet, Files, LogOut } from '@lucide/vue';
import { useFinance } from './stores/finance';
import { api, ApiError } from './services/api';
import { Button } from './components/ui';
const Editor = defineAsyncComponent(() => import('./components/Editor.vue'));
const store = useFinance();
const links = [
  ['/', 'Resumen', House],
  ['/movimientos', 'Actividad', ArrowLeftRight],
  ['/cuentas', 'Cuentas', Wallet],
  ['/archivos', 'Archivos', Files],
] as const;
const ready = ref(false),
  pending = ref(true),
  error = ref(''),
  offline = ref(!navigator.onLine);
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('finanzas-session') : null;
async function logoutSafe() {
  try {
    await logout();
  } catch {
    store.notice = 'No se pudo cerrar la sesión. Reintenta con conexión.';
  }
}
function lock() {
  ready.value = false;
  store.$reset();
  error.value = '';
}
if (channel) channel.onmessage = lock;
window.addEventListener('expired', lock);
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
window.addEventListener('offline', () => (offline.value = true));
window.addEventListener('online', () => {
  offline.value = false;
  if (!ready.value) void start();
});
async function start(event?: Event) {
  pending.value = true;
  error.value = '';
  try {
    if (event) {
      const form = event.target as HTMLFormElement;
      const data = new FormData(form);
      const bytes = new TextEncoder().encode(data.get('username') + ':' + data.get('password'));
      await api('/auth/login', 'POST', undefined, 'Basic ' + btoa(String.fromCharCode(...bytes)));
      form.reset();
    }
    await store.load();
    ready.value = true;
  } catch (e) {
    if (event || !(e instanceof ApiError && e.status === 401))
      error.value = e instanceof ApiError ? e.message : 'No se pudo conectar. Inténtalo de nuevo.';
  } finally {
    pending.value = false;
  }
}
async function logout() {
  await api('/auth/logout', 'POST');
  channel?.postMessage('logout');
  lock();
}
onErrorCaptured((e) => {
  store.notice = e instanceof ApiError ? e.message : 'No se pudo completar la operación.';
  return false;
});
watch(
  () => store.notice,
  (msg, _, cleanup) => {
    if (msg) {
      const timer = setTimeout(() => (store.notice = ''), 4000);
      cleanup(() => clearTimeout(timer));
    }
  },
);
void start();
</script>
<template>
  <p v-if="offline" role="status" class="bg-amber-100 text-amber-950 text-center p-2">
    Sin conexión. Los datos requieren internet.
  </p>
  <div v-if="!ready" class="access">
    <form
      class="panel grid gap-5 w-full max-w-sm"
      @submit.prevent="start"
      method="post"
      action="/auth/login"
    >
      <strong class="brand">Finanzas</strong>
      <h1>Iniciar sesión</h1>
      <label
        >Usuario<input name="username" autocomplete="username" autocapitalize="none" required
      /></label>
      <label
        >Contraseña<input type="password" name="password" autocomplete="current-password" required
      /></label>
      <p role="alert" v-if="error">{{ error }}</p>
      <Button type="submit" :disabled="pending">{{ pending ? 'Conectando…' : 'Entrar' }}</Button>
    </form>
  </div>
  <div v-else class="shell">
    <header>
      <strong class="brand">Finanzas</strong>
      <nav aria-label="Principal">
        <RouterLink v-for="[to, text, icon] in links" :key="to" :to="to"
          ><component :is="icon" />{{ text }}</RouterLink
        >
        <button class="add" aria-label="Nuevo movimiento" @click="store.movement()">
          <Plus /><span class="hidden md:inline">Movimiento</span>
        </button>
      </nav>
      <button aria-label="Cerrar sesión" title="Cerrar sesión" class="logout" @click="logoutSafe">
        <LogOut /><span class="hidden md:inline">Cerrar sesión</span>
      </button>
    </header>
    <main><RouterView /></main>
    <Editor v-if="store.editor" :editor="store.editor" />
    <p role="status" class="toast" v-if="store.notice && !store.editor">{{ store.notice }}</p>
  </div>
</template>
