import type { CostBand, Datasheet, SizeOption } from './types';

export function playableBands(ds: Datasheet): CostBand[] {
  const [band] = ds.costs;
  return ds.linkedSizes && band ? [{ ...band, options: ds.linkedSizes }] : ds.costs;
}

export function sizeCost(option: SizeOption, counts?: Record<string, number>) {
  if (!counts || !option.compositions) return option.cost;
  const keys = Object.keys(counts);
  return option.compositions.find(c => keys.length === Object.keys(c.counts).length &&
    keys.every(k => c.counts[k] === counts[k]))?.cost ?? option.cost;
}
