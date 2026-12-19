import { isDeepStrictEqual } from 'node:util';
import { loadRoster } from './whrules-wargear.mjs';

// A linked roster row prices a particular composition. Its separate single-model
// price in the points table is not a legal unit size. Keep the table for auditing.
export function linkedSizes(ds, unit) {
  const fail = () => { throw new Error('Несовместимый состав или цена: ' + ds.name); };
  if (!unit?.linked || unit.name !== ds.name || ds.costs.length !== 1 || ds.costVariants?.length) fail();
  const groups = ds.composition.map(line => line.match(/^(\d+)-(\d+) (.+)$/));
  if (groups.length !== 2 || groups.some((g, i) => !g || g[3] !== unit.minis[i]?.n)) fail();
  const extra = groups.findIndex(g => g[1] === '0' && g[2] === '1');
  if (extra < 0 || +groups[1 - extra][1] <= 1) fail();
  const prices = ds.costs[0].options;
  const single = prices.find(p => p.models === 1);
  if (!single) fail();
  const options = new Map();
  for (const { comp, per: [lo, hi], pts } of unit.sizes) {
    if (comp.length !== 2 || !Number.isInteger(lo) || !Number.isInteger(hi) || lo < 2 || hi < lo || hi > 150) fail();
    const optional = comp.find(([i]) => i === extra);
    const regular = comp.find(([i]) => i === 1 - extra);
    if (!optional || !regular || optional.length !== 2 || ![0, 1].includes(optional[1])) fail();
    const n = optional[1];
    if (regular[1] !== lo - n || (regular[2] ?? regular[1]) !== hi - n) fail();
    for (let models = lo; models <= hi; models++) {
      const main = models - n;
      if (main < +groups[1 - extra][1] || main > +groups[1 - extra][2]) fail();
      const tier = prices.filter(p => p.models >= main).sort((a, b) => a.models - b.models)[0];
      if (!tier || tier.cost + n * single.cost !== pts) fail();
      const option = options.get(models) ?? { label: models + ' models', models, cost: pts, compositions: [] };
      const counts = Object.fromEntries(groups.map((g, i) => [g[3], i === extra ? n : main]));
      if (option.compositions.some(c => isDeepStrictEqual(c.counts, counts))) fail();
      option.compositions.push({ counts, cost: pts });
      options.set(models, option);
    }
  }
  const main = groups[1 - extra];
  if (+main[1] > +main[2] || +main[2] >= 150) fail();
  for (let n = +main[1]; n <= +main[2]; n++) {
    for (const k of [0, 1]) if (!options.get(n + k)?.compositions.some(c => c.counts[main[3]] === n)) fail();
  }
  return [...options.values()].sort((a, b) => a.models - b.models).map(option => {
    // Default to the ordinary squad at that size, including for previously saved rosters.
    option.compositions.sort((a, b) => b.counts[main[3]] - a.counts[main[3]]);
    option.cost = option.compositions[0].cost;
    return option;
  });
}

export function applyLinkedSizes(files, snap, update) {
  if (snap.fingerprint !== update.fingerprint) throw new Error('linked sizes: fingerprint');
  let changed = 0;
  for (const { army, id, faction, slug } of update.units) {
    const ds = files[army + '.json'].datasheets.find(d => d.id === id);
    const sizes = linkedSizes(ds, snap.factions[faction].units.find(u => u.id === slug));
    if (isDeepStrictEqual(ds.linkedSizes, sizes)) continue;
    ds.linkedSizes = sizes;
    changed++;
  }
  return { changed, lines: ['Размеры по составу: ' + changed] };
}
applyLinkedSizes.load = loadRoster;
