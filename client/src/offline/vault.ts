import type { WarcryFaction, WarcryIndex } from '../features/roster/warcry/types';
import type { WarcryRoster } from '../features/roster/warcry/roster';

export type Item = { roster: WarcryRoster; version: string | null; dirty?: boolean };
export type Vault = {
  token: string;
  owner: string;
  expires: number;
  pack: { index: WarcryIndex; factions: WarcryFaction[] };
  items: Item[];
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
async function replace(previous?: string, next?: Box) {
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
        else store.delete('current');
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
  let revision = existing?.revision;
  let tail = Promise.resolve();
  const queue = (operation: () => Promise<void>) => {
    const pending = tail.then(operation);
    tail = pending.catch(() => {});
    return pending;
  };
  return {
    value,
    remove: () => queue(() => replace(revision)),
    save: (state: Vault) =>
      queue(async () => {
        const iv = random(12);
        const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes.encode(JSON.stringify(state)));
        const next = { data, salt, iv, revision: crypto.randomUUID() };
        await replace(revision, next);
        revision = next.revision;
      }),
  };
}

export class Denied extends Error {}
export async function request(code: string, state?: Vault): Promise<Vault> {
  const changes = state?.items
    .filter((i) => i.dirty)
    .map(({ roster, version }) => {
      const copy = { ...roster };
      delete copy.summary;
      return { parent: version, roster: copy };
    });
  if (changes && changes.length > 100 && !code && state) {
    // Send in bounded batches. On interruption earlier requests replay by version hash.
    const dirty = state.items.filter((i) => i.dirty);
    let last: Vault = state;
    for (let i = 0; i < dirty.length; i += 100) {
      last = await request('', { ...last, items: dirty.slice(i, i + 100) });
    }
    return last;
  }
  const pairing = !!code;
  const result = await fetch((import.meta.env.VITE_BACKEND_API_URL || '/api') + '/warcry-offline/' + (pairing ? 'redeem' : 'sync'), {
    method: 'POST',
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(!pairing ? { Authorization: 'Bearer ' + state!.token } : {}) },
    body: JSON.stringify(pairing ? { code } : { owner: state!.owner, version: state!.pack.index.source.commit, changes }),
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
  if (pairing && state) return request('', { ...state, token: reply.token });
  return { ...reply, pack, token: reply.token ?? state?.token } as Vault;
}
