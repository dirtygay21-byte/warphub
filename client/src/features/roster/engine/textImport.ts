import { bandFor, canAttach, computeRoster, copyKey, makeLookup, unitLoadoutFull, paidIsAuto } from './compute';
import { newUnit } from './roster';
import { BATTLE_SIZES, BATTLE_SIZE_ORDER } from './rules';
import type { DataIndex, Datasheet, FactionData, Roster, RosterUnit, CostBand } from './types';
import { compositionEditor, modelGroups, optionsOf, sameModelName } from './wargear';

const key = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[\p{M}’']/gu, '').replace(/[^\p{L}\d]/gu, '');
const number = (s: string) => Number(s.replace(/[,\s]/g, ''));
const title = /^(.*?)\s*[([](\d[\d, ]{0,8})\s*(?:points?|pts?)[)\]](.*)$/i;
const section = /^(?:characters?|battleline|other datasheets|dedicated transports?|allied units|attached units|infantry|vehicles?|monsters?)$/i;
interface Entry {
  name: string;
  price: number;
  models?: number;
  details: string[];
  group?: string;
}

export function parseList(text: string) {
  if (text.length > 100000) return null;
  const entries: Entry[] = [];
  const headers: string[] = [];
  let name = '', group = '', started = false, total: number | undefined;
  let current: Entry | undefined;
  let expected: number | undefined;
  const lines = text.split(/\r?\n/);
  const hasHeader = lines.some(raw => section.test(raw.trim()) || BATTLE_SIZE_ORDER.some(size =>
    raw.trim().toLowerCase().startsWith(BATTLE_SIZES[size].label.toLowerCase() + ' (')));
  for (const raw of lines) {
    const line = raw.trim().replace(/^\+\s*/, '');
    if (line.length > 2000) return null;
    if (!line || /^=+$/.test(line)) continue;
    if (/^exported (with|by|from)/i.test(line)) break;
    if (section.test(line) || /^attached unit \d+$/i.test(line)) {
      group = /^attached unit \d+$/i.test(line) ? line : '';
      started = true;
      current = undefined;
      continue;
    }
    const meta = line.match(/^(?:faction keyword|army faction|faction|detachment|total (?:army )?points|warlord|enhancement|number of units|secondary):\s*(.*)/i);
    if (meta && !current) {
      if (/^number of units/i.test(line)) expected = parseInt(meta[1]!) || undefined;
      else if (/^total/i.test(line)) total = number(meta[1]!.match(/^[\d, ]+/)?.[0] ?? '');
      else if (/^(?:faction|army|detachment)/i.test(line)) headers.push(meta[1]!);
      continue;
    }
    const match = line.match(title);
    if (match && !/^[•◦\-–*]|^enhancements?:/i.test(line)) {
      const label = match[1]!.trim();
      const price = number(match[2]!);
      const prefix = label.match(/^(?:char\d+:\s*)?(\d+)\s*x\s+(.+)/i);
      if (BATTLE_SIZE_ORDER.some(size => key(BATTLE_SIZES[size].label) === key(label))) {
        headers.push(label);
        started = true;
        continue;
      }
      if (hasHeader && !started && !prefix && !headers.length && !name && !match[3]) {
        name = label;
        total = price;
        continue;
      }
      if (entries.length >= 150) return null;
      current = { name: prefix?.[2] ?? label.replace(/^char\d+:\s*/i, ''), price,
        models: prefix ? Number(prefix[1]) : undefined, group, details: [] };
      entries.push(current);
      started = true;
      if (match[3]) current.details.push(match[3]!.replace(/^:\s*/, ''));
    } else if (current) {
      current.details.push(line.replace(/^[•◦\-–*]\s*/, ''));
    } else if (!started) headers.push(line);
  }
  return entries.length ? { entries, name, headers, total, expected } : null;
}

type Parsed = NonNullable<ReturnType<typeof parseList>>;
export function suggestFaction(list: Parsed, index: DataIndex) {
  const matches = index.factions.filter(f => list.headers.some(h => h.split(/\s+-\s+/).some(part => key(part) === key(f.name))));
  return matches.length === 1 ? matches[0]!.id : '';
}

function modelCount(row: Entry, ds: Datasheet) {
  if (row.models) return row.models;
  const explicit = row.details.find(d => /^\d+ models?$/i.test(d));
  if (explicit) return parseInt(explicit);
  const names = [...ds.stats.map(s => s.name), ...modelGroups(ds, 0).map(g => g.name), ds.name];
  let total = 0;
  for (const detail of row.details) {
    const m = detail.match(/^(\d+)x\s+([^:]+)(?::.*)?$/i);
    if (m && names.some(n => sameModelName(n, m[2]!))) total += Number(m[1]);
  }
  return total || undefined;
}

// Accept only a complete allocation. A missing group must be legal at zero models.
function readComposition(entry: Entry, ds: Datasheet, models: number) {
  const editor = compositionEditor(ds, models);
  if (!editor) return;
  const counts = Object.fromEntries(editor.groups.map(g => [g.name, 0]));
  const details: string[] = [];
  for (const line of entry.details) {
    const parts = line.includes(':') ? [line] : line.split(/,\s*(?=\d+x )/i);
    const groups = parts.map(part => {
      const match = part.match(/^(\d+)x\s+([^:]+)(?::.*)?$/i);
      if (!match) return;
      const candidates = editor.groups.filter(g => sameModelName(g.name, match[2]!));
      if (candidates.length === 1) return { name: candidates[0]!.name, n: Number(match[1]) };
    });
    if (groups.every(g => g != null)) {
      if (/:\s*\S/.test(line)) details.push(line);
      for (const g of groups) counts[g.name] = (counts[g.name] ?? 0) + g.n;
    } else details.push(line);
  }
  if (compositionEditor(ds, models, counts)?.confirmed) return { counts, details };
}

// Apply substitutions only when the engine reproduces the complete weapon list.
function restoreGear(entry: Entry, ds: Datasheet, unit: RosterUnit, band: CostBand, models: number) {
  const wanted = new Map<string, number>();
  for (const line of entry.details) {
    const m = line.match(/^(\d+)x\s+(.+)$/i);
    if (!m || !Number.isSafeInteger(+m[1]!) || +m[1]! > 200) continue;
    const label = m[2]!;
    const addon = band.addons.find(a => key(a.label) === key(label));
    const paid = band.wargear.find(w => key(w.label + ' (paid)') === key(label));
    if (addon) unit.addons[addon.label] = +m[1]!;
    else if (paid && !paidIsAuto(ds, paid.label)) unit.wargear[paid.label] = +m[1]!;
    else if (!label.includes(',') && !label.endsWith(':')) wanted.set(key(label), (wanted.get(key(label)) ?? 0) + +m[1]!);
  }
  if (!wanted.size) return false;
  const base = unitLoadoutFull(ds, unit, models);
  const known = new Map(Object.entries(base.loadout).map(([name, count]) => [key(name), count]));
  const picks: Record<string, number[]> = {};
  for (const [name, count] of wanted) {
    const extra = count - (known.get(name) ?? 0);
    if (extra <= 0) continue;
    const matches = optionsOf(ds).parsed.flatMap(o => o.choices.flatMap((items, i) => {
      const item = items.find(it => key(it.weapon) === name);
      return item && extra % item.qty === 0 ? [{ o, i, n: extra / item.qty }] : [];
    }));
    if (matches.length !== 1) return false;
    const { o, i, n } = matches[0]!;
    const nums = picks[o.key] ??= o.choices.map(() => 0);
    nums[i] = n;
  }
  const check = unitLoadoutFull(ds, { ...unit, picks }, models);
  const items = Object.entries(check.loadout).filter(([, n]) => n > 0);
  if (check.problems.length || items.length !== wanted.size || !items.every(([w, n]) => wanted.get(key(w)) === n)) return false;
  if (Object.keys(picks).length) unit.picks = picks;
  return true;
}

export interface Choice { id?: string; size?: string; enhancement?: string; modelCounts?: Record<string, number> | null }
export function previewList(list: Parsed, f: FactionData, draft: Roster, choices: Choice[], lang: 'ru' | 'en') {
  const roster: Roster = { ...draft, name: list.name.slice(0, 80) || draft.name, units: [] };
  const headers = list.headers.map(h => h.replace(/\s*\(\d+ Detachment Points?\)$/i, ''));
  roster.battleSize = BATTLE_SIZE_ORDER.find(size => headers.some(h => key(h) === key(BATTLE_SIZES[size].label))) ?? draft.battleSize;
  roster.chapter = f.chapters.find(ch => headers.some(h => key(h) === key(ch))) ?? null;
  for (const label of headers.flatMap(h => f.detachments.some(d => key(d.name) === key(h)) ? [h] : h.split(/, | and /i))) {
    const matches = f.detachments.filter(d => key(d.name) === key(label) || key(d.name) === key(label.replace(/\s+\(.+\)$/, '')));
    if (matches.length === 1 && !roster.detachmentIds.includes(matches[0]!.id)) {
      roster.detachmentIds = [...roster.detachmentIds, matches[0]!.id];
    }
  }
  const copies = new Map<string, number>();
  const byName = new Map<string, Datasheet[]>();
  for (const ds of f.datasheets) {
    const name = key(ds.name);
    byName.set(name, [...(byName.get(name) ?? []), ds]);
  }
  const rows = list.entries.map((entry, i) => {
    const choice = choices[i];
    const candidates = byName.get(key(entry.name)) ?? [];
    const ds = choice?.id ? f.datasheets.find(d => d.id === choice.id) : candidates.length === 1 ? candidates[0] : undefined;
    const uid = draft.id + '-' + i;
    const skipped = choice?.id === '-';
    if (!ds) return { entry, candidates, uid, skipped, ready: skipped };
    const unit = newUnit(ds, uid);
    const copy = (copies.get(copyKey(ds)) ?? 0) + 1;
    copies.set(copyKey(ds), copy);
    const band = bandFor(ds, copy, roster.chapter);
    const options = band?.options ?? [];
    const count = modelCount(entry, ds);
    const fits = options.filter(o => count == null || o.models === count);
    const size = choice?.size && options.some(o => o.label === choice.size) ? choice.size : (fits.length === 1 ? fits[0]!.label : '');
    const enhancement = entry.details.find(d => /^enhancements?:/i.test(d))?.replace(/^enhancements?:\s*/i, '').replace(/\s*\(.*$/, '');
    const upgrades = f.enhancements.filter(e => ds.enhancements.includes(e.id));
    const matching = upgrades.filter(e => enhancement && key(e.name) === key(enhancement));
    const selected = choice?.enhancement ?? (matching.length === 1 ? matching[0]!.id : '');
    const ready = options.some(o => o.label === size) && (!enhancement || !!selected);
    let gear = false;
    if (ready && band) {
      unit.size = size;
      unit.enhancementId = selected && selected !== '-' ? selected : null;
      const models = options.find(o => o.label === size)!.models;
      const parsed = readComposition(entry, ds, models);
      const counts = choice?.modelCounts === undefined ? parsed?.counts : choice.modelCounts;
      if (counts && compositionEditor(ds, models, counts)?.confirmed) unit.modelCounts = counts;
      gear = restoreGear(parsed ? { ...entry, details: parsed.details } : entry, ds, unit, band, models);
      roster.units.push(unit);
      if (entry.details.some(d => /(?:^|,\s*)warlord(?:,|$)/i.test(d))) roster.warlordUid = uid;
    }
    return { entry, candidates, uid, skipped, ready, ds, options, size, enhancement, upgrades, selected, gear };
  });
  for (const row of rows) {
    if (!row.entry.group || !row.ds || !row.entry.details.some(d => /^attached as: (leader|support)/i.test(d))) continue;
    const body = rows.find(b => b.entry.group === row.entry.group && b.ready && b.ds && b.entry.details.some(d => /^attached as: bodyguard/i.test(d)));
    const unit = roster.units.find(u => u.uid === row.uid);
    if (unit && body?.ds && canAttach(row.ds, body.ds)) unit.attachedTo = body.uid;
  }
  const cr = computeRoster(roster, makeLookup(f), lang);
  return { roster, rows, cr, ready: roster.units.length > 0 && rows.every(row => row.ready) };
}
