import type { Vault, Item, unlock } from '../../offline/vault';
import type { WarcryRoster } from './warcry/roster';

export const standalone = typeof location !== 'undefined' && location.pathname.startsWith('/offline/');
const wcKey = 'warphub.warcry-rosters.v1';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
type Photos = Awaited<ReturnType<typeof unlock>>['photos'];
type Session = { photos: Photos; store: Store; files: Map<string, unknown>; vault: Vault; stop: () => void };
let current: Session | undefined;

// Never fall back to another user's localStorage or a Telegram API on /offline/.
export function deviceStorage(): Store {
  if (!standalone) return globalThis.localStorage;
  if (!current) throw new Error('Билдер заблокирован');
  return current.store;
}
export function deviceData<T>(path: string): Promise<T> {
  const key = path.slice('/roster/data/'.length);
  if (!current || current.vault.expires <= Date.now()) return Promise.reject(new Error('Подтвердите доступ'));
  const { files, vault } = current;
  if (!files.has(key)) {
    const text = vault.catalog?.files[key];
    if (typeof text !== 'string') return Promise.reject(new Error('Файл отсутствует в пакете'));
    files.set(key, JSON.parse(text));
  }
  return Promise.resolve(files.get(key) as T);
}
export function closeDevice() {
  current?.stop();
  current = undefined;
}
export function hasDevice() {
  return !!current;
}
export function devicePhotos() {
  if (!current) throw new Error('Билдер заблокирован');
  return current.photos;
}
export function startDevice(vault: Vault, photos: Photos, onChange: (next: Vault) => void) {
  if (!standalone || !vault.catalog || current) throw new Error('Билдер недоступен');
  const values = new Map(Object.entries(vault.local ?? {}));
  const files = new Map<string, unknown>([['warcry/index', vault.pack.index]]);
  for (const f of vault.pack.factions) files.set('warcry/' + f.id, f);
  // Concurrent Warcry heads share a server ID. Give each a stable, separate editor ID.
  const rows = new Map<string, Item>();
  for (const item of vault.items) {
    const id = rows.has(item.roster.id) ? item.roster.id + '~' + item.version : item.roster.id;
    rows.set(id, item);
  }
  let warbands = JSON.stringify([...rows].map(([id, i]) => ({ ...i.roster, id })));
  let queued = false;
  const publish = () => {
    if (!queued) return;
    queued = false;
    onChange({ ...vault, local: Object.fromEntries(values), items: [...rows.values()] });
  };
  function change() {
    if (queued) return;
    queued = true;
    queueMicrotask(publish);
  }
  const store: Store = {
    getItem(k) {
      return k === wcKey ? warbands : (values.get(k) ?? null);
    },
    setItem(k, v) {
      if (store.getItem(k) === v) return;
      if (k === wcKey) {
        const list = JSON.parse(v) as WarcryRoster[];
        const next = new Map<string, Item>();
        for (const row of list) {
          const before = rows.get(row.id);
          const roster = { ...row, id: before?.roster.id ?? row.id };
          const dirty =
            !before ||
            before.dirty ||
            before.roster.updatedAt !== row.updatedAt ||
            before.roster.name !== row.name ||
            JSON.stringify(before.roster.fighters) !== JSON.stringify(roster.fighters);
          next.set(row.id, { version: before?.version ?? null, roster, dirty });
        }
        rows.clear();
        for (const [id, item] of next) rows.set(id, item);
        warbands = v;
      } else values.set(k, v);
      change();
    },
    removeItem(k) {
      if (values.delete(k)) change();
    },
  };
  current = { photos, store, files, vault, stop: publish };
}
