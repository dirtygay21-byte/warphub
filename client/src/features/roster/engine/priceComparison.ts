import { bandFor, priceLoadout, type ComputedRoster, type ComputedUnit } from './compute';
import type { FactionData } from './types';

type History = NonNullable<FactionData['priceHistory']>;

function compareUnit(c: ComputedUnit, chapter: string | null, history: History) {
  const { ds, unit, enhancement } = c;
  if (!ds || (unit.enhancementId && !enhancement) || c.loadoutInfo.problems.length) return null;
  const previous = history.units[ds.id];
  if (!previous && ds.costsSince === history.to) return null;
  const old = previous ? { ...ds, ...previous } : ds;
  const band = bandFor(old, c.copy, chapter);
  const option = band?.options.find(o => o.label === unit.size);
  if (!option || option.models !== c.models || !c.band?.options.some(o => o.label === unit.size)) return null;

  const prior = priceLoadout(old, unit, band, option);
  const base = c.base - prior.base;
  const extras = c.extras - prior.extras;
  const upgrade = enhancement ? c.enhancementCost - (history.enhancements[enhancement.id] ?? c.enhancementCost) : 0;
  const delta = base + extras + upgrade;
  return { before: c.total - delta, delta, base, extras, upgrade };
}

export function comparePrices(cr: ComputedRoster, history: History) {
  const rows = cr.units.map(c => ({ c, change: compareUnit(c, cr.chapter, history) }));
  const changed = rows.filter(({ change: d }) => d && (d.base || d.extras || d.upgrade));
  const unknown = rows.filter(row => !row.change);
  const delta = unknown.length ? null : changed.reduce((sum, row) => sum + row.change!.delta, 0);
  return { changed, unknown, delta };
}
