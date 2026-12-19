#!/usr/bin/env node
/**
 * Русские тексты 40K с wh-rules.ru (решение владельца 01.11.2026): снимок и сопоставление с данными приложения. Тексты — как на
 * сайте, ничего не переводится вручную; чего нет на сайте — остаётся по-английски и попадает в отчёт.
 *
 *   node scripts/whrules-ru.mjs --save <файл>  — проверить снимок (scripts/whrules-extract-ru.js: JSON или gzip+base64) по fingerprint
 *                                               и сохранить 40k/whrules-<версия>-ru.json;
 *   node scripts/whrules-ru.mjs --report       — покрытие: сколько текстов приложения находится на сайте по-русски
 *                                               → 40k/ru-coverage.{json,md};
 *   node scripts/whrules-ru.mjs --apply        — русские тексты для приложения → backend/roster-data/ru/<id фракции>.json
 *                                               (оверлей поверх f/<id>.json: показ по-русски, английский — запасной).
 *                                               Чего нет на сайте — перевод WarpHub (40k/ru-warphub/, scripts/ru-warphub.mjs, ru-warphub-lib.mjs;
 *                                               решение владельца 06.11.2026), с пометкой src: "warphub"; сайт важнее.
 *
 * Сопоставление (только по названиям, как на сайте):
 *  - фракция: slug названия (Orks → orks); Space Marines: ордена по ключевому слову ордена, остальное — space-marines;
 *  - инфолист: slug названия внутри фракции сайта (затем — любой фракции сайта: союзники, общие юниты); способность: английское название = ключ abilities на сайте;
 *  - детачмент: название = en.detachments[i].name → русские тексты faction.detachments[i] (тот же порядок на сайте);
 *    стратагема и улучшение — по названию внутри детачмента; армейское правило — по названию.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { CHAPTER_FACTIONS, slugify } from './whrules-map.mjs';
import { enHash, mergeWarphub, readTranslation } from './ru-warphub-lib.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIR = path.join(ROOT, '40k');
const DATA = path.resolve(ROOT, '..', '..', 'backend', 'roster-data');
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const norm = (s) => String(s ?? '').toLowerCase().replace(/[’'`]/g, "'").replace(/\s+/g, ' ').trim();

export function readRuSnapshot(file) {
  const raw = fs.readFileSync(file, 'utf8').trim();
  const text = raw.startsWith('{') ? raw : zlib.gunzipSync(Buffer.from(raw, 'base64')).toString('utf8');
  const r = JSON.parse(text);
  if (r.schema !== 'whrules-ru/1') throw new Error(`русский снимок: схема ${r.schema}`);
  const { fingerprint, ...content } = r;
  if (sha256(JSON.stringify(content)) !== fingerprint) throw new Error('русский снимок: fingerprint не совпадает');
  return r;
}

/**
 * Основные (базовые) стратагемы — раздел 15 основных правил на wh-rules.ru (/ru/stratagems), снимок
 * 40k/whrules-<версия>-core-stratagems.json (снят в браузере 07.11.2026; contentSha256 — отпечаток названий и текстов).
 * Возвращает Map: английское название → { name, text } (текст сайта как есть, подписи КОГДА / ЦЕЛЬ / ЭФФЕКТ / ОГРАНИЧЕНИЯ).
 */
let coreCache;
export function coreStratagems() {
  if (coreCache !== undefined) return coreCache;
  const files = fs.readdirSync(DIR).filter((f) => /^whrules-\d+-core-stratagems\.json$/.test(f));
  if (!files.length) return (coreCache = new Map());
  const file = files.sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1])).at(-1);
  const r = JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8'));
  if (r.schema !== 'whrules-core-stratagems/1') throw new Error(`основные стратагемы: схема ${r.schema}`);
  const canon = JSON.stringify(
    r.stratagems.map((x) => [x.en, x.name, x.when, x.target, x.effect, x.restrictions, (x.subRule?.fields ?? []).map((f) => [f.label, f.text]), x.subRule?.name ?? null, (x.extraCost ?? []).map((e) => [e.cp, e.en, e.name, e.body])]),
  );
  if (sha256(canon) !== r.source.contentSha256) throw new Error(`основные стратагемы: отпечаток содержимого не совпадает (${file})`);
  coreCache = new Map(
    r.stratagems.map((x) => {
      const parts = [stratagemText(x)];
      for (const e of x.extraCost ?? []) parts.push(`**${e.cp} — ${e.en} (${e.name}):** ${e.body}`);
      if (x.subRule) parts.push([`**${x.subRule.num} ${x.subRule.en} (${x.subRule.name})**`, ...x.subRule.fields.map((f) => `${f.label}:${f.text.startsWith('▪') ? '\n' : ' '}${f.text}`)].join('\n\n'));
      return [norm(x.en), { name: x.name, text: parts.join('\n\n') }];
    }),
  );
  return coreCache;
}

export function latestRuSnapshot() {
  const files = fs.readdirSync(DIR).filter((f) => /^whrules-\d+-ru\.json$/.test(f));
  if (!files.length) throw new Error('нет снимка 40k/whrules-<версия>-ru.json — сначала --save');
  const file = files.sort((a, b) => Number(a.split('-')[1]) - Number(b.split('-')[1])).at(-1);
  return { file, snap: readRuSnapshot(path.join(DIR, file)) };
}

/** Фракция сайта для инфолиста приложения: ордена — по ключевому слову ордена (если инфолист есть у ордена), иначе фракция. */
export function siteFactionsFor(faction, ds) {
  const own = slugify(faction.name);
  const chapter = (ds?.factionKeywords ?? []).map((k) => CHAPTER_FACTIONS[k]).find(Boolean);
  return chapter ? [chapter, own] : [own];
}

/** Разделы русского инфолиста на сайте, где лежат тексты способностей. */
const SECTIONS = ['abilities', 'wargear', 'wargearAbilities', 'special', 'specialAbilities', 'rules', 'abilitySets'];
/** Название без пометок в скобках: «The Fiery Heart (Aura)» = «The Fiery Heart», «Ammo Runts (Once per battle, per unit)» = «Ammo Runts». */
const bare = (s) => norm(s).replace(/\s*\([^)]*\)\s*/g, ' ').trim();

/**
 * Русский текст способности инфолиста: у большинства фракций строка, у Necrons — { name, text }; набор на выбор (abilitySets,
 * «Temple Relics») — { options: { название: текст } } → варианты строками «**название:** текст».
 */
export const ruAbility = (v) =>
  v == null
    ? null
    : typeof v === 'string'
      ? { text: v }
      : v.options && typeof v.options === 'object'
        ? { text: Object.entries(v.options).map(([n, t]) => `**${n}:** ${t}`).join('\n\n') }
        : { name: v.name ?? null, text: v.text ?? null };

/**
 * Набор вариантов в английском тексте способности: «Заголовок\nтекст\n\nЗаголовок\nтекст…» (реликвии Triumph of Saint Katherine,
 * психосилы библиариев, способности Warmaster у Abaddon и т. п.). null — текст не набор (каждый блок — заголовок и текст).
 */
export function splitOptions(text) {
  const chunks = String(text ?? '').trim().split(/\n\s*\n/);
  const items = chunks.map((c) => {
    const [head, ...rest] = c.split('\n');
    return { en: head.trim(), text: rest.join('\n').trim() };
  });
  const ok = items.length > 0 && items.every((i) => i.en && i.text && i.en.length < 90 && !/[.:]$/.test(i.en));
  return ok ? items : null;
}

/**
 * Армейское правило на сайте — основной текст и разделы «### English | Русское» с остальными правилами фракции
 * (у Orks: Da Boss, Unstable Energies, Special Move Types). Разделы сопоставляются с отдельными правилами приложения.
 */
export function splitArmyRule(body) {
  const parts = body.split(/\n(?=### )/);
  const sections = [];
  for (const p of parts.slice(1)) {
    const m = p.match(/^### (.+?)(?:\s*\|\s*(.+))?\n([\s\S]*)$/);
    if (m) sections.push({ en: m[1].trim(), ru: m[2]?.trim() ?? null, text: m[3].trim() });
  }
  return { main: parts[0].trim(), sections };
}

/**
 * Пояснение «Лидер» инфолиста по-русски (07.11.2026). Сайт отдаёт заголовок («Эту модель можно присоединить к следующим юнитам:»),
 * список юнитов показывает отдельно, а исключения — в footer. Английское пояснение приложения — либо тот же список
 * («This model can be attached to the following units: …» → заголовок сайта + названия юнитов, они по-английски),
 * либо исключение (→ footer сайта). Иначе — null (пробел для перевода WarpHub).
 */
export function leaderNoteRu(en, site) {
  if (!en?.trim() || !site) return null;
  const m = en.match(/^This (?:model|unit) can be attached to the following units?:\s*(.+)$/s);
  if (m && site.text?.trim().endsWith(':')) return `${site.text.trim()} ${m[1].trim()}`;
  if (!m && site.footer?.trim()) return site.footer.trim();
  return null;
}

/** Русская подпись стратагемы как на wh-rules.ru (подписи КОГДА / ЦЕЛЬ / ЭФФЕКТ / ОГРАНИЧЕНИЯ — из интерфейса сайта). */
export function stratagemText(s) {
  return [
    s.when && `КОГДА: ${s.when}`,
    s.target && `ЦЕЛЬ: ${s.target}`,
    s.effect && `ЭФФЕКТ: ${s.effect}`,
    s.restrictions && `ОГРАНИЧЕНИЯ: ${s.restrictions}`,
    s.extraCost && s.extraCost,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Русские тексты одной фракции приложения: оверлей (что показывать по-русски), что нашлось и чего нет.
 * Оверлей — по id приложения: rules (армейские правила и ссылки на них), datasheets (способности по английскому названию,
 * снаряжение, варианты, лидер, транспорт, повреждения), detachments (название и правила), stratagems, enhancements.
 */
const officialRu = JSON.parse(fs.readFileSync(path.join(DIR, 'gw-v1.7-ru.json'), 'utf8'));

// Только проверенные версии. Сохраняем поправки GW при совпадении английского текста.
const december = (snap) => Number(snap.source.dataVersion) === 1008 && snap.source.mfm === '1.7';
const useCorrections = (snap) => Number(snap.source.dataVersion) === officialRu.baseDataVersion || december(snap);

function applyOfficialRu(snap, faction, ru) {
  if (!useCorrections(snap)) return;
  for (const { army, kind, ids: [id, abilityId], en, text, name } of officialRu.items) {
    if (army !== faction.id || kind === 'rules') continue;
    if (kind === 'transport') {
      const unit = faction.datasheets.find((d) => d.id === id);
      if (unit?.transport && enHash(unit.transport) === en) {
        const entry = (ru.datasheets[id] ??= {});
        entry.transport = text;
        (entry.warphub ??= []).push('transport');
      }
      continue;
    }
    if (kind === 'enhancements' || kind === 'stratagems') {
      const rule = faction[kind].find((item) => item.id === id);
      if (december(snap) && kind === 'enhancements' && ru[kind][id]?.text) continue;
      if (rule && enHash(rule.name, rule.text) === en) {
        ru[kind][id] = { ...ru[kind][id], ...(name ? { name } : {}), text, src: 'warphub' };
      }
      continue;
    }
    const rule = kind === 'datasheets'
      ? faction.datasheets.find((d) => d.id === id)?.abilities.find((a) => a.name === abilityId)
      : faction.detachments.find((d) => d.id === id)?.abilities.find((a) => a.id === abilityId);
    if (!rule || enHash(rule.name, rule.text) !== en) continue;
    const translated = { text, src: 'warphub' };
    if (kind === 'datasheets') {
      const unit = (ru.datasheets[id] ??= {});
      const abilities = (unit.abilities ??= {});
      abilities[abilityId] = { ...abilities[abilityId], ...translated };
    } else {
      const detachment = (ru.detachments[id] ??= {});
      const rules = (detachment.rules ??= {});
      rules[abilityId] = { ...rules[abilityId], ...translated };
    }
  }
}

export function matchFaction(snap, faction) {
  const site = (slug) => snap.factions[slug] ?? null;
  const own = site(slugify(faction.name));
  const ru = { rules: {}, datasheets: {}, detachments: {}, stratagems: {}, enhancements: {} };
  const out = { ru, missing: { factions: [], datasheets: [], abilities: [], detachments: [], detRules: [], stratagems: [], coreStratagems: [], enhancements: [], armyRules: [] }, counts: {} };
  const count = (k, ok) => {
    const c = (out.counts[k] ??= { total: 0, ru: 0 });
    c.total++;
    if (ok) c.ru++;
  };
  if (!own) out.missing.factions.push(faction.name);
  // армейские правила сайта — всех фракций: на инфолистах есть чужие (Dark Pacts у всех фракций Хаоса, Assigned Agents у Империума)
  const armyRules = new Map();
  for (const x of Object.values(snap.factions)) {
    if (!x?.en?.armyRule || !x.faction?.armyRule?.body) continue;
    const { main, sections } = splitArmyRule(x.faction.armyRule.body);
    armyRules.set(norm(x.en.armyRule.name), { name: x.faction.armyRuleNameRu ?? null, text: main });
    for (const sec of sections) if (!armyRules.has(norm(sec.en))) armyRules.set(norm(sec.en), { name: sec.ru, text: sec.text });
  }
  const officialArmyRules = new Map(
    useCorrections(snap)
      ? officialRu.items.filter((item) => item.army === faction.id && item.kind === 'rules').map((item) => [item.ids[0], item])
      : [],
  );
  const ruleRu = (id) => {
    const r = faction.rules?.[id];
    const hit = r && armyRules.get(norm(r.name));
    const official = officialArmyRules.get(id) ?? (december(snap) && r
      ? officialRu.items.find((item) => item.kind === 'rules' && item.ids[0] === id && item.en === enHash(r.name, r.text))
      : undefined);
    if (official && r && enHash(r.name, r.text) === official.en) {
      ru.rules[id] = { ...hit, text: official.text, src: 'warphub' };
      return true;
    }
    if (hit) ru.rules[id] = hit;
    return !!hit;
  };

  // инфолисты и их способности
  for (const ds of faction.datasheets) {
    const [, publishedFaction, publishedSlug] = ds.id.match(/^whr:([^:]+):([^:]+)$/) ?? [];
    const exact = publishedFaction && site(publishedFaction)?.datasheets?.[publishedSlug];
    const slug = exact ? publishedSlug : slugify(ds.name);
    // своя фракция (и орден), затем — любая фракция сайта: союзники и общие юниты (Imperial Agents, Deathwatch у Space Marines…)
    const owner = exact ? publishedFaction : [...siteFactionsFor(faction, ds), ...Object.keys(snap.factions)].find((s) => site(s)?.datasheets?.[slug]);
    const hit = owner ? site(owner).datasheets[slug] : null;
    count('datasheets', !!hit);
    if (!hit) {
      out.missing.datasheets.push(ds.name);
      continue;
    }
    const names = site(owner).abilityNamesRu ?? {};
    const abil = {};
    const seenNames = new Map();
    const usedSection = new Map();
    // на сайте тексты инфолиста по разделам: abilities, wargear (снаряжение), special (ауры и т. п.), rules (ATTACHED UNIT…)
    const sections = Object.entries(hit).filter(([k, v]) => SECTIONS.includes(k) && v && typeof v === 'object' && !Array.isArray(v));
    for (const a of ds.abilities) {
      if (a.type === 'core') continue; // основные способности — глоссарий (раздел 24)
      if (a.type === 'faction') {
        // ссылка на армейское правило (Waaagh!, Acts of Faith): текст — армейское правило
        count('factionAbilities', a.ref ? ruleRu(a.ref) : armyRules.has(norm(a.name)));
        continue;
      }
      // одинаковое название у двух способностей инфолиста (04.12.2026): первая — правило выбора («select one of the abilities in
      // the … section»), вторая — сами варианты. Вторая — ключ «название#2», варианты по одному из разделов сайта
      // (special, specialAbilities, abilitySets → options); у снаряжения — раздел снаряжения
      const nth = (seenNames.get(a.name) ?? 0) + 1;
      seenNames.set(a.name, nth);
      const key = nth > 1 ? `${a.name}#${nth}` : a.name;
      const nameKey = Object.keys(names).find((k) => bare(k) === bare(a.name));
      const ruNameOf = (en, v) => v?.name ?? names[Object.keys(names).find((k) => bare(k) === bare(en)) ?? ''] ?? null;
      let found = null;
      const opts = nth > 1 ? splitOptions(a.text) : null;
      if (opts) {
        const pools = sections.flatMap(([k, sec]) =>
          k === 'abilitySets' ? Object.values(sec).flatMap((set) => (set?.options ? Object.entries(set.options) : [])) : Object.entries(sec),
        );
        const items = opts.map((o) => {
          const hit = pools.find(([k]) => bare(k) === bare(o.en));
          const v = hit ? (typeof hit[1] === 'string' ? { text: hit[1] } : { name: hit[1]?.name ?? null, text: hit[1]?.text ?? null }) : null;
          const name = ruNameOf(o.en, v);
          return { en: o.en, ...(name && norm(name) !== norm(o.en) ? { name } : {}), ...(v?.text ? { text: v.text } : {}) };
        });
        const missing = items.filter((i) => !i.text).map((i) => i.en);
        for (const m of missing) out.missing.abilities.push(`${ds.name}: ${a.name} → ${m}`);
        if (items.some((i) => i.text))
          found = {
            ...(nameKey ? { name: names[nameKey] } : {}),
            items,
            // текстом — для подсказки-чипа (совместный отряд)
            text: items.map((i) => `**${i.name && norm(i.name) !== norm(i.en) ? `${i.en} (${i.name})` : i.en}**\n${i.text ?? opts.find((o) => o.en === i.en).text}`).join('\n\n'),
          };
        count('abilities', !!found && !missing.length);
      } else {
        // снаряжение (Auspex Array и т. п.) ищется сначала в разделах снаряжения; повтор — не в том разделе, где первый
        const order = a.type === 'wargear' ? [...sections.filter(([k]) => /^wargear/.test(k)), ...sections.filter(([k]) => !/^wargear/.test(k))] : sections;
        for (const [k, sec] of order) {
          if (nth > 1 && usedSection.get(a.name) === k && a.type !== 'wargear') continue;
          const sk = Object.keys(sec).find((x) => bare(x) === bare(a.name));
          if (sk) {
            const v = ruAbility(sec[sk]);
            found = { ...(v.name || nameKey ? { name: v.name ?? names[nameKey] } : {}), text: v.text };
            if (nth === 1) usedSection.set(a.name, k);
            break;
          }
        }
        count('abilities', !!found?.text);
      }
      if (found?.text) abil[key] = found;
      else if (!opts) {
        out.missing.abilities.push(`${ds.name}: ${a.name}`);
        // Союзный инфолист может иметь другой id. Сверяем название и полный английский текст.
        if (december(snap)) {
          const hash = enHash(a.name, a.text);
          const shared = officialRu.items.find((item) => item.kind === 'datasheets' && item.ids[1] === a.name && item.en === hash);
          if (shared) abil[key] = { text: shared.text, src: 'warphub' };
        }
      }
    }
    const entry = {
      ...(Object.keys(abil).length ? { abilities: abil } : {}),
      ...(hit.loadout ? { loadout: hit.loadout } : {}),
      ...(hit.options?.length ? { options: hit.options } : {}),
      ...(hit.leader?.text ? { leader: hit.leader.text } : {}),
      ...(leaderNoteRu(ds.leaderNote, hit.leader) ? { leaderNote: leaderNoteRu(ds.leaderNote, hit.leader) } : {}),
      ...(hit.transport ? { transport: hit.transport } : {}),
      ...(ds.damaged && hit.damaged?.text ? { damaged: hit.damaged.text } : {}),
    };
    if (Object.keys(entry).length) ru.datasheets[ds.id] = entry;
  }

  // детачменты, правила, стратагемы, улучшения: детачмент ищется у фракции и у орденов (Space Marines)
  const siteDets = [own, ...Object.values(CHAPTER_FACTIONS).map(site)]
    .filter((s) => s?.en && s.faction?.detachments)
    .flatMap((s) => s.en.detachments.map((d, i) => ({ en: d, ru: s.faction.detachments[i], names: s.faction })));
  const detOf = new Map();
  for (const d of faction.detachments) {
    const sd = siteDets.find((x) => norm(x.en.name) === norm(d.name));
    count('detachments', !!sd);
    if (!sd) {
      out.missing.detachments.push(d.name);
      for (const a of d.abilities ?? []) {
        count('detRules', false);
        out.missing.detRules.push(`${d.name}: ${a.name}`);
      }
      continue;
    }
    detOf.set(d.id, sd);
    const det = { ...(sd.names.detNamesRu?.[sd.en.name] ? { name: sd.names.detNamesRu[sd.en.name] } : {}), rules: {} };
    for (const a of d.abilities ?? []) {
      // правило детачмента: одно на детачмент на сайте; совпадение по названию правила
      const ok = !!(sd.ru?.rule?.body && norm(sd.en.rule) === norm(a.name));
      count('detRules', ok);
      if (ok) det.rules[a.id] = { ...(sd.names.detRuleNamesRu?.[sd.en.rule] ? { name: sd.names.detRuleNamesRu[sd.en.rule] } : {}), text: sd.ru.rule.body };
      else out.missing.detRules.push(`${d.name}: ${a.name}`);
    }
    if (!Object.keys(det.rules).length) delete det.rules;
    if (Object.keys(det).length) ru.detachments[d.id] = det;
  }
  for (const s of faction.stratagems) {
    if (!s.detachment) {
      // основные стратагемы — раздел 15 основных правил (снимок core-stratagems); манёвры армейского правила
      // (Battle Focus у Aeldari: army: true) — разделы армейского правила сайта
      const c = s.army ? armyRules.get(norm(s.name)) : coreStratagems().get(norm(s.name));
      count('coreStratagems', !!c);
      if (c) ru.stratagems[s.id] = { ...(c.name ? { name: c.name } : {}), text: c.text };
      else out.missing.coreStratagems.push(s.name);
      continue;
    }
    const sd = detOf.get(s.detachment);
    const i = sd ? sd.en.stratagems.findIndex((n) => norm(n) === norm(s.name)) : -1;
    const st = i >= 0 ? sd.ru?.stratagems?.[i] : null;
    count('stratagems', !!st);
    if (st) ru.stratagems[s.id] = { ...(sd.names.stratNamesRu?.[sd.en.stratagems[i]] ? { name: sd.names.stratNamesRu[sd.en.stratagems[i]] } : {}), text: stratagemText(st) };
    else out.missing.stratagems.push(s.name);
  }
  for (const e of faction.enhancements) {
    const sd = detOf.get(e.detachment);
    let i = sd ? sd.en.enhancements.findIndex((n) => norm(n) === norm(e.name)) : -1;
    if (sd && i < 0 && e.upgrade) {
      i = sd.en.enhancements.findIndex((n) => norm(n) === norm(e.name) + ' (upgrade)');
    }
    const en = i >= 0 ? sd.ru?.enhancements?.[i] : null;
    count('enhancements', !!en?.body);
    if (en?.body) ru.enhancements[e.id] = { ...(sd.names.enhNamesRu?.[sd.en.enhancements[i]] ? { name: sd.names.enhNamesRu[sd.en.enhancements[i]] } : {}), text: en.body };
    else out.missing.enhancements.push(e.name);
  }
  for (const id of faction.armyRules ?? []) {
    const ok = ruleRu(id);
    count('armyRules', ok);
    if (!ok) out.missing.armyRules.push(faction.rules?.[id]?.name ?? id);
  }
  for (const id of officialArmyRules.keys()) ruleRu(id);
  applyOfficialRu(snap, faction, ru);
  return out;
}

const LABELS = { datasheets: 'Инфолисты', abilities: 'Способности инфолистов', factionAbilities: 'Ссылки на армейское правило', armyRules: 'Армейские правила', detachments: 'Детачменты', detRules: 'Правила детачментов', stratagems: 'Стратагемы детачментов', coreStratagems: 'Основные стратагемы', enhancements: 'Улучшения' };

function report() {
  const { file, snap } = latestRuSnapshot();
  const index = JSON.parse(fs.readFileSync(path.join(DATA, 'index.json'), 'utf8'));
  const factions = {};
  const total = {};
  for (const f of index.factions) {
    const data = JSON.parse(fs.readFileSync(path.join(DATA, 'f', `${f.id}.json`), 'utf8'));
    const m = matchFaction(snap, data);
    const w = mergeWarphub(data, m.ru, readTranslation(f.id));
    factions[f.id] = {
      name: f.name,
      counts: m.counts,
      missing: Object.fromEntries(Object.entries(m.missing).filter(([, v]) => v.length)),
      ...(w.applied || w.stale.length || w.unknown.length ? { warphub: { applied: w.applied, stale: w.stale, unknown: w.unknown } } : {}),
    };
    for (const [k, c] of Object.entries(m.counts)) {
      total[k] ??= { total: 0, ru: 0 };
      total[k].total += c.total;
      total[k].ru += c.ru;
    }
  }
  const out = { schema: 'warphub-ru-coverage/1', snapshot: { file: `tools/roster-data/40k/${file}`, fingerprint: snap.fingerprint, source: snap.source }, total, factions };
  fs.writeFileSync(path.join(DIR, 'ru-coverage.json'), JSON.stringify(out, null, 1) + '\n');
  const pct = (c) => (c.total ? Math.round((100 * c.ru) / c.total) : 100);
  const lines = [
    `# Русские тексты 40K с wh-rules.ru — покрытие`,
    ``,
    `Снимок: \`${file}\` (версия данных ${snap.source.dataVersion}, MFM ${snap.source.mfm}, ${snap.source.date}). Тексты — как на сайте; чего нет — остаётся по-английски.`,
    ``,
    `| Что | Есть по-русски | Всего | % |`,
    `|---|---|---|---|`,
    ...Object.entries(LABELS).map(([k, l]) => `| ${l} | ${total[k]?.ru ?? 0} | ${total[k]?.total ?? 0} | ${pct(total[k] ?? { total: 0, ru: 0 })} |`),
    ``,
    `## По фракциям (%)`,
    ``,
    `| Фракция | ${Object.values(LABELS).join(' | ')} |`,
    `|---|${Object.keys(LABELS).map(() => '---').join('|')}|`,
    ...Object.values(factions).map((f) => `| ${f.name} | ${Object.keys(LABELS).map((k) => (f.counts[k] ? `${pct(f.counts[k])} (${f.counts[k].total - f.counts[k].ru} нет)` : '—')).join(' | ')} |`),
    ``,
    `Списки того, чего нет на сайте, — в \`ru-coverage.json\` (поле missing у каждой фракции).`,
    ``,
    `## Перевод WarpHub (тексты, которых нет на wh-rules.ru)`,
    ``,
    `| Фракция | Переводов применено | Устарели (английский изменился) | Неизвестные id |`,
    `|---|---|---|---|`,
    ...Object.values(factions)
      .filter((f) => f.warphub)
      .map((f) => `| ${f.name} | ${f.warphub.applied} | ${f.warphub.stale.length} | ${f.warphub.unknown.length} |`),
    ``,
  ];
  fs.writeFileSync(path.join(DIR, 'ru-coverage.md'), lines.join('\n'));
  console.log(lines.slice(4, 4 + 2 + Object.keys(LABELS).length).join('\n'));
}

/** Оверлеи приложения: backend/roster-data/ru/<id фракции>.json (схема warphub-ru/1). Только русские тексты сайта; английское — в f/. */
export function buildOverlays(snap, file) {
  const index = JSON.parse(fs.readFileSync(path.join(DATA, 'index.json'), 'utf8'));
  const source = { ...snap.source, snapshot: `tools/roster-data/40k/${file}`, fingerprint: snap.fingerprint };
  const out = {};
  for (const f of index.factions) {
    const data = JSON.parse(fs.readFileSync(path.join(DATA, 'f', `${f.id}.json`), 'utf8'));
    const { ru } = matchFaction(snap, data);
    mergeWarphub(data, ru, readTranslation(f.id));
    out[f.id] = { schema: 'warphub-ru/1', faction: f.id, source, ...Object.fromEntries(Object.entries(ru).filter(([, v]) => Object.keys(v).length)) };
  }
  return out;
}

function apply() {
  const { file, snap } = latestRuSnapshot();
  const dir = path.join(DATA, 'ru');
  fs.mkdirSync(dir, { recursive: true });
  const overlays = buildOverlays(snap, file);
  let bytes = 0;
  for (const [id, o] of Object.entries(overlays)) {
    const text = JSON.stringify(o) + '\n';
    bytes += text.length;
    fs.writeFileSync(path.join(dir, `${id}.json`), text);
  }
  for (const old of fs.readdirSync(dir)) {
    if (old.endsWith('.json') && !Object.hasOwn(overlays, old.slice(0, -5))) fs.rmSync(path.join(dir, old));
  }
  console.log(`оверлеи ru/: ${fs.readdirSync(dir).length} фракций, ${(bytes / 1024).toFixed(0)} КБ (из ${file})`);
}

const args = process.argv.slice(2);
if (args[0] === '--save') {
  const r = readRuSnapshot(args[1]);
  const out = path.join(DIR, `whrules-${r.source.dataVersion}-ru.json`);
  fs.writeFileSync(out, JSON.stringify(r) + '\n');
  console.log(`русский снимок wh-rules ${r.source.dataVersion} (MFM ${r.source.mfm}, ${r.source.date}): фракций ${Object.keys(r.factions).length}; fingerprint ${r.fingerprint.slice(0, 16)}… → ${path.relative(process.cwd(), out)}`);
} else if (args[0] === '--report') report();
else if (args[0] === '--apply') apply();
else if (import.meta.main) console.log('usage: node scripts/whrules-ru.mjs --save <файл> | --report | --apply');
