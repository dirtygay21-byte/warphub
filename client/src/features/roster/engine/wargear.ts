import { tr, withLang, type EngineLang } from './lang';
/**
 * Варианты снаряжения (Wargear Options) как правила, а не свободный текст.
 *
 * Wahapedia хранит варианты замены оружия фразами вроде
 *   «Any number of models can each have their Power Klaw replaced with 1 Killsaw.»
 *   «For every 10 models in this unit, 1 Boy model can have their Shoota replaced with 1 Big Shoota.»
 *   «The Nob can have their Rokkit Pistol replaced with 1 Smash Hammer.»
 * Здесь они разбираются в структуру: КТО может (лимит), ЧТО заменяется и НА ЧТО (варианты).
 * Снаряжение юнита = стандартное по инфолисту + выбранные игроком замены в пределах лимитов.
 * Фразы, которые разобрать не удалось, показываются текстом и в расчёт не входят — собрать
 * через них незаконный вариант нельзя.
 */
import type { Datasheet, LoadoutRule } from './types';

export interface Item {
  weapon: string;
  qty: number;
}

/** Тип моделей в отряде («1-2 Nob models» → Nob, от 1 до 2). */
export interface ModelGroup {
  name: string;
  min: number;
  max: number;
  count: number;
}

export type Limit =
  | { kind: 'fixed'; n: number } // «This model», «1 model», «Up to 2 models»
  | { kind: 'each' } // «Any number of models», «All models»
  | { kind: 'perN'; per: number; n: number }; // «For every 5 models in this unit, 1 model»

export interface ParsedOption {
  /** ключ выбора: номер фразы, для составных — «номер.подпункт» */
  key: string;
  index: number;
  text: string;
  /** тип моделей, к которому относится вариант (null — любые модели отряда) */
  group: string | null;
  limit: Limit;
  /** минимальный размер отряда («If this unit contains 10 models, …») */
  minModels: number;
  /** максимальный размер отряда («If this unit contains 9 or fewer models») */
  maxModels: number;
  /** что снимается с каждой модели (пусто — оружие добавляется) */
  from: Item[];
  /** вариант доступен, только если в отряде уже есть эти предметы («If this model is equipped with …») */
  requires: Item[];
  /** вариант недоступен, если в отряде есть эти предметы («If … is not equipped with …») */
  forbids: Item[];
  /** варианты замены («one of the following») */
  choices: Item[][];
  /** сколько предметов из списка может взять одна модель («up to two of the following») */
  perModel: number;
  /** один и тот же вариант нельзя взять дважды на модель («cannot take duplicates») */
  noDup: boolean;
  /** общий лимит с другими подпунктами («can do one of the following») */
  share: string | null;
  /** варианты — пары из списка («two different weapons from the following list»); сноска «*» сужает пары в optionsOf */
  pairs?: boolean;
  /** «each X it is equipped with» — каждая штука X на модели заменяется отдельно (perModel = их число на модели) */
  perInstance?: boolean;
  /**
   * по варианту замены: что остаётся у модели и не может быть заменено другим вариантом
   * («1 Storm Bolter and 1 Cyclone Missile Launcher (that model’s Storm Bolter cannot be replaced)»)
   */
  locks?: Item[][];
  /** каждый вариант — не больше одного раза на отряд («you cannot select the same option more than once») */
  oncePerUnit?: boolean;
  /** варианты со сноской «*» (их закрепление — в сноске «* That model’s X cannot be replaced», см. optionsOf) */
  starred?: boolean[];
}

export interface OptionsInfo {
  parsed: ParsedOption[];
  /** фразы, которые не удалось разобрать (номера в ds.options) */
  unparsed: number[];
  /** пояснения и сноски к вариантам (показываются текстом) */
  notes: number[];
}

// ---------- разбор текста ----------

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const toNum = (s: string): number | null => (/^\d+$/.test(s) ? +s : (NUM[s.toLowerCase()] ?? null));

const norm = (s: string) =>
  s
    .replace(/[’‘`]/g, "'")
    .replace(/[ \t]+/g, ' ')
    .trim();
const key = (s: string) =>
  norm(s)
    .toLowerCase()
    .replace(/^(?:the|a|an|its|their|his|her)\s+/, '')
    .replace(/[.;:,]+$/, '')
    // «servo-arms» ↔ «Servo arm», «chain sword» ↔ «chainsword» не путаем: только дефис
    .replace(/[-‑]/g, ' ');

/** «2 Rokkit Pistols» → { weapon: 'Rokkit Pistol', qty: 2 } с привязкой к названиям оружия инфолиста. */
function parseItem(raw: string, known: Map<string, string>): Item | null {
  let s = norm(raw)
    .replace(/^[•*\-–]\s*/, '')
    .replace(/\s*\([^)]*\)\s*/g, ' ')
    .replace(/\*+/g, '')
    .replace(/[.;,:]+$/, '')
    .trim();
  if (!s || /\b(?:following|different|either|instead)\b/i.test(s)) return null;
  let qty = 1;
  const m = s.match(/^(\d+|one|two|three|four|a|an)\s+(.+)$/i);
  if (m) {
    qty = toNum(m[1]!) ?? 1;
    s = m[2]!;
  }
  const look = (k: string) => known.get(k) ?? known.get(k.replace(/es$/, '')) ?? known.get(k.replace(/s$/, '')) ?? null;
  const k = key(s);
  // название профиля оружия: «2 Plasma Eradicator - Standards» (Astraeus) — оружие «Plasma Eradicator»
  const name = look(k) ?? (/\s-\s/.test(s) ? look(key(s.split(/\s+-\s+/)[0]!)) : null);
  return { weapon: name ?? s.replace(/^./, (c) => c.toUpperCase()), qty };
}

/** Список «X and Y» / «X, Y and Z» → предметы. */
function parseItems(raw: string, known: Map<string, string>): Item[] | null {
  const parts = norm(raw)
    .replace(/[.;]+$/, '')
    .split(/,\s*(?:and\s+)?|\s+and\s+/i)
    .map((p) => p.trim())
    .filter(Boolean);
  // название оружия с «and» внутри — одно оружие: «dart-bow and tri-blade» (Kroot War Shaper)
  for (let i = 0; i + 1 < parts.length; i++) {
    const joined = `${parts[i]} and ${parts[i + 1]}`;
    if (known.has(key(joined.replace(/^(?:\d+|one|a|an)\s+/i, '')))) parts.splice(i, 2, joined);
  }
  const out: Item[] = [];
  for (const p of parts) {
    const it = parseItem(p, known);
    if (!it) return null;
    out.push(it);
  }
  return out.length ? out : null;
}

/** Строки списка «• 1 X» (без сносок). */
const bullets = (lines: string[]) =>
  lines
    .flatMap((l) => l.split('•'))
    .map((l) => l.trim())
    .filter((l) => l && !/^\*/.test(l));

interface Choices {
  choices: Item[][];
  perModel: number;
  noDup: boolean;
  pairs?: boolean;
  locks?: Item[][];
  oncePerUnit?: boolean;
  starred?: boolean[];
}

/**
 * «(that model’s Storm Bolter cannot be replaced)», «That model’s boltgun cannot be replaced.», сноска «* That model’s
 * galvanic rifle cannot be replaced.» → предметы, которые остаются у модели и не заменяются другими вариантами.
 */
function lockOf(raw: string, known: Map<string, string>): Item[] {
  const m = norm(raw).match(/(?:that|this|these|those) models?'?s?'?\s+(.+?)\s+cannot be replaced/i);
  return (m && parseItems(m[1]!, known)) || [];
}
/** Пометки locks (только скобки в строке варианта) и сноски «*» по сырым строкам вариантов. */
function withLocks(c: Choices, raws: string[], known: Map<string, string>): Choices {
  const locks = raws.map((r) => (/\([^)]*cannot be replaced\)/i.test(r) ? lockOf(r.match(/\([^)]*cannot be replaced\)/i)![0], known) : []));
  const starred = raws.map((r) => /\*/.test(r));
  return { ...c, ...(locks.some((l) => l.length) ? { locks } : {}), ...(starred.some(Boolean) ? { starred } : {}) };
}

/** Правая часть: «1 Killsaw», «one of the following: • …», «up to two of the following …», «1 X and one of the following: …». */
function parseChoices(head: string, rest: string[], known: Map<string, string>): Choices | null {
  let t = norm(head).replace(/^:\s*/, '');
  const raws: string[] = [];
  const list = (prefix: Item[]) => {
    const out: Item[][] = [];
    for (const l of bullets(rest)) {
      raws.push(l);
      const items = parseItems(l, known);
      if (!items) return null;
      out.push([...prefix, ...items]);
    }
    return out.length ? out : null;
  };
  // «(either) 1 twin lightning claws, or two different weapons from the following list:*» / «two different options from …»:
  // одна модель меняет снимаемое оружие на ДВА разных пункта списка — варианты = все пары пунктов (+ одиночная альтернатива)
  let m = t.match(/^(?:(?:either\s+)?(.+?),?\s+or\s+)?two different (?:weapons|options) from the following list\s*\**\s*:?\s*$/i);
  if (m) {
    const items = bullets(rest).map((l) => parseItems(l, known));
    if (!items.length || items.some((x) => !x)) return null;
    const out: Item[][] = [];
    if (m[1]) {
      const alt = parseItems(m[1].replace(/^either\s+/i, ''), known);
      if (!alt) return null;
      out.push(alt);
    }
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) out.push([...items[i]!, ...items[j]!]);
    return { choices: out, perModel: 1, noDup: false, pairs: true };
  }
  // «up to two of the following(, and can take duplicates):»
  m = t.match(/^up to (\w+) of the following(.*)$/i);
  if (m) {
    const n = toNum(m[1]!);
    const c = list([]);
    return n && c ? withLocks({ choices: c, perModel: n, noDup: !/can take duplicate/i.test(m[2]!) }, raws, known) : null;
  }
  // «up to 2 missile drones»
  m = t.match(/^up to (\w+)\s+(.+)$/i);
  if (m && !rest.length) {
    const n = toNum(m[1]!);
    const it = parseItem('1 ' + m[2]!, known);
    return n && it ? { choices: [[it]], perModel: n, noDup: false } : null;
  }
  // «1 axe of Khorne and one of the following:»
  m = t.match(/^(.+?)\s+and\s+(?:one|on|1) of the following\s*[:;]?\s*$/i);
  if (m) {
    const prefix = parseItems(m[1]!, known);
    const c = prefix && list(prefix);
    return c ? withLocks({ choices: c, perModel: 1, noDup: false }, raws, known) : null;
  }
  // «1 Deff Rolla and three of the following: • 1 Kannon • 1 Lobba • 1 Zzap Gun» (Kill Tank): варианты — все наборы из N
  // пунктов с повторами (как прежние «3 Zzap Guns», каждый из которых можно было заменить)
  m = t.match(/^(.+?)\s+and\s+(two|three|four|\d+) of the following\s*[:;]?\s*$/i);
  if (m) {
    const prefix = parseItems(m[1]!, known);
    const n = toNum(m[2]!);
    const items = bullets(rest).map((l) => parseItems(l, known));
    if (!prefix || !n || !items.length || items.some((x) => !x || x.length !== 1)) return null;
    const one = items.map((x) => x![0]!);
    const out: Item[][] = [];
    const walk = (from: number, acc: Item[]) => {
      if (acc.length === n) {
        const counts = new Map<string, Item>();
        for (const it of acc) counts.set(it.weapon, { weapon: it.weapon, qty: (counts.get(it.weapon)?.qty ?? 0) + it.qty });
        out.push([...prefix, ...counts.values()]);
        return;
      }
      for (let i = from; i < one.length; i++) walk(i, [...acc, one[i]!]);
    };
    walk(0, []);
    return { choices: out, perModel: 1, noDup: false };
  }
  // «one of the following (duplicates are not allowed)*:» / «on of the following;» / просто «:» и список
  // «one of the following options (you cannot select the same option more than once):»
  m = t.match(/^(?:(?:one|on|1) of the following(?:\s+options)?)?((?:\s*\([^)]*\)|\s*\*+)*)\s*[:;]*\s*(.*)$/i);
  if (m && (rest.length || /of the following/i.test(t))) {
    const noDup = /duplicates are not allowed|cannot take duplicate/i.test(m[1]!);
    const once = /cannot select the same option/i.test(m[1]!) ? { oncePerUnit: true } : {};
    const inline = m[2]!.trim();
    if (inline && /of the following/i.test(t)) {
      // «one of the following: 1 Kannon, 1 Supa-kannon»
      const out: Item[][] = [];
      for (const part of inline.replace(/\.$/, '').split(/,\s*(?:or\s+)?|\s+or\s+/i)) {
        const items = parseItems(part, known);
        if (!items) return null;
        out.push(items);
        raws.push(part);
      }
      return withLocks({ choices: out, perModel: 1, noDup, ...once }, raws, known);
    }
    if (!inline && rest.length) {
      const c = list([]);
      return c ? withLocks({ choices: c, perModel: 1, noDup, ...once }, raws, known) : null;
    }
  }
  if (rest.length && bullets(rest).length) {
    // текст вида «… with: » уже срезан; иначе после фразы идёт список — неоднозначно
    t = t.replace(/:$/, '');
  }
  const items = parseItems(t, known);
  return items ? withLocks({ choices: [items], perModel: 1, noDup: false }, [t], known) : null;
}

/** Одно и то же имя в единственном/множественном числе: Boy/Boyz, Legionary/Legionaries, Nob/Nobz. */
const sing = (s: string) => s.replace(/ies$/, 'y').replace(/(?<=[^s])z$/, '').replace(/es$/, 'e').replace(/s$/, '');
const groupName = (s: string) => s.split(' with ').map(part => sing(part.replace(/\bknives$/, 'knife'))).join(' with ');
const sameName = (a: string, b: string) => a === b || groupName(a) === groupName(b);
export const sameModelName = (a: string, b: string) => sameName(key(a), key(b));

/** «Кто»: возвращает лимит и тип моделей. */
function parseWho(raw: string, groups: string[]): { limit: Limit; group: string | null; minModels: number } {
  let s = norm(raw).replace(/,$/, '');
  let minModels = 0;
  const cond = s.match(/^if this unit contains (\d+) (?:or more )?models,?\s*(.+)$/i);
  if (cond) {
    minModels = +cond[1]!;
    s = cond[2]!;
  }
  // «… that is equipped with X» / «… equipped with X» — уточнение, лимит не меняет
  s = s.replace(/\s+(?:that|who|which)\s+(?:is|are)\s+equipped with .+$/i, '').replace(/\s+equipped with .+$/i, '');
  const lower = s.toLowerCase();
  const findGroup = (txt: string): string | null => {
    const t = txt.toLowerCase().replace(/\s+models?$/, '').replace(/'s?$/, '').trim();
    if (!t || t === 'model' || t === 'models') return null;
    for (const g of groups) {
      const gl = g.toLowerCase();
      if (sameName(t, gl)) return g;
    }
    return null;
  };
  const withGroup = (limit: Limit, txt: string) => ({ limit, group: findGroup(txt), minModels });

  if (/^(?:this (?:model|unit)|it)$/.test(lower)) return { limit: { kind: 'fixed', n: 1 }, group: null, minModels };
  let m = lower.match(/^(?:any numbers? of|all|each|every)\s+(?:of the\s+)?(.*?)\s*(?:models?)?(?:\s+in this unit)?$/);
  if (m) return withGroup({ kind: 'each' }, m[1]!);
  m = s.match(/^for every (\d+) (.*?) in (?:this|the) unit,?\s+(?:up to\s+)?(\d+|one|a|an|it|this unit)\s*(.*?)\s*(?:models?)?$/i);
  if (m) {
    const n = /^(it|this unit)$/i.test(m[3]!) ? 1 : (toNum(m[3]!) ?? 1);
    const counted = m[2]!.replace(/\s*models?$/i, '');
    return { limit: { kind: 'perN', per: +m[1]!, n }, group: findGroup(m[4] || counted), minModels };
  }
  m = s.match(/^(?:up to\s+)?(\d+|one|a|an)\s+(?:other\s+)?(.*?)\s*(?:models?)?(?:\s+in this unit)?$/i);
  if (m) return withGroup({ kind: 'fixed', n: toNum(m[1]!) ?? 1 }, m[2]!);
  m = s.match(/^the\s+(.+)$/i);
  if (m) return withGroup({ kind: 'fixed', n: 1 }, m[1]!);
  return withGroup({ kind: 'fixed', n: 1 }, s);
}

/** Одна фраза варианта (первая строка + строки списка после неё). */
function parseSentence(firstRaw: string, rest: string[], ctx: { key: string; index: number; text: string; groups: string[]; known: Map<string, string>; minModels?: number; maxModels?: number; perUnit?: number; share?: string | null }): ParsedOption | null {
  let first = norm(firstRaw).replace(/\*+$/, '').replace(/\.$/, '').trim();
  // опечатка выгрузки: «This model's twin heavy bolter replaced with …» (без «can be»)
  if (!/\bcan\b/i.test(first)) first = first.replace(/^(.+?)\s+replaced with\s+/i, '$1 can be replaced with ');
  // «This model must be equipped with one of the following» — выбор из списка (обязательность не проверяется)
  first = first.replace(/\bmust be equipped with\b/i, 'can be equipped with');
  // «Each model can have each shuriken cannon it is equipped with replaced with …» — каждая штука отдельно
  let perInstance = false;
  const inst = first.match(/^(.+?)\s+can\s+have\s+each\s+(.+?)\s+(?:it|they)\s+(?:is|are)\s+equipped with\s+replaced with\s+(.*)$/i);
  if (inst) {
    first = `${inst[1]} can have their ${inst[2]} replaced with ${inst[3]}`;
    perInstance = true;
  }
  let requires: Item[] = [];
  let forbids: Item[] = [];
  const cond = first.match(/^if (?:this|the|that) (.+?)\s+(?:is|has been)\s+(not\s+)?equipped with (.+?),\s*(?:its|their|it)\s+(.+)$/i);
  if (cond) {
    const items = parseItems(cond[3]!, ctx.known);
    if (!items) return null;
    if (cond[2]) forbids = items;
    else requires = items;
    const subj = /^(?:model|unit)$/i.test(cond[1]!) ? 'This model' : 'The ' + cond[1];
    first = /^can\b/i.test(cond[4]!) ? `${subj} ${cond[4]}` : `${subj}'s ${cond[4]}`;
  }
  const patterns: { re: RegExp; add?: boolean; instance?: boolean; haveN?: boolean }[] = [
    { re: /^(.+?)\s+can\s+(?:each\s+)?have\s+(?:its|their|his|her)\s+(.+?)\s+replaced\s+(?:with\b\s*)?(.*)$/i },
    { re: /^(.+?)'s?\s+(.+?)\s+can\s+each\s+(?:be\s+)?replaced\s+(?:with\b\s*)?(.*)$/i, instance: true },
    { re: /^(.+?)'s?\s+(.+?)\s+can\s+(?:be\s+)?replaced?\s+(?:with\b\s*)?(.*)$/i },
    { re: /^(.+?)\s+can\s+(?:each\s+)?replace\s+(?:one of\s+)?(?:its|their|his|her)\s+(.+?)\s+with\s*(.*)$/i },
    { re: /^(.+?)\s+can\s+(?:each\s+)?be\s+equipped\s+(?:with\s+)?(.*)$/i, add: true },
    { re: /^(.+?)\s+can\s+have\s+((?:\d+|one|a|an)\s+.+)$/i, add: true },
  ];
  const isKnown = (raw: string) => (parseItems(raw, ctx.known) ?? []).every((it) => ctx.known.has(key(it.weapon)));
  for (const p of patterns) {
    let m = first.match(p.re);
    if (!m) continue;
    if (p.re.source.includes("'s?")) {
      // «The Acothyst's twin torturer's tools can be replaced …» — пробуем каждое «'s»
      const pre = m[1]! + "'s " + m[2]!;
      const cuts = [...pre.matchAll(/'s?\s+/g)].map((x) => [x.index!, x[0].length] as const);
      for (const [at, len] of cuts) {
        const who = pre.slice(0, at);
        const what = pre.slice(at + len);
        if (isKnown(what)) {
          m = Object.assign([m[0], who, what, m[3]], { index: 0, input: first }) as unknown as RegExpMatchArray;
          break;
        }
      }
    }
    const who = parseWho(m[1]!, ctx.groups);
    const from = p.add ? [] : parseItems(m[2]!, ctx.known);
    const ch = parseChoices(p.add ? m[2]! : m[3]!, rest, ctx.known);
    if (!from || !ch) return null;
    let limit = who.limit;
    // «For every 5 models in this unit: • 1 model's …» — подпункт получает лимит «на каждые 5»
    if (ctx.perUnit && limit.kind === 'fixed') limit = { kind: 'perN', per: ctx.perUnit, n: limit.n };
    // «This model's 2 autocannons can each be replaced» — каждая штука отдельно
    if (p.instance && limit.kind === 'fixed' && from.length === 1 && from[0]!.qty > 1) {
      limit = { kind: 'fixed', n: limit.n * from[0]!.qty };
      from[0] = { ...from[0]!, qty: 1 };
    }
    return {
      key: ctx.key,
      index: ctx.index,
      text: ctx.text,
      group: who.group,
      limit,
      minModels: Math.max(who.minModels, ctx.minModels ?? 0),
      maxModels: ctx.maxModels ?? Infinity,
      from,
      requires,
      forbids,
      choices: ch.choices,
      perModel: ch.perModel,
      noDup: ch.noDup,
      share: ctx.share ?? null,
      ...(ch.pairs ? { pairs: true } : {}),
      ...(perInstance ? { perInstance: true } : {}),
      ...(ch.locks ? { locks: ch.locks } : {}),
      ...(ch.oncePerUnit ? { oncePerUnit: true } : {}),
      ...(ch.starred ? { starred: ch.starred } : {}),
    };
  }
  return null;
}

/** Разобрать одну запись вариантов (может дать несколько вариантов — подпункты). */
export function parseOption(text: string, index: number, groups: string[], known: Map<string, string>): ParsedOption[] | null | 'none' {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  let first = norm(lines[0] ?? '');
  // вся фраза со сноской: «… can be equipped with 1 excruciator maul.*»
  const starAll = /\*\s*$/.test(first);
  first = first.replace(/\*+$/, '');
  // отдельное предложение: «… replaced with 1 power fist. That model’s boltgun cannot be replaced.»
  let sentenceLock: Item[] = [];
  const sl = first.match(/^(.+?\.)\s*((?:that|this) model'?s?'?\s+.+?\s+cannot be replaced)\.?$/i);
  if (sl) {
    sentenceLock = lockOf(sl[2]!, known);
    first = sl[1]!.replace(/\.$/, '');
  }
  // опечатка выгрузки: «… can each have their Piranha burst cannon can be replaced with …»
  first = first.replace(/(\bhave\s+(?:its|their)\s+.+?)\s+can be replaced with\b/i, '$1 replaced with');
  const rest = lines.slice(1);
  // сноска в той же записи (вставка из конструктора сайта): «* That model’s storm bolter cannot be replaced.»
  const inlineNote = rest.find((l) => /^\*/.test(l) && /cannot be replaced/i.test(l));
  if (!first || /^none\.?$/i.test(first)) return 'none';
  // сноски и пояснения («* cannot be replaced», «X is equipped with: …») — не варианты
  // пояснения в скобках («(that model’s Storm Bolter cannot be replaced)») и «but cannot take duplicates» — часть варианта, не сноска
  const plain = first.replace(/\([^)]*\)/g, '').replace(/,?\s*but cannot take duplicates/i, '');
  if (/^\*/.test(first) || /cannot (?:be (?:replaced|equipped|selected)|take|select)|is equipped with:|are equipped with:|^this weapon/i.test(plain)) return 'none';
  const ctx = { index, text, groups, known };
  /** закрепления из отдельного предложения, сноски в той же записи и «*» после всей фразы */
  const mark = (o: ParsedOption): ParsedOption => {
    const n = o.choices.length;
    const locks = o.choices.map((_, ci) => [...(o.locks?.[ci] ?? []), ...sentenceLock, ...(inlineNote && (starAll || o.starred?.[ci]) ? lockOf(inlineNote, known) : [])]);
    const starred = o.choices.map((_, ci) => starAll || !!o.starred?.[ci]);
    return {
      ...o,
      ...(locks.some((l) => l.length) ? { locks } : {}),
      ...(starred.some(Boolean) && n ? { starred } : {}),
    };
  };

  // «If this unit contains 10 (or more / or fewer) models: • …» и «For every 5 models in this unit: • …»
  let m = first.match(/^(?:if this unit contains (\d+) (or more |or fewer )?models|for every (\d+) models in (?:this|the) unit)\s*:?$/i);
  if (m && rest.length) {
    const out: ParsedOption[] = [];
    const subs = bullets(rest);
    const sub = m[3]
      ? { perUnit: +m[3]! }
      : /fewer/i.test(m[2] ?? '')
        ? { maxModels: +m[1]! }
        : { minModels: +m[1]! };
    for (let k = 0; k < subs.length; k++) {
      const o = parseSentence(subs[k]!, [], { ...ctx, key: `${index}.${k}`, ...sub });
      if (!o) return null;
      out.push(mark(o));
    }
    return out.length ? out : null;
  }
  // «The Sergeant can do one of the following: • Replace its X with Y. • Be equipped with Z.»
  m = first.match(/^(.+?)\s+can do one of the following\s*:?$/i);
  if (m && rest.length) {
    const who = m[1]!;
    const out: ParsedOption[] = [];
    const subs = bullets(rest);
    for (let k = 0; k < subs.length; k++) {
      const sub = subs[k]!.replace(/^./, (c) => c.toLowerCase());
      const o = parseSentence(`${who} can ${sub}`, [], { ...ctx, key: `${index}.${k}`, share: String(index) });
      if (!o) return null;
      out.push(o);
    }
    return out.length ? out : null;
  }
  // «Up to 2 Chaos Bikers can each have their combi-bolter replaced with 1 combi-weapon, or can be equipped with one of the following: • …»
  // — два взаимоисключающих варианта с общим лимитом моделей
  m = first.match(/^(.+?)\s+can\s+(each\s+)?have\s+(.+?)\s+replaced with\s+(.+?),\s*or\s+can\s+be\s+equipped\s+with\s+(.+)$/i);
  if (m) {
    const a = parseSentence(`${m[1]} can ${m[2] ?? ''}have ${m[3]} replaced with ${m[4]}`, [], { ...ctx, key: `${index}.0`, share: String(index) });
    const b = parseSentence(`${m[1]} can ${m[2] ? 'each ' : ''}be equipped with ${m[5]}`, rest, { ...ctx, key: `${index}.1`, share: String(index) });
    return a && b ? [mark(a), mark(b)] : null;
  }
  // «… have its bolt revolver and plasma knife or its bolt shotgun replaced with …», «1 model’s gauss scalpel or tesla caster
  // can be replaced with …»: заменяется то, что есть у модели, — подпункты с общим лимитом моделей
  const alt =
    first.match(/^(.+?\bhave\s+(?:its|their)\s+)(.+?)\s+or\s+(?:its\s+|their\s+|a\s+|an\s+)?(.+?)(\s+replaced with\b.*)$/i) ??
    first.match(/^(.+?'s?\s+)(.+?)\s+or\s+(?:its\s+|their\s+|a\s+|an\s+)?(.+?)(\s+can\s+(?:each\s+)?be replaced with\b.*)$/i);
  if (alt && !/\bone of the following\b/i.test(alt[2]!) && parseItems(alt[2]!, known) && parseItems(alt[3]!, known)) {
    const out: ParsedOption[] = [];
    for (const [k, what] of [alt[2]!, alt[3]!].entries()) {
      const o = parseSentence(`${alt[1]}${what}${alt[4]}`, rest, { ...ctx, key: `${index}.${k}`, share: String(index) });
      if (!o) return null;
      out.push(mark(o));
    }
    return out;
  }
  const one = parseSentence(first, rest, { ...ctx, key: String(index) });
  return one ? [mark(one)] : null;
}

// ---------- состав отряда ----------

/** Типы моделей и их число при выбранном размере отряда. */
type CompositionSheet = Pick<Datasheet, 'composition' | 'stats'> & Partial<Pick<Datasheet, 'loadout' | 'linkedSizes'>>;
type Counts = Record<string, number>;

// A footnote may require a minimum number of the other group for the last optional model.
function restrictPair(ds: CompositionSheet, models: number) {
  const match = ds.loadout?.match(/^\* This unit can only contain (\d+) (.+?) if it also contains (\d+) (.+?)\.$/im);
  if (!match || ds.composition.length !== 2) return ds;
  const [a, b] = ds.composition.map(line => line.match(/^(\d+)-(\d+) (.+)$/));
  if (!a || !b || a[3] !== match[4] || b[3] !== match[2] + '*' || b[2] !== match[1] || a[2] !== match[3]) return ds;
  const max = models && models < +a[2]! + +b[2]! ? +b[2]! - 1 : +b[2]!;
  return { ...ds, composition: [a[0], b[1] + '-' + max + ' ' + match[2]] };
}

export function modelGroups(sheet: CompositionSheet, models: number, counts?: Counts): ModelGroup[] {
  const ds = restrictPair(sheet, models);
  // варианты состава разделены строкой «OR»; в строке может быть «1 X and 9 Y» или «1 X, 2 Y and 3 Z»
  const alts: { name: string; min: number; max: number }[][] = [[]];
  for (const line0 of ds.composition) {
    const line = norm(line0.split('\n')[0]!).replace(/:.*$/, '');
    if (/^or$/i.test(line)) {
      alts.push([]);
      continue;
    }
    if (/maximum/i.test(line)) continue;
    const parts = line.split(/,\s*|\s+and\s+(?=\d)/i);
    for (const part of parts) {
      const m = part.match(/^(\d+)(?:\s*-\s*(\d+))?\s+(.+?)(?:\s+models?)?(?:\s+–.*)?$/i);
      if (m) alts[alts.length - 1]!.push({ name: m[3]!.replace(/\s*\(.*\)$/, ''), min: +m[1]!, max: +(m[2] ?? m[1]!) });
    }
  }
  const options = alts.filter((a) => a.length);
  const fits = (a: { min: number; max: number }[]) => {
    const lo = a.reduce((s, g) => s + g.min, 0);
    const hi = a.reduce((s, g) => s + g.max, 0);
    return models >= lo && models <= hi;
  };
  const raw = options.find(fits) ?? options[options.length - 1] ?? [];
  if (counts && validCounts(raw, models, counts)) return raw.map(g => ({ ...g, count: counts[g.name]! }));
  const preset = ds.linkedSizes?.find(s => s.models === models)?.compositions?.[0]?.counts;
  if (preset && validCounts(raw, models, preset)) return raw.map(g => ({ ...g, count: preset[g.name]! }));
  const sumMin = raw.reduce((s, g) => s + g.min, 0);
  const sumMax = raw.reduce((s, g) => s + g.max, 0);
  const t = sumMax > sumMin ? Math.min(1, Math.max(0, (models - sumMin) / (sumMax - sumMin))) : 0;
  const out = raw.map((g) => ({ ...g, count: Math.round(g.min + t * (g.max - g.min)) }));
  // поправка округления: разница — самой большой группе
  const diff = models - out.reduce((s, g) => s + g.count, 0);
  if (diff && out.length) {
    const big = out.reduce((a, b) => (b.max - b.min > a.max - a.min ? b : a));
    big.count = Math.max(big.min, Math.min(big.max, big.count + diff));
  }
  return out;
}

function validCounts(groups: Omit<ModelGroup, 'count'>[], models: number, counts: Counts) {
  return groups.length > 1 && Object.keys(counts).length === groups.length &&
    groups.every(g => {
      const n = counts[g.name];
      return n != null && Number.isInteger(n) && n >= g.min && n <= g.max;
    }) && groups.reduce((s, g) => s + counts[g.name]!, 0) === models;
}

/** Only coordinate independent ranges with one group taking the remaining models. */
export function compositionEditor(ds: Datasheet, models: number, counts?: Counts) {
  const lines = ds.composition.filter(s => !/^This unit can contain a maximum of \d+ models\.$/i.test(s));
  if (lines.length < 2 || !lines.every(s => /^\d+(?:-\d+)? [^,;:*\n]+$/.test(s) && !/\b(?:or|and)\b/i.test(s))) return null;
  const groups = modelGroups(ds, models, counts);
  if (groups.reduce((sum, g) => sum + g.count, 0) !== models) return null;
  if (groups.length !== lines.length || new Set(groups.map(g => g.name)).size !== groups.length) return null;
  const min = groups.reduce((sum, g) => sum + g.min, 0);
  const max = groups.reduce((sum, g) => sum + g.max, 0);
  if (models <= min || models >= max || groups.filter(g => g.max > g.min).length < 2) return null;
  const balance = groups.reduce((a, b) => b.max - b.min > a.max - a.min ? b : a);
  const confirmed = !!counts && validCounts(groups, models, counts);
  return { groups, balance, confirmed };
}

/** Названия оружия инфолиста (ключ — в нижнем регистре). */
function knownWeapons(ds: Pick<Datasheet, 'weapons' | 'defaultLoadout'>): Map<string, string> {
  const known = new Map<string, string>();
  for (const w of ds.weapons) known.set(key(w.name), w.name);
  for (const r of ds.defaultLoadout) for (const it of r.items) if (!known.has(key(it.weapon))) known.set(key(it.weapon), it.weapon);
  return known;
}

const cache = new WeakMap<object, OptionsInfo>();

/** Сколько штук оружия у одной модели по стандартному снаряжению («Every model is equipped with: 2 shuriken cannons»). */
function perModelQty(ds: Pick<Datasheet, 'defaultLoadout'>, weapon: string): number {
  let q = 0;
  for (const r of ds.defaultLoadout) for (const it of r.items) if (key(it.weapon) === key(weapon)) q = Math.max(q, it.qty);
  return q;
}

/**
 * Пара пунктов для «two different weapons from the following list» с учётом сноски «*»:
 *   «only … two ranged weapons if one of them is a Pistol (and it can only have one Pistol)»;
 *   «only … two ranged weapons if one of them is a cyclone missile launcher and the other is either a storm bolter or a combi-weapon».
 * Без сноски — любые пары разных пунктов.
 */
function pairAllowed(ds: Pick<Datasheet, 'weapons'>, choice: Item[], footnotes: string[]): boolean {
  const prof = (w: string) => ds.weapons.find((x) => key(x.name) === key(w))?.profiles ?? [];
  const ranged = choice.filter((it) => prof(it.weapon).some((p) => p.type === 'Ranged'));
  const pistols = ranged.filter((it) => prof(it.weapon).some((p) => /\bpistol\b/i.test(p.keywords)));
  for (const f of footnotes) {
    if (/two ranged weapons if one of them is a pistol/i.test(f)) {
      if (ranged.length >= 2 && pistols.length !== 1) return false;
      if (pistols.length > 1) return false;
    }
    const m = f.match(/two ranged weapons if one of them is (?:a |an )?(.+?) and the other is either (?:a |an )?(.+?) or (?:a |an )?(.+?)\.?$/i);
    if (m) {
      if (ranged.length > 2) return false;
      if (ranged.length === 2) {
        const names = ranged.map((it) => key(it.weapon));
        const one = names.filter((n) => n === key(m[1]!)).length === 1;
        const other = names.some((n) => n === key(m[2]!) || n === key(m[3]!));
        if (!one || !other) return false;
      }
    }
  }
  return true;
}

/** Все варианты снаряжения инфолиста (с кешем). */
export function optionsOf(ds: Datasheet): OptionsInfo {
  const hit = cache.get(ds);
  if (hit) return hit;
  const groups = modelGroups(ds, 0).map((g) => g.name);
  const known = knownWeapons(ds);
  const parsed: ParsedOption[] = [];
  const unparsed: number[] = [];
  const notes: number[] = [];
  ds.options.forEach((o, i) => {
    const r = parseOption(o.text, i, groups, known);
    if (r === 'none') {
      if (!/^none\.?$/i.test(o.text.trim())) notes.push(i);
      return;
    }
    if (r) parsed.push(...r);
    else unparsed.push(i);
  });
  const footnotes = ds.options.filter((o) => /^\*/.test(o.text.trim())).map((o) => o.text);
  // сноска отдельной записью: «* That model’s galvanic rifle cannot be replaced.» — закрепление для вариантов со «*»
  const lockNote = footnotes.find((f) => /cannot be replaced/i.test(f));
  for (const o of parsed) {
    if (lockNote && !o.pairs && o.starred?.some(Boolean)) {
      const l = lockOf(lockNote, known);
      o.locks = o.choices.map((_, ci) => [...(o.locks?.[ci] ?? []), ...(o.starred![ci] ? l : [])]);
    }
    if (o.pairs) o.choices = o.choices.filter((c) => pairAllowed(ds, c, footnotes));
    // «each shuriken cannon it is equipped with»: на модели их несколько — каждая заменяется отдельно
    if (o.perInstance && o.from.length === 1) o.perModel = Math.max(1, perModelQty(ds, o.from[0]!.weapon));
  }
  // снимаемый предмет назван иначе, чем в стандартном снаряжении («Furioso fists» ↔ «Twin Furioso fists», «twin hellstrike
  // missile launchers» ↔ «Twin hellstrike launcher», «ranged weapon» ↔ единственное стрелковое оружие): если такого предмета
  // нет ни в стандартном снаряжении, ни в вариантах, а подходит ровно один стандартный — берём его
  const defaults = [...new Set(ds.defaultLoadout.flatMap((r) => r.items.map((it) => it.weapon)))];
  const gained = new Set(parsed.flatMap((o) => o.choices.flat().map((it) => kv(it.weapon))));
  const has = (w: string) => defaults.some((d) => kv(d) === kv(w)) || gained.has(kv(w));
  const toks = (w: string) => new Set(key(w).split(/\s+/).map((t) => t.replace(/(?:es|s)$/, '')).filter(Boolean));
  const alias = (w: string): string | null => {
    const kind = key(w).match(/^(ranged|melee) weapons?$/)?.[1];
    if (kind) {
      const m = defaults.filter((d) => ds.weapons.find((x) => kv(x.name) === kv(d))?.profiles.every((p) => (kind === 'melee') === (p.type === 'Melee')));
      return m.length === 1 ? m[0]! : null;
    }
    const a = toks(w);
    if (a.size < 2) return null;
    const m = defaults.filter((d) => {
      const b = toks(d);
      return [...a].every((t) => b.has(t)) || [...b].every((t) => a.has(t));
    });
    return m.length === 1 ? m[0]! : null;
  };
  for (const o of parsed) o.from = o.from.map((f) => (has(f.weapon) ? f : { ...f, weapon: alias(f.weapon) ?? f.weapon }));
  const info = { parsed, unparsed, notes };
  cache.set(ds, info);
  return info;
}

// ---------- стандартное снаряжение и замены ----------

/** К какому типу моделей относится строка стандартного снаряжения («Every Nob» → Nob). */
function ruleGroup(r: LoadoutRule, groups: ModelGroup[]): ModelGroup | null {
  const s = norm(r.subject).toLowerCase().replace(/^(?:every|each|the|this|one|1)\s+/, '').replace(/\s+models?$/, '');
  for (const g of groups) if (sameName(s, g.name.toLowerCase())) return g;
  return null;
}

/**
 * Строка стандартного снаряжения относится к необязательной модели состава («0-1 Chapter Ancient model»): взята ли она,
 * определяется по подтверждённому составу. Пока состав не подтверждён, сохраняется ручной счётчик.
 */
export function optionalRule(ds: Pick<Datasheet, 'composition' | 'stats'>, r: LoadoutRule): boolean {
  const g = ruleGroup(r, modelGroups(ds, 0));
  return !!g && g.min === 0;
}

/** Сколько моделей получает строку стандартного снаряжения. */
export function ruleCount(r: LoadoutRule, rules: LoadoutRule[], groups: ModelGroup[], models: number, addonCount: (subject: string) => number | null, confirmed = false): number {
  const add = addonCount(r.subject);
  if (add !== null) return add;
  const g = ruleGroup(r, groups);
  if (confirmed && g && r.who === 'one') return Math.min(g.count, 1);
  if (g && groups.length > 1 && (r.who === 'rest' || r.who === 'all')) return g.count;
  if (r.who === 'all') return models;
  if (r.who === 'one') return models > 0 ? 1 : 0;
  if (typeof r.who === 'number') return Math.min(r.who, models);
  // «остальные»: все, кроме тех, у кого своя строка
  const taken = rules.filter((x) => x !== r && addonCount(x.subject) === null).reduce((s, x) => {
    const xg = ruleGroup(x, groups);
    if (x.who === 'one') return s + (confirmed && xg ? Math.min(xg.count, 1) : 1);
    if (typeof x.who === 'number') return s + x.who;
    if (xg && groups.length > 1) return s + xg.count;
    return s;
  }, 0);
  return Math.max(0, models - taken);
}

/** A collective choice applies to the whole eligible group, not to the sergeant or other groups. */
export function uniformOption(o: ParsedOption): boolean {
  return o.limit.kind === 'each' && o.perModel === 1 &&
    /^all (?:of the )?(?:.+? )?models in this unit can each (?:have their|be equipped with)\b/i.test(o.text.trim());
}

/** Лимит варианта при текущем составе. */
export function optionLimit(o: ParsedOption, groups: ModelGroup[], models: number): number {
  if (models < o.minModels || models > o.maxModels) return 0;
  const size = o.group ? (groups.find((g) => g.name === o.group)?.count ?? 0) : models;
  if (o.limit.kind === 'each' || (o.group && groups.some(g => g.name === o.group && g.count === 0))) return size;
  if (o.limit.kind === 'fixed') return Math.min(o.limit.n, size || models);
  return Math.min(size || models, Math.floor(models / o.limit.per) * o.limit.n);
}

/** Выбор игрока: номер варианта → сколько моделей взяли каждый вариант замены. */
export type Picks = Record<string, number[]>;

export interface LoadoutResult {
  loadout: Record<string, number>;
  /** выбор, который нарушает лимиты или снимает оружие, которого нет */
  problems: string[];
  /** сколько можно поставить на каждый вариант (для счётчиков в интерфейсе) */
  max: Record<string, number[]>;
  limits: Record<string, number>;
}

const kv = (s: string) => s.toLowerCase().replace(/[’‘`]/g, "'");

/** Снаряжение = стандартное + замены; проверка лимитов и наличия заменяемого оружия. */
export function applyPicks(ds: Datasheet, base: Record<string, number>, picks: Picks | undefined, models: number, counts?: Counts): LoadoutResult {
  const info = optionsOf(ds);
  const groups = modelGroups(ds, models, counts);
  const problems: string[] = [];
  const pool = new Map<string, { name: string; n: number }>();
  for (const [w, n] of Object.entries(base)) pool.set(kv(w), { name: w, n });
  const have = (w: string) => pool.get(kv(w))?.n ?? 0;
  const countsOf = (o: ParsedOption) => (picks?.[o.key] ?? []).map((n) => (n > 0 ? Math.floor(n) : 0));
  // «(that model’s X cannot be replaced)»: X у моделей с этим вариантом остаётся — другие варианты его не снимают
  const lockedBy = (o: ParsedOption, w: string) =>
    countsOf(o).reduce((s, n, ci) => s + n * (o.locks?.[ci] ?? []).reduce((q, it) => q + (kv(it.weapon) === kv(w) ? it.qty : 0), 0), 0);
  const lockedNames = new Map<string, string>();
  for (const o of info.parsed) for (const l of o.locks ?? []) for (const it of l) lockedNames.set(kv(it.weapon), it.weapon);
  const locked = (w: string) => info.parsed.reduce((s, o) => s + lockedBy(o, w), 0);
  /** сколько штук X может снять вариант o: без закреплённых другими вариантами */
  const free = (o: ParsedOption, w: string) => have(w) - (locked(w) - lockedBy(o, w));
  const take = (w: string, n: number) => {
    const p = pool.get(kv(w));
    if (!p || p.n < n) return false;
    p.n -= n;
    return true;
  };
  const give = (w: string, n: number) => {
    const p = pool.get(kv(w));
    if (p) p.n += n;
    else pool.set(kv(w), { name: w, n });
  };
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

  // A named subgroup cannot spend copies carried by the rest of the squad.
  // Keep the squad pool as an additional bound for options open to any model.
  const remaining = new Map<string, Map<string, number>>();
  for (const g of groups) {
    const scoped = info.parsed.filter(o => o.group === g.name);
    if (!scoped.length || g.count === models) continue;
    const stock = new Map<string, number>();
    const add = (it: Item, n: number) => {
      const k = kv(it.weapon);
      stock.set(k, (stock.get(k) ?? 0) + n * it.qty);
    };
    for (const r of ds.defaultLoadout) {
      const owner = ruleGroup(r, groups);
      if (owner ? owner !== g : r.who !== 'all') continue;
      const n = r.who === 'one' ? 1 : typeof r.who === 'number' ? r.who : g.count;
      for (const it of r.items) add(it, Math.min(n, g.count));
    }
    // A later swap may use equipment obtained by this same group.
    for (const o of scoped) countsOf(o).forEach((n, i) => {
      if (n) for (const it of o.choices[i] ?? []) add(it, n);
    });
    for (const o of scoped) for (const it of o.from) {
      if (!stock.has(kv(it.weapon))) continue; // unknown owner: use the squad limit
      add(it, -sum(countsOf(o)));
      if (stock.get(kv(it.weapon))! < 0) problems.push(tr(
        `«${g.name}»: не хватает ${it.weapon} для выбранных замен`,
        `“${g.name}”: not enough ${it.weapon} for the selected swaps`,
      ));
    }
    remaining.set(g.name, stock);
  }

  // лимиты: моделей на вариант, предметов на вариант (× perModel), общий лимит подпунктов
  const limits: Record<string, number> = {};
  for (const o of info.parsed) limits[o.key] = optionLimit(o, groups, models);
  const shareLimit = new Map<string, number>();
  const shareUsed = new Map<string, number>();
  for (const o of info.parsed) {
    if (!o.share) continue;
    shareLimit.set(o.share, Math.min(shareLimit.get(o.share) ?? Infinity, limits[o.key]!));
    shareUsed.set(o.share, (shareUsed.get(o.share) ?? 0) + sum(countsOf(o)));
  }

  for (const o of info.parsed) {
    const counts = countsOf(o);
    const total = sum(counts);
    if (!total) continue;
    const name = shortText(o);
    if (o.requires.some((r) => have(r.weapon) < 1)) problems.push(tr(`«${name}»: нужно ${o.requires.map((r) => r.weapon).join(' + ')}`, `“${name}”: requires ${o.requires.map((r) => r.weapon).join(' + ')}`));
    if (o.forbids.some((r) => have(r.weapon) > 0)) problems.push(tr(`«${name}»: нельзя вместе с ${o.forbids.map((r) => r.weapon).join(' + ')}`, `“${name}”: cannot be combined with ${o.forbids.map((r) => r.weapon).join(' + ')}`));
    const cap = limits[o.key]! * o.perModel;
    if (uniformOption(o) && total <= cap && !o.choices.some((_, i) => counts[i] === cap && cap > 0)) {
      problems.push(tr(
        `«${name}»: выберите один вариант для всех моделей${o.group ? ' (' + o.group + ')' : ''} или снимите замену`,
        `“${name}”: choose one option for all models${o.group ? ' (' + o.group + ')' : ''} or undo the swap`,
      ));
    }
    if (total > cap) problems.push(tr(`«${name}»: выбрано ${total}, можно не больше ${cap}`, `“${name}”: ${total} chosen, maximum ${cap}`));
    if (o.noDup && counts.some((n) => n > limits[o.key]!)) problems.push(tr(`«${name}»: один и тот же вариант — не больше ${limits[o.key]}`, `“${name}”: the same option no more than ${limits[o.key]} times`));
    if (o.oncePerUnit && counts.some((n) => n > 1)) problems.push(tr(`«${name}»: каждый вариант — не больше одного раза на отряд`, `“${name}”: each option at most once per unit`));
    counts.forEach((n, ci) => {
      const choice = o.choices[ci];
      if (!n || !choice) return;
      for (const f of o.from) {
        const need = f.qty * n;
        if (have(f.weapon) >= need && free(o, f.weapon) < need) problems.push(tr(`«${name}»: ${f.weapon} заменить нельзя — его оставляет другой выбранный вариант`, `“${name}”: ${f.weapon} cannot be swapped — another chosen option keeps it`));
        if (!take(f.weapon, need)) problems.push(tr(`«${name}»: в отряде нет ${need}× ${f.weapon} для замены`, `“${name}”: the unit has no ${need}× ${f.weapon} to swap`));
      }
      for (const it of choice) give(it.weapon, it.qty * n);
    });
  }
  for (const [sh, used] of shareUsed) if (used > shareLimit.get(sh)!) problems.push(tr(`Можно выбрать только один из взаимоисключающих вариантов (выбрано ${used})`, `Only one of the mutually exclusive options can be chosen (${used} chosen)`));
  // закреплённые предметы должны остаться в снаряжении («Storm Bolter этой модели нельзя заменить»)
  for (const w of lockedNames.values()) if (locked(w) > have(w)) problems.push(tr(`${w}: нужно ${locked(w)} шт. для выбранных вариантов (его нельзя заменить), в отряде ${have(w)}`, `${w}: ${locked(w)} needed for the chosen options (it cannot be swapped), the unit has ${have(w)}`));

  // максимум для каждого счётчика (с учётом остальных выборов)
  const max: Record<string, number[]> = {};
  for (const o of info.parsed) {
    const counts = countsOf(o);
    const lim = limits[o.key]!;
    max[o.key] = o.choices.map((_, ci) => {
      const mine = counts[ci] ?? 0;
      const others = sum(counts) - mine;
      let m = lim * o.perModel - others;
      if (o.noDup) m = Math.min(m, lim);
      if (o.oncePerUnit) m = Math.min(m, 1);
      if (o.share) m = Math.min(m, mine + shareLimit.get(o.share)! - shareUsed.get(o.share)!);
      if ((o.requires.some((r) => have(r.weapon) < 1) || o.forbids.some((r) => have(r.weapon) > 0)) && !mine) m = 0;
      for (const f of o.from) {
        const local = o.group ? remaining.get(o.group)?.get(kv(f.weapon)) : undefined;
        const available = Math.min(free(o, f.weapon), local ?? Infinity);
        m = Math.min(m, mine + Math.floor(Math.max(0, available) / f.qty));
      }
      // вариант, который закрепляет предмет, — не больше, чем свободных штук этого предмета
      for (const it of o.locks?.[ci] ?? []) {
        const back = o.choices[ci]!.some((x) => kv(x.weapon) === kv(it.weapon)) && o.from.some((x) => kv(x.weapon) === kv(it.weapon));
        if (!back) m = Math.min(m, mine + Math.floor(Math.max(0, have(it.weapon) - locked(it.weapon)) / it.qty));
      }
      return Math.max(0, m);
    });
  }

  const loadout: Record<string, number> = {};
  for (const p of pool.values()) if (p.n > 0) loadout[p.name] = p.n;
  return { loadout, problems, max, limits };
}

/** Короткое описание варианта: «Power Klaw → Killsaw». */
export function shortText(o: ParsedOption): string {
  const f = o.from.map((i) => (i.qty > 1 ? `${i.qty}× ` : '') + i.weapon).join(' + ');
  const to = o.choices.map((c) => c.map((i) => (i.qty > 1 ? `${i.qty}× ` : '') + i.weapon).join(' + ')).join(' / ');
  return f ? `${f} → ${to}` : `+ ${to}`;
}

/** Подпись «кто»: «любая модель», «1 на каждые 10 моделей», «Nob». */
export function whoText(o: ParsedOption, lang: EngineLang = 'ru'): string {
  return withLang(lang, () => whoTextIn(o));
}
function whoTextIn(o: ParsedOption): string {
  const g = o.group ? ` (${o.group})` : '';
  if (uniformOption(o)) return tr('все модели', 'all models') + g;
  if (o.share) return tr('один из вариантов', 'one of the options') + g;
  if (o.limit.kind === 'each') return tr(`любое число моделей${g}`, `any number of models${g}`);
  if (o.limit.kind === 'perN') return tr(`${o.limit.n} на каждые ${o.limit.per} моделей${g}`, `${o.limit.n} per ${o.limit.per} models${g}`);
  return tr(
    (o.limit.n === 1 ? '1 модель' : `до ${o.limit.n} моделей`) + g + (o.minModels ? `, если в отряде ${o.minModels}+` : ''),
    (o.limit.n === 1 ? '1 model' : `up to ${o.limit.n} models`) + g + (o.minModels ? `, if the unit has ${o.minModels}+` : ''),
  );
}

/** Есть ли хоть одна замена. */
export const hasPicks = (picks: Picks | undefined) => !!picks && Object.values(picks).some((c) => c.some((n) => n > 0));

/** Drop only choices which cannot be taken at the selected size. Preserve partial and unknown choices. */
export function withoutUnavailablePicks(options: ParsedOption[], limits: Record<string, number>, picks: Picks) {
  const next = { ...picks };
  const removed: string[] = [];
  for (const option of options) {
    if (limits[option.key] !== 0 || !next[option.key]?.some((n) => n > 0)) continue;
    removed.push(shortText(option));
    delete next[option.key];
  }
  return { removed, picks: Object.keys(next).length ? next : null };
}

/** Only display counts proven by the composition. Intermediate sizes may have multiple allocations. */
export function exactComposition(ds: Datasheet, models: number, counts?: Counts) {
  const editor = counts && compositionEditor(ds, models, counts);
  if (editor?.confirmed) return editor.groups.filter(g => g.count > 0);
  const variants = restrictPair(ds, models).composition.filter(s => !/^This unit can contain a maximum of \d+ models\.$/i.test(s)).join('\n').split(/\nOR\n/i);
  const fitting: ModelGroup[][] = [];
  for (const variant of variants) {
    const composition = variant.split('\n').flatMap(line => line.replace(/\.$/, '').split(/(?:,\s*|\s+and\s+)(?=\d)/i));
    if (!composition.every(line => /^\d+(?:\s*-\s*\d+)?\s+[^,;:*\n]+$/i.test(line) && !/\b(?:or|and)\b/i.test(line))) return [];
    const groups = modelGroups({ composition, stats: ds.stats }, models);
    if (groups.length !== composition.length) return [];
    if (groups.reduce((sum, g) => sum + g.count, 0) === models) fitting.push(groups);
  }
  if (fitting.length !== 1 || fitting[0]!.length < 2) return [];
  const groups = fitting[0]!;
  const min = groups.reduce((sum, g) => sum + g.min, 0);
  const max = groups.reduce((sum, g) => sum + g.max, 0);
  if (models < min || models > max || (models !== min && models !== max && groups.filter((g) => g.min !== g.max).length > 1)) return [];
  if (groups.reduce((sum, g) => sum + g.count, 0) !== models) return [];
  return groups.filter((g) => g.count > 0);
}

/** A profile must be identified by name, never by its position in the sheet. */
export function countedProfiles(ds: Datasheet, models: number, counts?: Counts) {
  const groups = exactComposition(ds, models, counts);
  const result = [];
  for (const group of groups) {
    const matches = ds.stats.filter(stat => [key(stat.name), key(stat.name) + 's'].includes(key(group.name)));
    if (matches.length !== 1) return [];
    result.push({ stat: matches[0]!, count: group.count });
  }
  return result;
}
