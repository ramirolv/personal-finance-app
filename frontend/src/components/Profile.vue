<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { LogOut, X } from '@lucide/vue';
import { api } from '../services/http';
import { useAuth } from '../stores/auth';
import { useSync } from '../stores/sync';

const auth = useAuth();
const { activate, disable, local } = useSync();
interface User {
  id: string;
  username: string;
  role: string;
  enabled: boolean;
}
const props = defineProps<{ me: { id: string; username: string; role: string } }>();
const emit = defineEmits(['close', 'expired']);
const dialog = ref<HTMLDialogElement>(),
  users = ref<User[]>([]),
  error = ref(''),
  busy = ref(false);
async function perform(task: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  error.value = '';
  try {
    await task();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
async function list() {
  users.value = await api<User[]>('/auth/users');
}
onMounted(() => {
  dialog.value?.showModal();
  if (navigator.onLine && auth.isAdmin) void perform(list);
});
function enable(event: Event) {
  const form = event.target as HTMLFormElement;
  const values = new FormData(form);
  void perform(async () => {
    if (values.get('key') !== values.get('repeat')) throw Error('Las claves no coinciden.');
    await activate(props.me.id, String(values.get('key')), props.me);
    form.reset();
  });
}
function submit(event: Event, create: boolean) {
  const form = event.target as HTMLFormElement;
  void perform(async () => {
    await api(
      create ? '/auth/users' : '/auth/password',
      'POST',
      Object.fromEntries(new FormData(form)),
    );
    form.reset();
    if (create) await list();
    else emit('expired');
  });
}
function toggle(user: User) {
  void perform(async () => {
    await api('/auth/users/' + user.id, 'PATCH', { enabled: !user.enabled });
    await list();
  });
}
</script>
<template>
  <dialog ref="dialog" aria-labelledby="profile-title" @close="emit('close')">
    <div class="flex justify-between items-center">
      <h2 id="profile-title">{{ me.username }}</h2>
      <button aria-label="Cerrar" @click="dialog?.close()"><X /></button>
    </div>
    <small>{{ auth.isAdmin ? 'Administrador' : 'Usuario' }}</small>
    <p v-if="error" role="alert">{{ error }}</p>
    <details class="mt-4">
      <summary>Uso sin conexión</summary>
      <div v-if="local.active" class="grid gap-3">
        <p>Copia cifrada activa en este dispositivo. Cambios pendientes: {{ local.count }}.</p>
        <button
          :disabled="busy || local.syncing || !!local.count || local.stale"
          @click="perform(disable)"
        >
          Eliminar copia del dispositivo
        </button>
      </div>
      <form v-else v-validate class="grid gap-3" @submit.prevent="enable">
        <p>
          Guarda el historial en este dispositivo privado. Usa una clave local distinta de tu
          contraseña. Si la pierdes o borras los datos del navegador, perderás los cambios sin
          sincronizar.
        </p>
        <label
          >Clave local<input
            name="key"
            type="password"
            autocomplete="new-password"
            required
            minlength="12"
            maxlength="256"
          /><small>Mínimo 12 caracteres.</small></label
        >
        <label
          >Repetir clave<input
            name="repeat"
            type="password"
            autocomplete="new-password"
            required
            minlength="12"
            maxlength="256"
        /></label>
        <button :disabled="busy" type="submit">
          {{ busy ? 'Preparando…' : 'Activar en este dispositivo' }}
        </button>
      </form>
    </details>
    <details class="mt-4">
      <summary>Cambiar contraseña</summary>
      <form v-validate class="grid gap-3" method="post" @submit.prevent="submit($event, false)">
        <label
          >Contraseña actual<input
            type="password"
            name="previous"
            autocomplete="current-password"
            required
        /></label>
        <label
          >Nueva contraseña · mínimo 15 caracteres<input
            type="password"
            name="password"
            minlength="15"
            maxlength="256"
            required
            autocomplete="new-password"
        /></label>
        <small>Se cerrarán todas tus sesiones.</small
        ><button class="add" :disabled="busy">Cambiar y salir</button>
      </form>
    </details>
    <section v-if="auth.isAdmin" class="mt-5">
      <h2>Usuarios</h2>
      <small>Cada persona tiene sus propias cuentas y movimientos.</small>
      <div v-for="user in users" :key="user.id" class="flex items-center justify-between gap-2">
        <span>{{ user.username }}</span><small v-if="user.role === 'admin'">Administrador</small>
        <button v-else :disabled="busy" @click="toggle(user)">
          {{ user.enabled ? 'Desactivar' : 'Reactivar' }}
        </button>
      </div>
      <details>
        <summary>Crear usuario</summary>
        <form v-validate class="grid gap-3" method="post" @submit.prevent="submit($event, true)">
          <label
            >Usuario<input
              name="username"
              pattern="[a-zA-Z0-9._@\-]{3,64}"
              autocomplete="off"
              required
          /></label>
          <label
            >Contraseña · mínimo 15 caracteres<input
              type="password"
              name="password"
              minlength="15"
              maxlength="256"
              required
              autocomplete="new-password"
          /></label>
          <button class="add" :disabled="busy">Crear usuario</button>
        </form>
      </details>
    </section>
    <button class="w-full mt-5 danger" @click="auth.logoutSafe()">
      <LogOut />{{ local.offline && local.active ? 'Bloquear copia' : 'Cerrar sesión' }}
    </button>
  </dialog>
</template>
