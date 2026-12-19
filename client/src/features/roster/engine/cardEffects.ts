import { splitWeaponKeywords } from '../glossary';
import type { ComputedRoster, ComputedUnit } from './compute';
import { groupOf } from './group';
import type { Enhancement, UnitAbility, WeaponProfile } from './types';

type Scope = 'any' | 'ranged' | 'melee';
export type EffectSource = {
  owner: ComputedUnit;
  rule: UnitAbility | Enhancement;
};
export interface CardEffect {
  scope: Scope;
  label: string;
  condition?: string;
  sources: EffectSource[];
}

// Core Rules 1.7 §19.01, FAQ §19 and Muster Armies (09.12.2026):
// https://40k-rules.warhammer-community.com/en/core-rules
// Only unit-wide effects cross the attachment. Never infer effects from one keyword
// inside a longer rule, a stratagem, a wargear choice, or a model-only ability.
export function effectMembers(c: ComputedUnit, cr: ComputedRoster): ComputedUnit[] {
  const members = groupOf(c, cr);
  if (!members.length || !members.includes(c) || members.some((m) => !m.ds || m.ds.outdated)) return [c];
  const invalid = cr.issues.some(
    (i) => i.level === 'error' && i.code.startsWith('attach-') && members.some((m) => i.unitUids?.includes(m.unit.uid)),
  );
  return invalid ? [c] : members;
}

export function activeEnhancement(c: ComputedUnit, cr: ComputedRoster) {
  const e = c.enhancement;
  if (!e || e.outdated || !c.ds?.enhancements.includes(e.id) || !cr.detachments.some((d) => d.id === e.detachment && !d.outdated)) return;
  if (
    cr.issues.some(
      (i) =>
        i.level === 'error' && /^(enh-|upg-|houndpack-enhancement)/.test(i.code) && (!i.unitUids?.length || i.unitUids.includes(c.unit.uid)),
    )
  )
    return;
  return e;
}

type Grant = Omit<CardEffect, 'sources'>;
function parseUnitRule(rule: UnitAbility | Enhancement, leading: boolean): Grant[] {
  if (rule.incomplete) return [];
  let text = rule.text.trim().replace(/’/g, "'");
  if ('restriction' in rule && rule.restriction) {
    const prefix = rule.restriction.trim().replace(/’/g, "'");
    if (text.startsWith(prefix)) text = text.slice(prefix.length).trim();
  }
  const lead = /^While this model is leading a unit, /i;
  const whileLeading = lead.test(text);
  if (whileLeading) {
    if (!leading) return [];
    text = text.replace(lead, '').replace(/^that unit's /i, "this unit's ");
  }
  const weapons = /^(?:(ranged|melee) )?weapons equipped by models in (this|that) unit have the (\[[^\]]+\]) ability\.$/i.exec(text);
  if (weapons && (weapons[2].toLowerCase() === 'this' || whileLeading))
    text = "This unit's " + (weapons[1] ? weapons[1] + ' ' : '') + 'attacks have ' + weapons[3] + '.';

  const hit =
    /^this unit's (?:(ranged|melee) )?attacks(?: that target (?:an enemy |a )unit within (\d+)" of this unit)? (?:have|can) (.+)\.$/i.exec(text);
  if (!hit) return [];
  const scope = (hit[1]?.toLowerCase() ?? 'any') as Scope;
  const condition = hit[2] ? '≤ ' + hit[2] + '″' : undefined;
  const body = hit[3];
  if (/^(?:\+\d+"? (?:A|S|AP|D|R|BS|WS|to (?:hit|wound) rolls)|re-roll (?:hit|wound|damage) rolls(?: of 1)?)$/i.test(body))
    return [{ scope, label: body, condition }];
  if (!/^\[[^\]]+\](?: and \[[^\]]+\])?$/.test(body)) return [];
  return body.split(' and ').map((part) => {
    const raw = part.slice(1, -1);
    const sep = raw.indexOf(':');
    const target = sep < 0 ? undefined : raw.slice(sep + 1).trim();
    return { scope, label: sep < 0 ? raw : raw.slice(0, sep), condition: [condition, target].filter(Boolean).join(' · ') || undefined };
  });
}

/** Re-evaluate from the saved choices, never write back to the catalog or mutate attack stats. */
export function cardEffects(c: ComputedUnit, cr: ComputedRoster): CardEffect[] {
  const members = effectMembers(c, cr);
  const effects = new Map<string, CardEffect>();
  for (const owner of members) {
    if (!owner.ds || owner.ds.outdated || (owner.ds.support && members.length === 1)) continue;
    const rules: (UnitAbility | Enhancement)[] = owner.ds.abilities.filter((a) => a.type === 'datasheet');
    const e = activeEnhancement(owner, cr);
    if (e) rules.push(e);
    for (const rule of rules) {
      for (const grant of parseUnitRule(rule, members.length > 1 && !!owner.unit.attachedTo)) {
        const key = [grant.scope, grant.label, grant.condition].join('|').toUpperCase();
        const value: CardEffect = effects.get(key) ?? { ...grant, sources: [] };
        value.sources.push({ owner, rule });
        effects.set(key, value);
      }
    }
  }
  return [...effects.values()];
}

export function forProfile(effects: CardEffect[], p: Pick<WeaponProfile, 'type' | 'keywords'>): CardEffect[] {
  const existing = new Set(splitWeaponKeywords(p.keywords).map((k) => k.toUpperCase()));
  const visible = new Map<string, CardEffect>();
  for (const e of effects) {
    if (e.scope !== 'any' && e.scope !== p.type.toLowerCase()) continue;
    const label = e.label.toUpperCase();
    // Torrent automatically hits. No Hit roll or Critical Hit, and no Precision/Indirect Fire.
    if (existing.has('TORRENT') && /^(LETHAL HITS|SUSTAINED HITS|PRECISION|INDIRECT FIRE|RE-ROLL HIT|\+\d+ (TO HIT|BS))/.test(label)) continue;
    const key = label + (e.condition ? ': ' + e.condition.toUpperCase() : '');
    if (existing.has(label) || existing.has(key)) continue;
    const prev = visible.get(key);
    visible.set(key, prev ? { ...prev, sources: [...prev.sources, ...e.sources] } : e);
  }
  return [...visible.values()];
}

interface DefenceGrant {
  source: string;
  inv?: number;
  fnp?: number;
}

/** Only an unconditional benefit on a uniquely identified bearer. */
function bearerDefence(c: ComputedUnit, cr: ComputedRoster): DefenceGrant | undefined {
  if (c.models !== 1 || c.ds?.stats.length !== 1) return;
  const e = activeEnhancement(c, cr);
  if (!e || e.incomplete || e.upgrade) return;
  const text = e.text.trim();
  const fnp = /^[^.]+ model only\. The bearer has the Feel No Pain ([2-6])\+ ability\.$/i.exec(text);
  if (fnp) return { source: e.name, fnp: Number(fnp[1]) };
  const inv = /^[^.]+ model only\. The bearer has a ([2-6])\+ invulnerable save\.$/i.exec(text);
  if (inv) return { source: e.name, inv: Number(inv[1]) };
}

export function defenceSummary(grants: DefenceGrant[], en: boolean) {
  return grants.map(g => [
    g.source,
    g.inv && (en ? 'Invulnerable save ' : 'Неуязвимый спас-бросок ') + g.inv + '+',
    g.fnp && (en ? 'Feel No Pain ' : 'Игнорирование ран ') + g.fnp + '+',
  ].filter(Boolean).join(' · ')).join(' / ');
}

// WH Rules 1008, roster/adeptus-mechanicus, Servitor Battleclade modelKws.
// A unit keyword alone cannot make every model in a mixed profile eligible.
export function modelDefence(c: ComputedUnit, cr: ComputedRoster) {
  const ds = c.ds;
  if (!ds) return [];
  const rule = (id: string) => cr.detachments.find(d => d.id === id && !d.outdated)
    ?.abilities.find(a => a.id === id + ':rule');
  const mantle = ds.faction === 'AdM' && rule('000001159');
  const knights = ds.factionKeywords.some(k => k.toUpperCase() === 'IMPERIAL KNIGHTS') && rule('000001145');
  const bearer = bearerDefence(c, cr);
  return ds.stats.map(profile => {
    const keys = new Set(profile.keywords ?? []);
    if (ds.faction === 'AdM' && ds.id === '000004119' && profile.name === 'Servitor Underseer') keys.add('Tech-Priest');
    const eligible = [...keys, ...(ds.stats.length === 1 ? ds.keywords : [])].some(k => k.toUpperCase() === 'TECH-PRIEST');
    const defence: DefenceGrant[] = [];
    if (!ds.outdated) {
      if (mantle && eligible) defence.push({ source: mantle.name, inv: 4, fnp: 5 });
      if (knights) defence.push({ source: knights.name, fnp: 6 });
      if (bearer) defence.push(bearer);
    }
    let inv = profile.inv;
    for (const grant of defence) {
      if (grant.inv && !(Number(inv) > 0 && Number(inv) <= grant.inv)) inv = String(grant.inv);
    }
    return { ...profile, keywords: [...keys], inv, defence, defenceSource: defence[0]?.source };
  });
}
