import type { DominatusData } from './dominatus/types';
import { apiRequest as remote } from '@/apiUtils/general';
import { deviceData, standalone } from './device';
function apiRequest<T>(path: string) { return standalone ? deviceData<T>(path) : remote<T>(path); }
import type { Glossary } from './glossary';
import type { RuOverlay } from './ru';
import type { DataIndex, FactionData } from './engine/types';
import type { AosBattlepack, AosFactionData, AosIndex } from './aos/types';
import type { KtIndex, KtTeam } from './kt/types';
import type { WarcryFaction, WarcryIndex } from './warcry/types';
import type { KtGameData, WarcryGameData } from './skirmish/types';

// Данные Wahapedia отдаёт backend (GET /roster/data/:name) — только пользователям с доступом.
let indexPromise: Promise<DataIndex> | null = null;
const factionCache = new Map<string, Promise<FactionData>>();

export function loadIndex(): Promise<DataIndex> {
  indexPromise ??= apiRequest<DataIndex>('/roster/data/index');
  indexPromise.catch(() => (indexPromise = null));
  return indexPromise;
}

export function loadFaction(id: string): Promise<FactionData> {
  if (!factionCache.has(id)) {
    const p = apiRequest<FactionData>(`/roster/data/${encodeURIComponent(id)}`);
    factionCache.set(id, p);
    p.catch(() => factionCache.delete(id));
  }
  return factionCache.get(id)!;
}

// ---------- Age of Sigmar 4 (backend: GET /roster/data/aos/:name) ----------
let aosIndexPromise: Promise<AosIndex> | null = null;
const aosCache = new Map<string, Promise<AosFactionData>>();

export function loadAosIndex(): Promise<AosIndex> {
  aosIndexPromise ??= apiRequest<AosIndex>('/roster/data/aos/index');
  aosIndexPromise.catch(() => (aosIndexPromise = null));
  return aosIndexPromise;
}

export function loadAosFaction(id: string): Promise<AosFactionData> {
  if (!aosCache.has(id)) {
    const p = apiRequest<AosFactionData>(`/roster/data/aos/${encodeURIComponent(id)}`);
    aosCache.set(id, p);
    p.catch(() => aosCache.delete(id));
  }
  return aosCache.get(id)!;
}

/** General's Handbook (AoS): батлпланы, боевые тактики, CP и priority — для «Начать игру» AoS */
let aosBattlepackPromise: Promise<AosBattlepack> | null = null;
export function loadAosBattlepack(): Promise<AosBattlepack> {
  aosBattlepackPromise ??= apiRequest<AosBattlepack>('/roster/data/aos/battlepack');
  aosBattlepackPromise.catch(() => (aosBattlepackPromise = null));
  return aosBattlepackPromise;
}

// ---------- «Поле боя»: раскладки террейна и карты деплоя (40kdc-data) ----------

export type Pt = [number, number];
export interface BfPiece {
  kind: 'area' | 'feature';
  cat: 'dense' | 'light' | null;
  floor?: number;
  poly: Pt[];
  walls?: Pt[][];
}
export interface BfLayout {
  id: string;
  pair: [string, string];
  variant: number;
  deployment: string;
  eventCompanion?: { url: string; page: number; version: string; geometryPending: boolean };
  pieces: BfPiece[];
  objectives: { x: number; y: number; role: 'home' | 'center' | 'expansion' | null }[];
  /** Размеры для расстановки: от края поля (edge — край в координатах поля 60×44) до точки `at` элемента `piece`. */
  guides: { edge: 'left' | 'right' | 'top' | 'bottom'; piece: number; at: Pt; d: number }[];
}
export interface BfDeployment {
  id: string;
  name: string;
  nameRu: string;
  zones: { player: 'attacker' | 'defender'; poly: Pt[] }[];
  territories: { player: 'attacker' | 'defender'; poly: Pt[] }[];
}
export interface BattlefieldData {
  source: { name: string; version: string; credit: string; url: string; license: string; changes: string; eventCompanion?: { version: string; reference: string } };
  board: { width: number; height: number };
  dispositions: { id: string; name: string; nameRu: string }[];
  missions: Record<string, string>;
  matchups: { you: string; foe: string; mission: string }[];
  deployments: BfDeployment[];
  layouts: BfLayout[];
}

let battlefieldPromise: Promise<BattlefieldData> | null = null;

export function loadBattlefield(): Promise<BattlefieldData> {
  battlefieldPromise ??= apiRequest<BattlefieldData>('/roster/data/battlefield');
  battlefieldPromise.catch(() => (battlefieldPromise = null));
  return battlefieldPromise;
}

// ---------- карты миссий Chapter Approved 2026-27 (missions.json: структура 40kdc-data, текст — пересказ WarpHub) ----------

/** Раунды блока: any, '1', '1–2', '2+', '2–3', '2–4', '4+', '5', end (конец битвы). */
export type MissionRounds = string;
export interface MissionRow {
  text: string;
  vp: number;
  /** «+N ПО» сверх строки выше (накопительно) */
  plus?: boolean;
  /** «или» — вместо строки выше, засчитывается одна */
  or?: boolean;
  max?: number;
}
export interface MissionBlock {
  rounds: MissionRounds;
  mode?: 'fixed' | 'tactical';
  when: string;
  /** вторичные: чей ход должен заканчиваться (own | opponent | any | opponent-or-r5 — противника или конец 5-го раунда) */
  turn?: 'own' | 'opponent' | 'any' | 'opponent-or-r5';
  /** основные: когда засчитывается (own-turn | own-command | own-command-r5-turn | any-turn | round-end — Agenda Dominatus | battle-end) */
  at?: 'own-turn' | 'own-command' | 'own-command-r5-turn' | 'any-turn' | 'round-end' | 'battle-end';
  rows: MissionRow[];
}
export interface MissionAction {
  name: string;
  nameRu: string;
  starts: string;
  units: string;
  limit: string;
  completes: string;
  effect: string;
  restriction?: string;
}
export interface OnDraw {
  action: 'reshuffle' | 'discard' | 'note';
  round1?: boolean;
  ifActive?: string;
  required?: boolean;
  confirm?: boolean;
}
export interface MissionCard {
  id: string;
  name: string;
  type: 'primary' | 'secondary';
  you?: string;
  foe?: string;
  modes?: ('fixed' | 'tactical')[];
  setup?: string;
  drawn?: string;
  /** правило «при взятии» обязательное (Defend Stronghold в 1-м раунде), иначе — по желанию */
  drawnRequired?: boolean;
  /** «при взятии» в виде данных: reshuffle | discard | note; round1, ifActive (id карты), required, confirm */
  onDraw?: OnDraw;
  note?: string;
  blocks: MissionBlock[];
  actions?: MissionAction[];
}
export interface MissionsData {
  source: { name: string; version: string; url: string; license: string; deck: string; text: string };
  caps: { primaryRound: number; primaryGame: number; secondaryRound: number; secondaryGame: number; fixedSecondaryCard?: number; endOfBattleOutsideRoundCap?: boolean };
  cards: MissionCard[];
}

let missionsPromise: Promise<MissionsData> | null = null;

export function loadMissions(): Promise<MissionsData> {
  missionsPromise ??= apiRequest<MissionsData>('/roster/data/missions');
  missionsPromise.catch(() => (missionsPromise = null));
  return missionsPromise;
}

// ---------- Dominatus (DM0 31.10.2026): нарративная кампания 40K, dominatus.json ----------
let dominatusPromise: Promise<DominatusData> | null = null;

export function loadDominatus(): Promise<DominatusData> {
  dominatusPromise ??= apiRequest<DominatusData>('/roster/data/dominatus');
  dominatusPromise.catch(() => (dominatusPromise = null));
  return dominatusPromise;
}

// ---------- Русские тексты 40K с wh-rules.ru (оверлей фракции, 01.11.2026) ----------
const ruCache = new Map<string, Promise<RuOverlay | null>>();
/** Русские тексты фракции; null — файла нет (фракция без русских текстов) или нет связи (тогда запасной — английский). */
export function loadRu(factionId: string): Promise<RuOverlay | null> {
  if (!ruCache.has(factionId)) {
    const p = apiRequest<RuOverlay>(`/roster/data/ru-${encodeURIComponent(factionId)}`).catch(() => {
      ruCache.delete(factionId);
      return null;
    });
    ruCache.set(factionId, p);
  }
  return ruCache.get(factionId)!;
}

// ---------- Глоссарий правил 40K для подсказок (wh-rules.ru, 01.11.2026) ----------
let glossaryPromise: Promise<Glossary> | null = null;
/** Загрузка один раз — при первом открытии подсказки. */
export function loadGlossary(): Promise<Glossary> {
  glossaryPromise ??= apiRequest<Glossary>('/roster/data/glossary');
  glossaryPromise.catch(() => (glossaryPromise = null));
  return glossaryPromise;
}

// ---------- Kill Team 2024 (backend: GET /roster/data/kt/:name, W2 30.10.2026) ----------
let ktIndexPromise: Promise<KtIndex> | null = null;
const ktCache = new Map<string, Promise<KtTeam>>();

export function loadKtIndex(): Promise<KtIndex> {
  ktIndexPromise ??= apiRequest<KtIndex>('/roster/data/kt/index');
  ktIndexPromise.catch(() => (ktIndexPromise = null));
  return ktIndexPromise;
}

export function loadKtTeam(id: string): Promise<KtTeam> {
  if (!ktCache.has(id)) {
    const p = apiRequest<KtTeam>(`/roster/data/kt/${encodeURIComponent(id)}`);
    ktCache.set(id, p);
    p.catch(() => ktCache.delete(id));
  }
  return ktCache.get(id)!;
}

let ktGamePromise: Promise<KtGameData> | null = null;
export function loadKtGame(): Promise<KtGameData> {
  ktGamePromise ??= apiRequest<KtGameData>('/roster/data/kt/game');
  ktGamePromise.catch(() => (ktGamePromise = null));
  return ktGamePromise;
}

// ---------- Warcry (backend: GET /roster/data/warcry/:name, W4 30.10.2026) ----------
let warcryIndexPromise: Promise<WarcryIndex> | null = null;
const warcryCache = new Map<string, Promise<WarcryFaction>>();

export function loadWarcryIndex(): Promise<WarcryIndex> {
  warcryIndexPromise ??= apiRequest<WarcryIndex>('/roster/data/warcry/index');
  warcryIndexPromise.catch(() => (warcryIndexPromise = null));
  return warcryIndexPromise;
}

export function loadWarcryFaction(id: string): Promise<WarcryFaction> {
  if (!warcryCache.has(id)) {
    const p = apiRequest<WarcryFaction>(`/roster/data/warcry/${encodeURIComponent(id)}`);
    warcryCache.set(id, p);
    p.catch(() => warcryCache.delete(id));
  }
  return warcryCache.get(id)!;
}

let warcryGamePromise: Promise<WarcryGameData> | null = null;
export function loadWarcryGame(): Promise<WarcryGameData> {
  warcryGamePromise ??= apiRequest<WarcryGameData>('/roster/data/warcry/game');
  warcryGamePromise.catch(() => (warcryGamePromise = null));
  return warcryGamePromise;
}

// Invalidate resolved promises when switching a downloaded catalog or owner.
export function clearDeviceData() {
  if (!standalone) return;
  indexPromise = aosIndexPromise = aosBattlepackPromise = battlefieldPromise = missionsPromise = null;
  dominatusPromise = glossaryPromise = ktIndexPromise = ktGamePromise = warcryIndexPromise = warcryGamePromise = null;
  for (const cache of [factionCache,aosCache,ruCache,ktCache,warcryCache]) cache.clear();
}
