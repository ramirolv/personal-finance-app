<script setup lang="ts">
import { ref, watch, defineAsyncComponent, onErrorCaptured } from 'vue';
import { UserRound, House, ArrowLeftRight, Plus, Wallet, Files, LogOut } from '@lucide/vue';
import { useFinance } from './stores/finance';
import { api, ApiError } from './services/api';
import { Button } from './components/ui';
const Profile = defineAsyncComponent(() => import('./components/Profile.vue'));
const profile = ref(false);
const me = ref<{ username: string; role: string }>();
const Editor = defineAsyncComponent(() => import('./components/Editor.vue'));
const store = useFinance();
const links = [
  ['/', 'Resumen', House],
  ['/movimientos', 'Actividad', ArrowLeftRight],
  ['/cuentas', 'Cuentas', Wallet],
  ['/archivos', 'Archivos', Files],
] as const;
const setup = ref<{ pending: boolean; requiresCode: boolean }>();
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
  profile.value = false;
  me.value = undefined;
  store.$reset();
  error.value = '';
}
if (channel)
  channel.onmessage = () => {
    lock();
    if (setup.value) setup.value.pending = false;
  };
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
    if (!event) {
      setup.value = await api('/auth/setup');
      if (setup.value?.pending) return;
    }
    if (event) {
      const form = event.target as HTMLFormElement;
      const data = new FormData(form);
      const credentials = { username: data.get('username'), password: data.get('password') };
      if (setup.value?.pending) {
        if (credentials.password !== data.get('confirm')) {
          error.value = 'Las contraseñas no coinciden.';
          return;
        }
        await api('/auth/setup', 'POST', { ...credentials, code: data.get('code') ?? undefined });
        setup.value.pending = false;
      }
      await api('/auth/login', 'POST', credentials);
      channel?.postMessage('login');
      form.reset();
    }
    me.value = await api('/auth/me');
    await store.load();
    ready.value = true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 409 && setup.value) setup.value.pending = false;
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
      @submit.prevent="start(setup ? $event : undefined)"
      method="post"
      action="/auth/login"
    >
      <strong class="brand">Finanzas</strong>
      <template v-if="setup">
        <h1>{{ setup.pending ? 'Crear administrador' : 'Iniciar sesión' }}</h1>
        <p v-if="setup.pending">
          Configura el primer acceso a Finanzas. Podrás crear más usuarios desde tu perfil.
        </p>
        <label v-if="setup.pending && setup.requiresCode"
          >Código de activación
          <input
            name="code"
            autocomplete="one-time-code"
            required
            maxlength="64"
            spellcheck="false"
          />
          <small
            >Disponible en los logs de la API durante una hora. Si caduca, reinicia la API.</small
          ></label
        >
        <label
          >Usuario<input
            name="username"
            autocomplete="username"
            autocapitalize="none"
            required
            :pattern="setup.pending ? '[A-Za-z0-9._@\\x2d]{3,64}' : undefined"
          />
          <small v-if="setup.pending"
            >De 3 a 64 caracteres. Usa letras sin acentos, números, punto, guion, guion bajo o
            @.</small
          ></label
        >
        <label
          >Contraseña<input
            type="password"
            name="password"
            :autocomplete="setup.pending ? 'new-password' : 'current-password'"
            :minlength="setup.pending ? 15 : 1"
            maxlength="256"
            required
          />
          <small v-if="setup.pending">Mínimo 15 caracteres.</small></label
        >
        <label v-if="setup.pending"
          >Confirmar contraseña<input
            type="password"
            name="confirm"
            autocomplete="new-password"
            required
        /></label>
      </template>
      <p role="alert" v-if="error">{{ error }}</p>
      <Button type="submit" :disabled="pending">{{
        pending
          ? 'Conectando…'
          : !setup
            ? 'Reintentar'
            : setup.pending
              ? 'Crear administrador y entrar'
              : 'Entrar'
      }}</Button>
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
      <button class="ml-auto md:ml-0 logout" aria-label="Mi perfil" @click="profile = true">
        <UserRound /><span class="hidden md:inline">Mi perfil</span>
      </button>
      <button aria-label="Cerrar sesión" title="Cerrar sesión" class="logout" @click="logoutSafe">
        <LogOut /><span class="hidden md:inline">Cerrar sesión</span>
      </button>
    </header>
    <Profile
      v-if="profile && me"
      :me="me"
      @close="profile = false"
      @expired="
        channel?.postMessage('logout');
        lock();
      "
    />
    <main><RouterView /></main>
    <Editor v-if="store.editor" :editor="store.editor" />
    <p role="status" class="toast" v-if="store.notice && !store.editor">{{ store.notice }}</p>
  </div>
</template>
