<script setup lang="ts">
import { ref, watch, defineAsyncComponent, onErrorCaptured } from 'vue';
import {
  LoaderCircle,
  UserRound,
  House,
  ArrowLeftRight,
  Plus,
  Wallet,
  Files,
  LogOut,
} from '@lucide/vue';
import { useFinance } from './stores/finance';
import { copies, type Identity } from './services/vault';
import { api, ApiError, local, activate, closeVault, sync } from './services/api';
import { Button } from './components/ui';
const Profile = defineAsyncComponent(() => import('./components/Profile.vue'));
const profile = ref(false);
const me = ref<Identity>();
const Editor = defineAsyncComponent(() => import('./components/Editor.vue'));
const store = useFinance();
const links = [
  ['/', 'Resumen', House],
  ['/movimientos', 'Actividad', ArrowLeftRight],
  ['/cuentas', 'Cuentas', Wallet],
  ['/archivos', 'Archivos', Files],
] as const;
const setup = ref<{ pending: boolean; requiresCode: boolean }>();
const phase = ref<'checking' | 'access' | 'ready' | 'unlock' | 'unavailable'>('checking');
let revision = 0;
const available = ref<string[]>([]),
  selected = ref(''),
  confirmDiscard = ref(false);
let verified: Identity | undefined;
async function unlock(event: Event) {
  const attempt = ++revision;
  pending.value = true;
  error.value = '';
  try {
    const form = event.target as HTMLFormElement;
    const identity = await activate(selected.value, String(new FormData(form).get('key')));
    if (attempt !== revision) return;
    form.reset();
    await enter(verified ?? identity, attempt);
    if (attempt === revision) void sync();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    if (attempt === revision) pending.value = false;
  }
}
async function enter(identity: Identity, attempt: number) {
  await store.load();
  if (attempt !== revision) return;
  me.value = identity;
  phase.value = 'ready';
}
window.addEventListener('ledger-refresh', async () => {
  const attempt = revision;
  if (phase.value !== 'ready') return;
  await store.load();
  if (attempt === revision) store.revision++;
});

const pending = ref(true),
  error = ref(''),
  offline = ref(!navigator.onLine);
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('finanzas-session') : null;
watch(
  () => local.conflict,
  () => (confirmDiscard.value = false),
);
async function logoutSafe() {
  if (offline.value && local.active) {
    selected.value = me.value!.id;
    available.value = [selected.value];
    lock();
    phase.value = 'unlock';
    error.value = 'Copia bloqueada. Para cerrar la sesión del servidor, vuelve a conectarte.';
    return;
  }
  try {
    await logout();
  } catch {
    error.value = store.notice = 'No se pudo cerrar la sesión. Reintenta con conexión.';
  }
}
function lock() {
  revision++;
  closeVault();
  verified = undefined;
  confirmDiscard.value = false;
  pending.value = false;
  phase.value = 'access';
  setup.value = { pending: false, requiresCode: false };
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
  if (phase.value === 'unavailable') void start();
});
async function start(event?: Event) {
  const attempt = ++revision;
  pending.value = true;
  error.value = '';
  if (!event) phase.value = 'checking';
  try {
    available.value = await copies().catch(() => []);
    if (attempt !== revision) return;
    if (!event && !navigator.onLine && available.value.length) {
      verified = undefined;
      selected.value = available.value[0];
      phase.value = 'unlock';
      return;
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
      if (attempt !== revision) return;
      channel?.postMessage('login');
      form.reset();
      phase.value = 'checking';
    }
    let identity;
    try {
      identity = await api<Identity>('/auth/me');
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) {
        if (attempt !== revision) return;
        if (!available.value.length || event || (e instanceof ApiError && e.status < 500)) throw e;
        verified = undefined;
        selected.value = available.value[0];
        phase.value = 'unlock';
        return;
      }
      const status = await api<{ pending: boolean; requiresCode: boolean }>('/auth/setup');
      if (attempt !== revision) return;
      setup.value = status;
      phase.value = 'access';
      if (event)
        error.value = 'No se pudo mantener la sesión. Comprueba las cookies y la conexión HTTPS.';
      return;
    }
    if (attempt !== revision) return;
    if (available.value.includes(identity.id)) {
      selected.value = identity.id;
      verified = identity;
      phase.value = 'unlock';
      return;
    }
    await enter(identity, attempt);
  } catch (e) {
    if (attempt !== revision) return;
    if (e instanceof ApiError && e.status === 409 && setup.value) setup.value.pending = false;
    if (phase.value === 'checking') phase.value = 'unavailable';
    error.value = e instanceof ApiError ? e.message : 'No se pudo conectar. Inténtalo de nuevo.';
  } finally {
    if (attempt === revision) pending.value = false;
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
  <p
    v-if="offline && !local.active && phase !== 'unlock'"
    role="status"
    class="bg-amber-100 text-amber-950 text-center p-2"
  >
    Sin conexión. Para abrir datos locales necesitas una copia en este dispositivo.
  </p>
  <div v-if="phase === 'checking' || phase === 'unavailable'" class="launch">
    <strong class="brand">Finanzas</strong>
    <div v-if="phase === 'checking'" class="flex items-center gap-2" role="status">
      <LoaderCircle class="motion-safe:animate-spin" /> Abriendo Finanzas…
    </div>
    <template v-else>
      <p role="status">No pudimos abrir tus datos. Comprueba la conexión.</p>
      <Button @click="start()">Reintentar</Button>
    </template>
  </div>
  <div v-else-if="phase === 'unlock'" class="access">
    <form
      v-validate
      class="panel grid gap-5 w-full max-w-sm"
      @submit.prevent="unlock"
      method="post"
    >
      <strong class="brand">Finanzas</strong>
      <h2>Desbloquear copia local</h2>
      <p v-if="verified">{{ verified.username }}</p>
      <label v-else-if="available.length > 1"
        >Copia<select v-model="selected">
          <option v-for="(id, i) in available" :key="id" :value="id">
            Copia {{ i + 1 }} · {{ id.slice(0, 6) }}
          </option>
        </select></label
      >
      <label
        >Clave de este dispositivo<input type="password" name="key" required autocomplete="off"
      /></label>
      <p v-if="error" role="alert">{{ error }}</p>
      <Button type="submit" :disabled="pending">{{ pending ? 'Abriendo…' : 'Desbloquear' }}</Button>
      <button
        v-if="verified"
        type="button"
        :disabled="pending"
        @click="enter(verified, revision).catch(() => (error = 'No se pudo conectar.'))"
      >
        Usar solo el servidor sin sincronizar la copia
      </button>
      <button type="button" v-if="verified" :disabled="pending" @click="logoutSafe">
        Cerrar sesión
      </button>
      <button type="button" v-else :disabled="pending" @click="start()">Reintentar conexión</button>
    </form>
  </div>
  <div v-else-if="phase === 'access'" class="access">
    <form
      v-validate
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
      <button
        :aria-label="offline && local.active ? 'Bloquear copia' : 'Cerrar sesión'"
        :title="offline && local.active ? 'Bloquear copia' : 'Cerrar sesión'"
        class="logout"
        @click="logoutSafe"
      >
        <LogOut /><span class="hidden md:inline">{{
          offline && local.active ? 'Bloquear copia' : 'Cerrar sesión'
        }}</span>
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
    <main>
      <section
        v-if="local.active && (offline || local.count || local.issue || local.syncing)"
        class="panel mb-3 grid gap-2 text-sm"
        role="status"
      >
        <strong
          >{{
            offline
              ? 'Sin conexión · Guardado en este dispositivo'
              : local.syncing
                ? 'Sincronizando…'
                : 'Copia local'
          }}
          · Pendientes: {{ local.count }}</strong
        >
        <p v-if="local.issue">{{ local.issue }}</p>
        <button v-if="!offline && !local.syncing" @click="sync()">Sincronizar ahora</button>
        <template v-if="local.conflict && !offline && !local.syncing">
          <button v-if="!confirmDiscard" @click="confirmDiscard = true">
            Descartar este cambio…
          </button>
          <template v-else>
            <p>
              Se omitirá solo el cambio indicado. Los demás se enviarán en orden y la vista se
              actualizará al finalizar.
            </p>
            <button @click="confirmDiscard = false">Cancelar</button>
            <button
              @click="
                confirmDiscard = false;
                sync(true);
              "
            >
              Descartar este cambio y continuar
            </button>
          </template>
        </template>
      </section>
      <p
        v-if="$route.path === '/archivos' && (offline || local.count || local.stale)"
        class="panel"
      >
        Para usar archivos, conéctate y sincroniza los cambios.
      </p>
      <RouterView v-else />
    </main>
    <Editor v-if="store.editor" :editor="store.editor" />
    <p role="status" class="toast" v-if="store.notice && !store.editor">{{ store.notice }}</p>
  </div>
</template>
