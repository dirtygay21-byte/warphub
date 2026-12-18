import type { MissionsData } from '../data';
import type { ComputedRoster, ComputedUnit } from './compute';

function targetPoints(id: string, c: ComputedUnit, vp: number, bonus: number) {
  const { ds, models, unit } = c;
  if (!ds || !models || !c.band?.options.some(o => o.label === unit.size) || Object.values(unit.addons).some(Boolean)) return null;
  if (id === 'a-grievous-blow') return models >= 13 ? vp : 0;
  if (id === 'assassination' && !ds.character) return 0;
  const wounds = ds.stats.map(s => Number(s.W));
  if (!wounds.length || wounds.some(w => !Number.isInteger(w) || w < 1)) return null;
  if (id === 'assassination') {
    // Character on the unit alone does not identify individual models.
    if (models !== 1 || wounds.length !== 1) return null;
    return vp + (wounds[0]! >= 4 ? bonus : 0);
  }
  if (wounds.every(w => w < 10)) return 0;
  return wounds.every(w => w >= 10) ? models * vp : null;
}

export function fixedTargets(cr: ComputedRoster, deck: MissionsData) {
  // Thresholds are specific to this mission pack. Never apply them to a new deck silently.
  if (deck.source.version !== '1.4.5') return [];
  return deck.cards.flatMap(card => {
    if (!['assassination', 'bring-it-down', 'a-grievous-blow'].includes(card.id)) return [];
    const rows = card.blocks.find(b => b.mode === 'fixed')?.rows;
    if (!rows?.[0] || (card.id === 'assassination' && !rows[1]?.plus)) return [];
    const vp = rows[0].vp;
    const targets = cr.units.map(c => ({
      c, points: targetPoints(card.id, c, vp, rows[1]?.vp ?? 0),
    })).filter(t => t.points !== 0);
    const raw = targets.reduce((sum, t) => sum + (t.points ?? 0), 0);
    const total = Math.min(raw, deck.caps.fixedSecondaryCard ?? Infinity);
    return [{ card, targets, raw, total }];
  });
}
