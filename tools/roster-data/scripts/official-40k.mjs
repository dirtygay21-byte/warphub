import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const isCost = (value) => Number.isSafeInteger(value) && value >= 0;
const isPricedItem = (item) => typeof item?.label === 'string' && isCost(item.cost);
const isCostTable = (bands) => Array.isArray(bands) && bands.length > 0 && bands.every((band, index) => {
  const last = index === bands.length - 1;
  return Number.isSafeInteger(band?.from) && band.from === (index === 0 ? 1 : bands[index - 1].to + 1) &&
    (last ? band.to === null : Number.isSafeInteger(band.to) && band.to >= band.from) &&
    Array.isArray(band.options) && band.options.length > 0 && band.options.every(isPricedItem) &&
    Array.isArray(band.addons) && band.addons.every(isPricedItem) &&
    Array.isArray(band.wargear) && band.wargear.every(isPricedItem);
});
const COST_FIELDS = ['cost', 'dp'];
const TEXT_FIELDS = ['text', 'range', 'A', 'skill', 'S', 'AP', 'D', 'inv', 'transport', 'restriction', 'name', 'phase', 'turn', 'cp', 'tag'];
function validValue(field, value) {
  if (field === 'costs') return isCostTable(value);
  if (field === 'abilities') return Array.isArray(value) && value.every((ability) =>
    ['core', 'faction', 'datasheet', 'wargear'].includes(ability?.type) &&
    typeof ability.name === 'string' && typeof ability.text === 'string');
  if (field === 'keywords') return typeof value === 'string';
  if (field === 'composition') return Array.isArray(value) && value.length > 0 &&
    value.every((line) => validValue('text', line));
  if (field === 'profiles') return Array.isArray(value) && value.length > 0 &&
    value.every((profile) => ['name', 'range', 'A', 'skill', 'S', 'AP', 'D', 'keywords'].every((key) =>
      validValue(key === 'name' ? 'text' : key, profile?.[key])) && ['Melee', 'Ranged'].includes(profile.type));
  if (field === 'chapter') return value === null || validValue('text', value);
  if (field === 'upgrade') return typeof value === 'boolean';
  if (field === 'grants') return Array.isArray(value) && value.every((grant) =>
    Array.isArray(grant.names) && Array.isArray(grant.keywords) && Array.isArray(grant.exclude) &&
    (grant.caps === null || (Array.isArray(grant.caps) && grant.caps.length === 3 && grant.caps.every(isCost))) &&
    (grant.noWarlord === null || validValue('text', grant.noWarlord)) &&
    (grant.warlordMust === null || validValue('text', grant.warlordMust)) &&
    (grant.maxUnits === undefined || (Number.isSafeInteger(grant.maxUnits) && grant.maxUnits > 0)) &&
    (grant.chapterException === undefined || typeof grant.chapterException === 'boolean'));
  if (field === 'armyRules' || field === 'stratagems' || field === 'enhancements') return Array.isArray(value) &&
    value.every((id) => typeof id === 'string' && id.length > 0) && new Set(value).size === value.length;
  if (COST_FIELDS.includes(field)) return isCost(value);
  return TEXT_FIELDS.includes(field) && typeof value === 'string' && value.trim().length > 0;
}

export function applyOfficial40kUpdates(files, config, snapshotDir) {
  if (!config || config.enabled === false) return;
  if (!config.snapshot || basename(config.snapshot) !== config.snapshot) {
    throw new Error('officialUpdates: ожидается имя файла снимка');
  }
  const bytes = readFileSync(join(snapshotDir, config.snapshot));
  const fingerprint = createHash('sha256').update(bytes).digest('hex');
  if (fingerprint !== config.fingerprint) throw new Error('officialUpdates: неверный SHA-256');
  const { source, items } = JSON.parse(bytes);
  if (!source?.site || !source.mfm || !source.date || !Array.isArray(items) || !items.length) {
    throw new Error('officialUpdates: нет источника или правок');
  }

  const pending = [];
  const seen = new Set();
  const prefixes = new Set();
  for (const { army, path, anchors, previous, superseded, value, ref } of items) {
    const fail = () => new Error(`officialUpdates: ${army} /${path?.join('/')} · ${ref}`);
    const newRule = Array.isArray(path) && path.length === 2 &&
      path[0] === 'rules' && path[1] === 'gw:rule:strategic-commander';
    const modelKeywords = Array.isArray(path) && path.length === 5 &&
      path[0] === 'datasheets' && path[2] === 'stats' && path[4] === 'keywords';
    const paidDefaults = Array.isArray(path) && path.length === 3 &&
      path[0] === 'datasheets' && path[2] === 'paidDefaults';
    const validPatch = paidDefaults
      ? previous === null && value === true
      : modelKeywords
      ? previous === null && Array.isArray(value) && value.length > 0 &&
        value.every((keyword) => validValue('text', keyword)) && new Set(value).size === value.length
      : newRule
      ? previous === null && value?.name === 'Strategic Commander' && validValue('text', value.text)
      : validValue(path?.at(-1), previous) && validValue(path?.at(-1), value);
    if (!Object.hasOwn(files, `${army}.json`) || !ref?.startsWith(source.site) ||
        !Array.isArray(path) || path.length < 1 || (path.length === 1 && path[0] !== 'armyRules') ||
        !validPatch) throw fail();
    const key = JSON.stringify([army, path]);
    const ancestors = path.slice(1).map((_, index) => JSON.stringify([army, path.slice(0, index + 1)]));
    if (seen.has(key) || prefixes.has(key) || ancestors.some((ancestor) => seen.has(ancestor))) throw fail();
    seen.add(key);
    for (const ancestor of ancestors) prefixes.add(ancestor);
    let target = files[`${army}.json`];
    for (const [step, field] of path.slice(0, -1).entries()) {
      if (!target || !Object.hasOwn(target, field)) throw fail();
      target = target[field];
      if (typeof field === 'number') {
        const expected = Object.entries(anchors?.[step] ?? {});
        if (!expected.length || expected.some(([name, expectedValue]) => target?.[name] !== expectedValue)) throw fail();
      }
    }
    const field = path.at(-1);
    const hasField = target && Object.hasOwn(target, field);
    if (!target || (!newRule && !modelKeywords && !paidDefaults && !hasField)) throw fail();
    const current = hasField ? target[field] : null;
    if (isDeepStrictEqual(current, value)) continue;
    // Only accept the exact reviewed additions from the subsequent wh-rules 1008 pass.
    if (army === 'LoV' && field === 'enhancements' && path[0] === 'datasheets') {
      const extra = config.linkAdditions?.[target.id];
      if (extra && isDeepStrictEqual(current, [...value, ...extra])) continue;
    }
    // A corrected list may also replace the exact intermediate list shipped earlier in this MFM.
    const intermediate = field === 'abilities' && Array.isArray(superseded) && isDeepStrictEqual(current, superseded);
    if (!isDeepStrictEqual(current, previous) && !intermediate) throw fail();
    pending.push({ target, field, value });
  }
  for (const { target, field, value } of pending) target[field] = value;
  // Reconstruct the same history on fresh imports and on already patched files.
  if (config.previousMfm) {
    for (const army of new Set(items.map(item => item.army))) {
      files[army + '.json'].priceHistory = {
        from: config.previousMfm, to: source.mfm, units: {}, enhancements: {},
      };
    }
    for (const { army, path: [section, index, field, ...rest], previous } of items) {
      const file = files[army + '.json'];
      const history = file.priceHistory;
      if (section === 'enhancements' && field === 'cost') {
        history.enhancements[file.enhancements[index].id] = previous;
      }
      if (section !== 'datasheets' || !['costs', 'paidDefaults'].includes(field)) continue;
      const ds = file.datasheets[index];
      const old = history.units[ds.id] ??= { costs: structuredClone(ds.costs), paidDefaults: !!ds.paidDefaults };
      if (field === 'paidDefaults') old.paidDefaults = !!previous;
      else if (!rest.length) old.costs = structuredClone(previous);
      else {
        const key = rest.pop();
        const target = rest.reduce((obj, part) => obj[part], old.costs);
        target[key] = previous;
      }
    }
  }
  return { source: { ...source, fingerprint, snapshot: config.snapshot }, scope: [...new Set(items.map((item) => item.army))].sort(), changed: pending.length };
}
