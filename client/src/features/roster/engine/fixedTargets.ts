import { countedProfiles } from './wargear';
import type { MissionsData } from '../data';
import type { ComputedRoster, ComputedUnit } from './compute';

function targetPoints(id: string, c: ComputedUnit, vp: number, bonus: number, characters: Record<string, number>) {
  const { ds, models, unit } = c;
  if (!ds || !models || !c.band?.options.some(o => o.label === unit.size) || Object.values(unit.addons).some(Boolean)) return null;
  if (id === 'a-grievous-blow') return models >= 13 ? vp : 0;
  if (id === 'assassination' && !ds.character) return 0;
  const wounds = ds.stats.map(s => Number(s.W));
  if (!wounds.length || wounds.some(w => !Number.isInteger(w) || w < 1)) return null;
  const profiles = countedProfiles(ds, models, unit.modelCounts);
  if (profiles.length) {
    let total = 0;
    for (const { stat, count } of profiles) {
      if (id === 'bring-it-down') {
        if (Number(stat.W) >= 10) total += count * vp;
        continue;
      }
      const n = stat.keywords?.some(k => k.toLowerCase() === 'character') ? count : characters[profileKey(c, stat.name)];
      if (n == null || !Number.isInteger(n) || n < 0 || n > count) return null;
      total += n * (vp + (Number(stat.W) >= 4 ? bonus : 0));
    }
    return total || (id === 'assassination' ? null : 0);
  }
  if (id === 'assassination') {
    // Character on the unit alone does not identify individual models.
    if (models !== 1 || wounds.length !== 1) return null;
    return vp + (wounds[0]! >= 4 ? bonus : 0);
  }
  if (wounds.every(w => w < 10)) return 0;
  return wounds.every(w => w >= 10) ? models * vp : null;
}

export const profileKey = (c: ComputedUnit, name: string) => JSON.stringify([c.unit.uid, c.unit.datasheetId, c.unit.size, name]);

export function fixedTargets(cr: ComputedRoster, deck: MissionsData, characters: Record<string, number> = {}) {
  // Thresholds are specific to this mission pack. Never apply them to a new deck silently.
  if (deck.source.version !== '1.4.5') return [];
  return deck.cards.flatMap(card => {
    if (!['assassination', 'bring-it-down', 'a-grievous-blow'].includes(card.id)) return [];
    const rows = card.blocks.find(b => b.mode === 'fixed')?.rows;
    if (!rows?.[0] || (card.id === 'assassination' && !rows[1]?.plus)) return [];
    const vp = rows[0].vp;
    const targets = cr.units.map(c => ({
      c, points: targetPoints(card.id, c, vp, rows[1]?.vp ?? 0, characters),
    })).filter(t => t.points !== 0);
    const raw = targets.reduce((sum, t) => sum + (t.points ?? 0), 0);
    const total = Math.min(raw, deck.caps.fixedSecondaryCard ?? Infinity);
    return [{ card, targets, raw, total }];
  });
}
