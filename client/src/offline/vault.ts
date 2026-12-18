import { decodeCatalog, type Catalog } from './catalog';
import type { WarcryFaction, WarcryIndex } from '../features/roster/warcry/types';
import type { WarcryRoster } from '../features/roster/warcry/roster';

type Item = { roster: WarcryRoster; version: string | null; dirty?: boolean };
export type Vault = {
  token: string;
  owner: string;
  expires: number;
  pack: { index: WarcryIndex; factions: WarcryFaction[] };
  items?: Item[]; // Legacy encrypted snapshots only.
  catalog?: Catalog;
  local?: Record<string, string>;
};
type Box = { salt: Uint8Array<ArrayBuffer>; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer; revision: string };
const bytes = new TextEncoder();
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size));

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('warpbuilder-offline-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('warcry');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readBox(): Promise<Box | undefined> {
  const db = await database();
  try {
    return await new Promise<Box | undefined>((resolve, reject) => {
      const get = db.transaction('warcry').objectStore('warcry').get('current');
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => reject(get.error);
    });
  } finally {
    db.close();
  }
}

// Compare and replace in one transaction, including when another tab is open.
async function replace(previous?: string, next?: Box, library?: Pick<Box, 'iv' | 'data'>) {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('warcry', 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Уже изменено в другом окне'));
      const store = tx.objectStore('warcry');
      const get = store.get('current');
      get.onsuccess = () => {
        if (get.result?.revision !== previous) return tx.abort();
        if (next) store.put(next, 'current');
        else {
          store.delete('current');
          store.delete(IDBKeyRange.bound('photo:', 'photo;'));
        }
        if (!next) store.delete('catalog');
        else if (library) store.put(library, 'catalog');
      };
    });
  } finally {
    db.close();
  }
}

export async function unlock(password: string, existing?: Box) {
  const salt = existing?.salt ?? random(16);
  const material = await crypto.subtle.importKey('raw', bytes.encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const value: Vault | undefined =
    existing && JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: existing.iv }, key, existing.data)));
  if (value) migrateCopies(value);
  let storedVersion: string | undefined;
  if (value && existing) {
    const db = await database();
    try {
      const record = await new Promise<Pick<Box, 'iv' | 'data'> | undefined>((resolve, reject) => {
        const req = db.transaction('warcry').objectStore('warcry').get('catalog');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      if (record) {
        const raw = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: record.iv, additionalData: bytes.encode('catalog:' + value.owner) },
          key,
          record.data,
        );
        value.catalog = await decodeCatalog(new Uint8Array(raw));
        storedVersion = value.catalog.version;
      }
    } catch {
      // Keep personal rosters readable even if the downloadable rules are damaged.
      value.catalog = undefined;
    } finally {
      db.close();
    }
  }
  let revision = existing?.revision;
  let tail = Promise.resolve();
  const queue = (operation: () => Promise<void>) => {
    const pending = tail.then(operation);
    tail = pending.catch(() => {});
    return pending;
  };
  // Private photos stay in separate encrypted rows. Do not re-save all image
  // bytes on every change to a roster. Check revision in the same transaction.
  async function photoTx<T>(write: boolean, run: (store: IDBObjectStore) => IDBRequest<T>) {
    const db = await database();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction('warcry', write ? 'readwrite' : 'readonly');
        const store = tx.objectStore('warcry');
        let result: IDBRequest<T>;
        tx.oncomplete = () => resolve(result.result);
        tx.onabort = () => reject(tx.error ?? new Error('В другой вкладке сохранена новая версия'));
        const get = store.get('current');
        get.onsuccess = () => {
          if (!revision || get.result?.revision !== revision) return tx.abort();
          result = run(store);
        };
      });
    } finally {
      db.close();
    }
  }
  type ImageRecord = { id: string; iv: Uint8Array<ArrayBuffer>; data: ArrayBuffer };
  async function decryptPhoto(row: ImageRecord) {
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv, additionalData: bytes.encode(row.id) }, key, row.data);
  }
  const photos = {
    async thumbs() {
      const rows: ImageRecord[] = await photoTx(false, (s) => s.getAll(IDBKeyRange.bound('photo:t:', 'photo:t;')));
      return Promise.all(rows.map(async (row) => [row.id.slice(8), new TextDecoder().decode(await decryptPhoto(row))] as const));
    },
    async get(id: string) {
      const row: ImageRecord | undefined = await photoTx(false, (s) => s.get('photo:f:' + id));
      return row ? new Blob([await decryptPhoto(row)], { type: 'image/jpeg' }) : undefined;
    },
    put(id: string, thumb: string, full: Blob) {
      return queue(async () => {
        async function encode(id: string, data: BufferSource) {
          const iv = random(12);
          return { id, iv, data: await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes.encode(id) }, key, data) };
        }
        const t = await encode('photo:t:' + id, bytes.encode(thumb));
        const f = await encode('photo:f:' + id, await full.arrayBuffer());
        await photoTx(true, (s) => {
          s.put(t, t.id);
          return s.put(f, f.id);
        });
      });
    },
    remove(id: string) {
      return queue(async () => {
        await photoTx(true, (s) => {
          s.delete('photo:t:' + id);
          return s.delete('photo:f:' + id);
        });
      });
    },
  };
  return {
    value,
    photos,
    remove: () => queue(() => replace(revision)),
    save: (state: Vault) =>
      queue(async () => {
        const iv = random(12);
        const { catalog, ...personal } = state;
        const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes.encode(JSON.stringify(personal)));
        const separate = random(12);
        const library =
          catalog && catalog.version !== storedVersion
            ? {
                iv: separate,
                data: await crypto.subtle.encrypt(
                  { name: 'AES-GCM', iv: separate, additionalData: bytes.encode('catalog:' + state.owner) },
                  key,
                  catalog.bytes,
                ),
              }
            : undefined;
        const next = { data, salt, iv, revision: crypto.randomUUID() };
        await replace(revision, next, library);
        if (library) storedVersion = catalog?.version;
        revision = next.revision;
      }),
  };
}

export class Denied extends Error {}
export async function request(code: string, state?: Vault): Promise<Vault> {
  const pairing = !!code;
  const result = await fetch((import.meta.env.VITE_BACKEND_API_URL || '/api') + '/warcry-offline/' + (pairing ? 'redeem' : 'sync'), {
    method: 'POST',
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(!pairing ? { Authorization: 'Bearer ' + state!.token } : {}) },
    body: JSON.stringify(pairing ? { code } : { owner: state!.owner, version: state!.pack.index.source.commit, changes: [] }),
    signal: AbortSignal.timeout(18000),
  });
  if ([401, 403].includes(result.status)) throw new Denied('Проверьте доступ в Telegram и получите новый код.');
  if (!result.ok) throw new Error('Не удалось получить данные');
  const reply = await result.json();
  if (!reply.owner || (state && state.owner !== reply.owner)) throw new Error('Этот код принадлежит другому игроку.');
  const pack: Vault['pack'] = reply.pack ?? state?.pack;
  if (
    !pack?.index.source.commit ||
    !pack.index.factions.every((entry) =>
      pack.factions.some((f) => f.id === entry.id && f.fighters.length === entry.fighters && Array.isArray(f.abilities)),
    ) ||
    !Array.isArray(reply.items) ||
    !Number.isFinite(reply.expires)
  )
    throw new Error('Пакет неполный');
  const next = {
    owner: reply.owner,
    expires: reply.expires,
    pack,
    token: reply.token ?? state?.token,
    local: state?.local,
    catalog: state?.catalog,
    items: state ? undefined : reply.items,
  } as Vault;
  migrateCopies(next);
  return next;
}

// Import v1 device snapshots once. Refreshing access must never overwrite local edits
// or restore deleted rosters. Keep the editor IDs used for concurrent revisions.
function migrateCopies(value: Vault) {
  if (!value.items) return;
  const local = (value.local ??= {});
  const key = 'warphub.warcry-rosters.v1';
  const list: WarcryRoster[] = JSON.parse(local[key] ?? '[]');
  const ids = new Set(list.map((r) => r.id));
  for (const { roster, version } of value.items) {
    let id = roster.id;
    if (ids.has(id)) id += '~' + version;
    while (ids.has(id)) id += '~';
    ids.add(id);
    list.push({ ...roster, id });
  }
  local[key] = JSON.stringify(list);
  delete value.items;
}
