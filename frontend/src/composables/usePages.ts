import { ref, type Ref } from 'vue';
type Page<T> = { items: T[]; nextCursor: string | null };
// Máximo de filas por petición que admite el servidor.
const MAX = 200;
/** Lista paginada que puede volver a pedirse sin vaciar lo que ya está en pantalla. */
export function usePages<T extends { id: string }>(
  request: (cursor: string | null, limit: number) => Promise<Page<T>>,
  size: number,
  failure: string,
) {
  const items = ref([]) as Ref<T[]>,
    more = ref(false),
    loading = ref(false),
    error = ref('');
  let generation = 0,
    cursor: string | null = null,
    timer: ReturnType<typeof setTimeout> | undefined,
    updating = false,
    waiting = false,
    stale = false;
  const unique = (rows: T[]) => [...new Map(rows.map((r) => [r.id, r])).values()];
  function show(rows: T[], next: string | null) {
    items.value = unique(rows);
    cursor = next;
    more.value = !!next;
  }
  /** Descarta lo que esté en curso, sin tocar las filas. */
  function cancel() {
    generation++;
    clearTimeout(timer);
    loading.value = updating = false;
  }
  function clear() {
    cancel();
    show([], null);
    error.value = '';
    waiting = stale = false;
  }
  /** Pide la página siguiente. */
  async function load() {
    if (loading.value) return;
    if (updating) {
      waiting = true;
      return;
    }
    if (stale) return update();
    const current = generation;
    error.value = '';
    loading.value = true;
    try {
      const page = await request(cursor, size);
      if (current === generation) show([...items.value, ...page.items], page.nextCursor);
    } catch {
      if (current === generation) error.value = failure;
    } finally {
      if (current === generation) loading.value = false;
    }
  }
  /** Empieza de cero: para cuando cambia lo que se está consultando. */
  function refresh(delay = 0) {
    clear();
    loading.value = true;
    timer = setTimeout(() => {
      loading.value = false;
      void load();
    }, delay);
  }
  /** Vuelve a pedir las filas ya cargadas y las sustituye de una vez. */
  async function update(): Promise<void> {
    if (loading.value && !items.value.length) return refresh();
    cancel();
    const current = generation;
    const total = Math.max(items.value.length, size);
    updating = true;
    error.value = '';
    try {
      const rows: T[] = [];
      let next: string | null = null;
      do {
        const page: Page<T> = await request(next, Math.min(total - rows.length, MAX));
        if (current !== generation) return;
        rows.push(...page.items);
        next = page.nextCursor;
      } while (next && rows.length < total);
      show(rows, next);
      stale = updating = false;
      if (waiting && next) void load();
    } catch {
      if (current !== generation) return;
      error.value = failure;
      stale = true;
      updating = false;
    }
    waiting = false;
  }
  /** Conserva la página y el cursor al borrar una fila ya cargada. */
  function drop(id: string) {
    const index = items.value.findIndex((row) => row.id === id);
    if (index < 0) return;
    const resume = loading.value || waiting;
    cancel();
    waiting = false;
    items.value.splice(index, 1);
    // La copia local usa desplazamientos. El cursor del servidor es una clave estable.
    if (cursor && /^\d+$/.test(cursor)) cursor = String(Number(cursor) - 1);
    if (more.value && (resume || !items.value.length)) void load();
  }
  return { items, more, loading, error, load, refresh, update, cancel, clear, drop };
}
