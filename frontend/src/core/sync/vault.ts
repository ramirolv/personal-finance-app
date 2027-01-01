import type { Draft } from '../../modules/editor/drafts';
import type { Ledger, Change } from './ledger';
export interface Identity {
  id: string;
  username: string;
  role: string;
}
export interface Copy {
  me: Identity;
  ledger: Ledger;
  queue: Change[];
}
interface RecordData {
  draft?: { iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer };

  version: string;
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  bytes: ArrayBuffer;
}
const encoder = new TextEncoder();
function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('finanzas-offline', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('copies');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function copies() {
  const db = await database();
  return new Promise<string[]>((resolve, reject) => {
    const req = db.transaction('copies').objectStore('copies').getAllKeys();
    req.onsuccess = () => resolve(req.result.map(String));
    req.onerror = () => reject(req.error);
    db.close();
  });
}
async function load(id: string) {
  const db = await database();
  return new Promise<RecordData | undefined>((resolve, reject) => {
    const req = db.transaction('copies').objectStore('copies').get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    db.close();
  });
}
export async function openVault(id: string, password: string, initial?: Copy) {
  const saved = await load(id);
  if (!saved && !initial) throw Error('No se encontró la copia local.');
  if (saved && initial) throw Error('Ya existe una copia local.');
  const salt = saved?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const params = (iv: Uint8Array<ArrayBuffer>) => ({
    name: 'AES-GCM',
    iv,
    additionalData: encoder.encode(id),
  });
  let version = saved?.version;
  let data: Copy;
  if (saved) {
    try {
      const clear = await crypto.subtle.decrypt(params(saved.iv), key, saved.bytes);
      data = JSON.parse(new TextDecoder().decode(clear));
    } catch {
      throw Error('Clave incorrecta o copia dañada.');
    }
  } else data = initial!;
  // El borrador tiene su propio cifrado para no reescribir el historial al teclear.
  const draftParams = (iv: Uint8Array<ArrayBuffer>) => ({
    ...params(iv),
    additionalData: encoder.encode(id + '/draft'),
  });
  let draft: Draft | null = null;
  if (saved?.draft) {
    const clear = await crypto.subtle.decrypt(draftParams(saved.draft.iv), key, saved.draft.bytes);
    draft = JSON.parse(new TextDecoder().decode(clear));
  }
  let writes = Promise.resolve();
  function writeDraft(value: Draft | null) {
    const json = JSON.stringify(value);
    writes = writes
      .catch(() => {})
      .then(async () => {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const encrypted = value
          ? { iv, bytes: await crypto.subtle.encrypt(draftParams(iv), key, encoder.encode(json)) }
          : undefined;
        const db = await database();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction('copies', 'readwrite');
          const store = tx.objectStore('copies');
          const req = store.get(id);
          req.onsuccess = () => {
            if (!req.result || req.result.version !== version) {
              tx.abort();
              return;
            }
            store.put({ ...req.result, draft: encrypted }, id);
          };
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(Error('Borrador no guardado'));
          db.close();
        });
        draft = JSON.parse(json);
      });
    return writes;
  }
  async function commit(next: Copy | null, clearDraft = false) {
    if (clearDraft) await writes.catch(() => {});

    const expected = version;
    const nextVersion = crypto.randomUUID();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes =
      next && (await crypto.subtle.encrypt(params(iv), key, encoder.encode(JSON.stringify(next))));
    const db = await database();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('copies', 'readwrite');
      const store = tx.objectStore('copies');
      const req = store.get(id);
      req.onsuccess = () => {
        if (req.result?.version !== expected) {
          tx.abort();
          return;
        }
        if (next)
          store.put(
            {
              version: nextVersion,
              iv,
              salt,
              bytes,
              draft: clearDraft ? undefined : req.result?.draft,
            },
            id,
          );
        else store.delete(id);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () =>
        reject(
          Error('No se guardó el cambio. Revisa el espacio o recarga si usaste otra pestaña.'),
        );
      db.close();
    });
    if (clearDraft) draft = null;
    version = nextVersion;
    if (next) data = next;
  }
  if (initial) await commit(initial);
  return {
    get data() {
      return data;
    },
    commit,
    writeDraft,
    readDraft: () => draft,
  };
}
