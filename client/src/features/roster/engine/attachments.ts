import type { Datasheet, FactionData } from './types';

// MFM 1.7, 09.12.2026, Show Legends, Bodyguard Units Updated.
// https://40k-rules.warhammer-community.com/en/space-marines и /en/orks.
// В снимках 995/Warmind эти цели отсутствуют. Не меняем флаг Legends у самих целей.
const targets: Record<string, Record<string, string[]>> = {
  SM: {
    '000002726': ['000002255'], // Vulkan He’stan — Sternguard
    'whr:space-marines:kaius-konorius': ['000001154'], // Kaius Konorius — Vanguard
  },
  ORK: {
    '000003707': ['000000044'], // Big Mek — Lootas
    '000001536': ['000000044'], // Big Mek with Shokk Attack Gun
    '000000012': ['000000044'], // Mek
    '000000013': ['000000019', '000000044'], // Painboy — Burna Boyz, Lootas
  },
};

export function bodyguardAdditions(ds: Datasheet): string[] {
  return ds.outdated ? [] : (targets[ds.faction]?.[ds.id] ?? []);
}

export function withBodyguards(f: FactionData): FactionData {
  if (!targets[f.id]) return f;
  const ids = new Set(f.datasheets.filter((d) => !d.outdated).map((d) => d.id));
  const datasheets = f.datasheets.map((d) => {
    const add = bodyguardAdditions(d).filter((id) => ids.has(id) && !d.leads.includes(id));
    return add.length ? { ...d, leads: [...d.leads, ...add] } : d;
  });
  return { ...f, datasheets };
}

// Captain of the Honour Guard (SM, wh-rules 995, Cato Sicarius).
// Условие проверяется для всей армии. Character и список телохранителей не меняются.
export const isCalgar = (d?: Datasheet) => d?.faction === 'SM' && d.id === '000004183';
export const isSicarius = (d: Datasheet) => d.faction === 'SM' && d.id === '000004184';
export function withRosterRole(d: Datasheet, calgar: boolean): Datasheet {
  if (!calgar || !isSicarius(d)) return d;
  return {
    ...d,
    support: true,
    abilities: d.abilities.map((a) => (a.type === 'core' && a.name === 'Leader' ? { ...a, name: 'Support', text: '', ref: undefined } : a)),
  };
}

// T’au Empire, Kroot Carnivores, Bodyguard (wh-rules 995). Только две разные карты.
export const krootPair = (d: Datasheet, models: number) => d.faction === 'TAU' && d.id === '000000413' && models === 20;
