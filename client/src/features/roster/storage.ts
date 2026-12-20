import { mergeRosters, versionsOf, type Stored, type Versions } from './rosterMerge';
import { deviceStorage } from './device';
// Хранение ростеров: Telegram CloudStorage (синхронизация между устройствами) + localStorage (кэш/офлайн).
// Лимиты CloudStorage: значение ≤ 4096 символов, ключей ≤ 1024 — длинные ростеры режем на куски.
// Warhammer 40K и Age of Sigmar хранятся раздельно (свои ключи): старая версия приложения, не знающая AoS,
// не увидит и не перезапишет AoS-ростеры при синхронизации.
import { cloudStorage, tg } from './telegram';
import { sanitizeRoster } from './engine/roster';
import { sanitizeAosRoster } from './aos/roster';
import type { Roster } from './engine/types';
import type { AosRoster } from './aos/types';
import { sanitizeKtRoster, type KtRoster } from './kt/roster';
import { sanitizeWarcryRoster, type WarcryRoster } from './warcry/roster';

// Ключи localStorage — свои у каждого аккаунта Telegram (на одном компьютере может быть несколько аккаунтов).
const userSuffix = tg?.initDataUnsafe.user?.id ? `.${tg.initDataUnsafe.user.id}` : '';
const LEGACY_KEY = 'warphub.rosters.v1';
const LEGACY_DEL = 'warphub.rosters.deleted.v1';
// перенос со старых общих ключей (до разделения по аккаунтам) — один раз
try {
  if (userSuffix && deviceStorage().getItem(LEGACY_KEY + userSuffix) === null && deviceStorage().getItem(LEGACY_KEY) !== null) {
    deviceStorage().setItem(LEGACY_KEY + userSuffix, deviceStorage().getItem(LEGACY_KEY)!);
    deviceStorage().setItem(LEGACY_DEL + userSuffix, deviceStorage().getItem(LEGACY_DEL) ?? '[]');
    deviceStorage().removeItem(LEGACY_KEY);
    deviceStorage().removeItem(LEGACY_DEL);
  }
} catch {
  /* приватный режим */
}


type IndexEntry = { id: string; chunks: number; updatedAt: number };
const CHUNK = 3800;
const cs = () => cloudStorage();
/** Вызов CloudStorage как промис; если Telegram не ответил за 8 с — ошибка (дальше работаем с локальной копией). */
const p = <T>(fn: (cb: (err: string | null, v?: T) => void) => void) =>
  new Promise<T | undefined>((res, rej) => {
    const t = setTimeout(() => rej(new Error('CloudStorage: нет ответа')), 8000);
    fn((err, v) => (clearTimeout(t), err ? rej(new Error(err)) : res(v)));
  });

interface StoreKeys {
  /** localStorage: список и «надгробия» */
  ls: string;
  lsDel: string;
  /** CloudStorage: индекс, «надгробия», префикс кусков */
  index: string;
  del: string;
  chunk: string;
}

/** Хранилище ростеров одной игровой системы. */
function createStore<T extends Stored>(keys: StoreKeys, sanitize: (raw: unknown) => T | null) {
  const LS_KEY = keys.ls + userSuffix;
  const LS_DEL = keys.lsDel + userSuffix;
  const DEL_KEY = keys.del;
  const INDEX_KEY = keys.index;
  const chunkKey = (id: string, i: number) => `${keys.chunk}${id}_${i}`;
  type Roster = T;
  const clean = (list: unknown): Roster[] => (Array.isArray(list) ? list.map(sanitize).filter((r): r is Roster => !!r) : []);

  function readLocal(): Roster[] {
    try {
      const raw = deviceStorage().getItem(LS_KEY);
      return raw ? clean(JSON.parse(raw)) : [];
    } catch {
      return [];
    }
  }
  function writeLocal(list: Roster[]) {
    try {
      deviceStorage().setItem(LS_KEY, JSON.stringify(list));
    } catch {
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('warphub-storage-error'));
    }
  }

  function readDeleted(): string[] {
    try {
      return JSON.parse(deviceStorage().getItem(LS_DEL) ?? '[]');
    } catch {
      return [];
    }
  }
  /** «Надгробия» удалённых ростеров, чтобы другое устройство не вернуло их при слиянии. */
  function markDeleted(id: string) {
    const list = [...readDeleted().filter((x) => x !== id), id].slice(-300);
    try {
      deviceStorage().setItem(LS_DEL, JSON.stringify(list));
    } catch {
      /* ignore */
    }
  }

  async function readCloud() {
    const c = cs();
    if (!c) return null;
    const idxRaw = await p<string>((cb) => c.getItem(INDEX_KEY, cb));
    if (!idxRaw) return { index: [], out: [] };
    const index = JSON.parse(idxRaw) as IndexEntry[];
    const keys = index.flatMap((e) => Array.from({ length: e.chunks }, (_, i) => chunkKey(e.id, i)));
    const values: Record<string, string> = {};
    for (let i = 0; i < keys.length; i += 50) Object.assign(values, await p<Record<string, string>>((cb) => c.getItems(keys.slice(i, i + 50), cb)));
    const out: Roster[] = [];
    for (const e of index) {
      const chunks = Array.from({ length: e.chunks }, (_, i) => values[chunkKey(e.id, i)]);
      if (chunks.some((v) => !v)) throw new Error('Неполный ростер в облаке');
      const r = sanitize(JSON.parse(chunks.join('')));
      if (!r || r.id !== e.id) throw new Error('Повреждённый ростер в облаке');
      out.push(r);
    }
    return { index, out };
  }

  async function writeCloud(list: Roster[], prevIndex: IndexEntry[], previous: Versions, next: Versions) {
    const c = cs();
    if (!c) return prevIndex;
    const index: IndexEntry[] = list.map((r) => {
      const prev = prevIndex.find((e) => e.id === r.id);
      if (prev && previous[r.id] === next[r.id]) return prev;
      return { id: r.id, chunks: Math.ceil(JSON.stringify(r).length / CHUNK), updatedAt: r.updatedAt };
    });
    if (JSON.stringify(index).length > 4096) throw new Error('В облачном индексе нет места');
    for (const r of list) {
      const json = JSON.stringify(r);
      const n = Math.max(1, Math.ceil(json.length / CHUNK));
      const prev = prevIndex.find((e) => e.id === r.id);
      if (!prev || previous[r.id] !== next[r.id]) {
        for (let i = 0; i < n; i++) await p((cb) => c.setItem(chunkKey(r.id, i), json.slice(i * CHUNK, (i + 1) * CHUNK), cb));
      }
    }
    await p((cb) => c.setItem(INDEX_KEY, JSON.stringify(index), cb));
    for (const old of prevIndex) {
      const used = index.find((e) => e.id === old.id)?.chunks ?? 0;
      if (used < old.chunks) {
        const obsolete = Array.from({ length: old.chunks - used }, (_, i) => chunkKey(old.id, used + i));
        await p((cb) => c.removeItems(obsolete, cb));
      }
    }
    return index;
  }

  let queue: Promise<unknown> = Promise.resolve();
  const versionKey = LS_KEY + '.synced';
  function baseline(): Versions {
    try {
      return JSON.parse(deviceStorage().getItem(versionKey) ?? '{}') ?? {};
    } catch {
      return {};
    }
  }

  async function sync(local: Roster[], saving: boolean) {
    const c = cs();
    if (!c) return;
    const cloud = await readCloud();
    if (!cloud) return;
    const remoteDel = JSON.parse((await p<string>((cb) => c.getItem(DEL_KEY, cb))) || '[]') as string[];
    const deleted = new Set([...remoteDel, ...readDeleted()]);
    const base = baseline();
    const { list, ours, theirs } = await mergeRosters(local, cloud.out, base, deleted, saving);
    const next = await versionsOf(list);
    const recent = [...deleted].slice(-300);
    while (JSON.stringify(recent).length > 4096) recent.shift();
    const tombstones = JSON.stringify(recent);
    if (!saving) writeLocal(list);
    try {
      deviceStorage().setItem(LS_DEL, JSON.stringify([...deleted].slice(-300)));
      if (deleted.size > remoteDel.length) await p((cb) => c.setItem(DEL_KEY, tombstones, cb));
      if (list.length !== cloud.out.length || list.some((r) => next[r.id] !== theirs[r.id])) {
        // Publish recovery copies before replacing any existing cloud rows.
        const drafts = list.filter((r) => r.id.startsWith('draft-') && !theirs[r.id]);
        const before = drafts.length
          ? await writeCloud([...cloud.out, ...drafts], cloud.index, theirs, { ...next, ...theirs })
          : cloud.index;
        await writeCloud(list, before, { ...theirs, ...Object.fromEntries(drafts.map((r) => [r.id, next[r.id]])) }, next);
      }
      // A background save must not acknowledge remote changes the editor has never seen.
      const acknowledged = saving
        ? Object.fromEntries(local.map(({ id }) => [id, ours[id] === next[id] ? next[id] : base[id]]))
        : next;
      deviceStorage().setItem(versionKey, JSON.stringify(acknowledged));
    } catch (error) {
      console.warn('Не удалось сохранить в CloudStorage', error);
    }
    return list;
  }

  async function loadRosters(): Promise<Roster[]> {
    await queue;
    const local = readLocal();
    try {
      const merged = await sync(local, false);
      if (merged) return merged;
    } catch (error) {
      console.warn('CloudStorage недоступен', error);
    }
    const deleted = new Set(readDeleted());
    return local.filter((r) => !deleted.has(r.id)).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** Сохраняет весь список локально (сразу, синхронно). */
  function saveLocal(list: Roster[]) {
    writeLocal(list);
  }

  /** Сохраняет весь список (локально сразу, в облако — последовательно в фоне). */
  function saveRosters(list: Roster[]) {
    writeLocal(list);
    queue = queue
      .then(async () => {
        await sync(clean(list), true);
      })
      .catch((e) => console.warn('Не удалось сохранить в CloudStorage', e));
  }

  return { loadRosters, saveLocal, saveRosters, markDeleted };
}

const store40k = createStore<Roster>({ ls: LEGACY_KEY, lsDel: LEGACY_DEL, index: 'rb_index', del: 'rb_deleted', chunk: 'rb_' }, sanitizeRoster);
const storeAos = createStore<AosRoster>(
  { ls: 'warphub.aos-rosters.v1', lsDel: 'warphub.aos-rosters.deleted.v1', index: 'ab_index', del: 'ab_deleted', chunk: 'ab_' },
  sanitizeAosRoster,
);

// Warhammer 40K — прежние имена и ключи
export const loadRosters = store40k.loadRosters;
export const saveLocal = store40k.saveLocal;
export const saveRosters = store40k.saveRosters;
export const markDeleted = store40k.markDeleted;
// Age of Sigmar
export const loadAosRosters = storeAos.loadRosters;
export const saveAosLocal = storeAos.saveLocal;
export const saveAosRosters = storeAos.saveRosters;
export const markAosDeleted = storeAos.markDeleted;

// Kill Team (W3 30.10.2026) — свои ключи
const storeKt = createStore<KtRoster>({ ls: 'warphub.kt-rosters.v1', lsDel: 'warphub.kt-rosters.deleted.v1', index: 'kb_index', del: 'kb_deleted', chunk: 'kb_' }, sanitizeKtRoster);
export const loadKtRosters = storeKt.loadRosters;
export const saveKtLocal = storeKt.saveLocal;
export const saveKtRosters = storeKt.saveRosters;
export const markKtDeleted = storeKt.markDeleted;

// Warcry (W5 30.10.2026) — свои ключи
const storeWarcry = createStore<WarcryRoster>(
  { ls: 'warphub.warcry-rosters.v1', lsDel: 'warphub.warcry-rosters.deleted.v1', index: 'wb_index', del: 'wb_deleted', chunk: 'wb_' },
  sanitizeWarcryRoster,
);
export const loadWarcryRosters = storeWarcry.loadRosters;
export const saveWarcryLocal = storeWarcry.saveLocal;
export const saveWarcryRosters = storeWarcry.saveRosters;
export const markWarcryDeleted = storeWarcry.markDeleted;

export const cloudEnabled = () => !!cs();
