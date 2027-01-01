import { defineStore } from 'pinia';
import { ref, toRef, watch, computed } from 'vue';
import { copies, type Identity } from '../sync/vault';
import { api, ApiError } from '../http/http';
import { useFinance } from '../state/finance';
import { useSync } from '../sync/sync';
import { useDrafts } from '../../modules/editor/drafts';
import { useUi } from '../state/ui';
export const useAuth = defineStore('auth', () => {
  const me = ref<Identity>();
  const store = useFinance(),
    drafts = useDrafts(),
    ui = useUi();
  const { local, activate, closeVault, sync } = useSync();
  const setup = ref<{ pending: boolean; requiresCode: boolean }>();
  const phase = ref<'checking' | 'access' | 'ready' | 'unlock' | 'unavailable'>('checking');
  let revision = 0;
  const available = ref<string[]>([]),
    selected = ref('');
  const verified = ref<Identity>();
  async function unlock(event: Event) {
    const attempt = ++revision;
    pending.value = true;
    error.value = '';
    try {
      const form = event.target as HTMLFormElement;
      const identity = await activate(selected.value, String(new FormData(form).get('key')));
      if (attempt !== revision) return;
      form.reset();
      await enter(verified.value ?? identity, attempt);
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
    drafts.restore();
    phase.value = 'ready';
  }
  watch(
    () => local.snapshotVersion,
    async () => {
      const attempt = revision;
      if (phase.value !== 'ready') return;
      await store.load();
      if (attempt === revision) store.revision++;
    },
  );

  const pending = ref(true),
    error = ref(''),
    offline = toRef(local, 'offline');
  const channel = 'BroadcastChannel' in window ? new BroadcastChannel('finanzas-session') : null;
  watch(
    () => local.conflict,
    () => (ui.confirmDiscard = false),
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
      error.value = ui.notice = 'No se pudo cerrar la sesión. Reintenta con conexión.';
    }
  }
  function lock() {
    revision++;
    drafts.flush();
    closeVault();
    verified.value = undefined;
    ui.confirmDiscard = false;
    pending.value = false;
    phase.value = 'access';
    setup.value = { pending: false, requiresCode: false };
    ui.profile = false;
    me.value = undefined;
    store.reset();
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

  window.addEventListener('online', () => {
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
        verified.value = undefined;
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
          if (!available.value.length || event || (e instanceof ApiError && e.status < 500))
            throw e;
          verified.value = undefined;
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
        verified.value = identity;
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

  function expired() {
    channel?.postMessage('logout');
    lock();
  }
  async function onlineOnly() {
    if (!verified.value) return;
    pending.value = true;
    try {
      await enter(verified.value, revision);
    } catch {
      error.value = 'No se pudo conectar.';
    } finally {
      pending.value = false;
    }
  }
  const isAdmin = computed(() => me.value?.role === 'admin');
  return {
    me,
    phase,
    setup,
    pending,
    error,
    available,
    selected,
    verified,
    isAdmin,
    unlock,
    onlineOnly,
    start,
    logoutSafe,
    expired,
  };
});
