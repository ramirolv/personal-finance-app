<script setup lang="ts">
import UpdateNotice from './core/UpdateNotice.vue';
import { watch, toRef, defineAsyncComponent, onErrorCaptured } from 'vue';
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
import { storeToRefs } from 'pinia';
import { useAuth } from './core/auth/auth';
import { useDrafts } from './modules/editor/drafts';
import { useUi } from './core/state/ui';
import { useSync } from './core/sync/sync';
import { ApiError } from './core/http/api';
import { Button } from './shared/components/ui';

const auth = useAuth(),
  drafts = useDrafts(),
  ui = useUi();
const { me, phase, setup, pending, error, available, selected, verified } = storeToRefs(auth);
const { profile, confirmDiscard } = storeToRefs(ui);
const { local, sync } = useSync();
const offline = toRef(local, 'offline');
const { unlock, start, logoutSafe } = auth;
const Profile = defineAsyncComponent(() => import('./core/auth/Profile.vue'));

const Editor = defineAsyncComponent(() => import('./modules/editor/Editor.vue'));

const links = [
  ['/', 'Resumen', House],
  ['/movimientos', 'Movimientos', ArrowLeftRight],
  ['/cuentas', 'Cuentas', Wallet],
  ['/archivos', 'Archivos', Files],
] as const;
onErrorCaptured((e) => {
  ui.notice = e instanceof ApiError ? e.message : 'No se pudo completar la operación.';
  return false;
});
watch(
  [() => ui.notice, () => ui.undo],
  ([msg, undo], _, cleanup) => {
    if (msg) {
      const timer = setTimeout(
        () => {
          ui.notice = '';
          ui.undo = null;
        },
        undo ? 10000 : 5000,
      );
      cleanup(() => clearTimeout(timer));
    }
  },
);
void start();
</script>
<template>
  <UpdateNotice v-show="!drafts.editor && !ui.notice" />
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
      <button v-if="verified" type="button" :disabled="pending" @click="auth.onlineOnly()">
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
        <button class="add" aria-label="Nuevo movimiento" @click="drafts.movement()">
          <Plus /><span class="hidden md:inline">Movimiento</span>
        </button>
      </nav>
      <button class="ml-auto md:ml-0 round" aria-label="Mi perfil" @click="profile = true">
        <UserRound /><span class="hidden md:inline">Mi perfil</span>
      </button>
      <button
        :aria-label="offline && local.active ? 'Bloquear copia' : 'Cerrar sesión'"
        :title="offline && local.active ? 'Bloquear copia' : 'Cerrar sesión'"
        class="round logout"
        @click="logoutSafe"
      >
        <LogOut /><span class="hidden md:inline">{{
          offline && local.active ? 'Bloquear copia' : 'Cerrar sesión'
        }}</span>
      </button>
    </header>
    <Profile v-if="profile && me" :me="me" @close="profile = false" @expired="auth.expired()" />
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
    <Editor v-if="drafts.editor" :editor="drafts.editor" />
    <div role="status" class="toast" v-if="ui.notice && !drafts.editor">
      {{ ui.notice }}
      <button v-if="ui.undo" @click="ui.undo()">Deshacer</button>
    </div>
  </div>
</template>
