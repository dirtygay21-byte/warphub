import { loadFull } from './whrules-map.mjs';

const key = s => s.toUpperCase().replace(/[’‘]/g, "'").replace(/‑/g, '-').trim();
const words = d => new Set([d.name, ...d.keywords, ...d.factionKeywords].map(key));

// Parse only the recipient clause. Effects ("while leading ...") never limit selection.
export function recipients(text, pool) {
  const m = key(text).match(/^(?:FRIENDLY )?(.+?)(?: MODELS?| UNITS?)? ONLY\.?$/);
  if (!m) return [];
  const vocab = new Set(pool.flatMap(d => [...words(d)]));
  const split = phrase => {
    if (vocab.has(phrase)) return [[phrase]];
    for (const k of vocab) if (phrase.startsWith(k + ' ')) {
      const rest = split(phrase.slice(k.length + 1));
      if (rest.length) return rest.map(r => [k, ...r]);
    }
    return [];
  };
  const phrase = m[1].replace(/\s*\/\s*/g, '/');
  const alternatives = phrase.replace(/^INFANTRY\/MOUNTED (.+)$/, 'INFANTRY $1 OR MOUNTED $1').split(/, (?:OR )?| OR |\//);
  const sets = alternatives.flatMap(split);
  return pool.filter(d => {
    const kw = words(d);
    return sets.some(set => set.every(k => kw.has(k)));
  });
}

// Repair missing links after the historical imports and official patches. Never
// replace a reviewed list or infer a recipient from free-form rules text.
export function applyEnhancementLinks(files, full, update) {
  if (full.fingerprint !== update.fingerprint) throw new Error('enhancements: fingerprint');
  let changed = 0;
  const lines = [];
  for (const army of update.scope) {
    const f = files[army + '.json'];
    const pool = f.datasheets.filter(d => d.group === 'own' && !d.epicHero);
    const source = Object.values(full.factions).filter(s => key(s.name) === key(f.name));
    for (const e of f.enhancements) {
      if (e.detachment === '000001129' || e.outdated || f.datasheets.some(d => d.enhancements.includes(e.id))) continue;
      const det = f.detachments.find(d => d.id === e.detachment && !d.outdated);
      if (!det) continue;
      const matches = source.flatMap(s => s.detachments).filter(d => key(d.name) === key(det.name))
        .flatMap(d => d.enhancements).filter(x => key(x.name.replace(/\s*\(Upgrade\)$/i, '')) === key(e.name));
      if (matches.length !== 1) continue;
      const src = matches[0];
      let restriction = src.body.split('.')[0];
      // The December errata replaced the entire Veil effect, omitting the old recipient clause.
      if (f.id === 'NEC' && e.name === 'Veil of Darkness' && !e.restriction) restriction = 'NECRONS model only';
      else if (key(restriction) !== key(e.restriction.replace(/\.$/, ''))) continue;
      const upgrade = e.upgrade || src.upgrade === true;
      if (f.id === 'AM' && restriction === 'SCOUT SENTINEL unit only') restriction = 'Scout Sentinels unit only';
      if (f.id === 'TS' && restriction === 'Spawn unit only') restriction = 'Chaos Spawn unit only';
      if (f.id === 'DG' && restriction === 'CONTAGION ENGINE unit only') {
        const grant = det.abilities[0]?.text.match(/Friendly (.+?) units have CONTAGION ENGINE\./);
        if (!grant) continue;
        restriction = grant[1] + ' unit only';
      }
      const exactMek = f.id === 'ORK' && restriction === 'BIG MEK WITH SHOKK ATTACK GUN model only';
      const targets = recipients(restriction, pool).filter(d => upgrade && !exactMek ? !d.character : d.character);
      if (!targets.length) continue;
      e.upgrade = upgrade;
      for (const d of targets) d.enhancements.push(e.id);
      changed += targets.length;
      lines.push(f.id + ' ' + e.name + ': ' + targets.map(d => d.name).join(', '));
    }
  }
  return { changed, lines };
}
applyEnhancementLinks.load = loadFull;
applyEnhancementLinks.afterOfficial = true;
