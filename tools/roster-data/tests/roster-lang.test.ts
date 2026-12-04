/**
 * Переключатель RU/EN WarpBuilder 40K (07.11.2026): у каждого текста правил есть русский текст (сайт wh-rules.ru или перевод
 * WarpHub), и экраны, где показываются правила, берут его из оверлея (useRu), а не только английский текст данных.
 */
import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { ruName, ruPlain } from '../../../client/src/features/roster/ru';
import { coreStratagems, leaderNoteRu, splitOptions } from '../scripts/whrules-ru.mjs';
import { splitOptions as splitOptionsUi } from '../../../client/src/features/roster/text';

const ROOT = path.join(import.meta.dirname, '..', '..', '..');
const DATA = path.join(ROOT, 'backend', 'roster-data');
const UI = path.join(ROOT, 'client', 'src', 'features', 'roster', 'ui');

describe('русский текст есть у каждого текста правил 40K', () => {
  const index = JSON.parse(fs.readFileSync(path.join(DATA, 'index.json'), 'utf8'));
  for (const { id } of index.factions) {
    test(id, () => {
      const f = JSON.parse(fs.readFileSync(path.join(DATA, 'f', `${id}.json`), 'utf8'));
      const ru = JSON.parse(fs.readFileSync(path.join(DATA, 'ru', `${id}.json`), 'utf8'));
      const miss: string[] = [];
      for (const s of f.stratagems) if (s.text?.trim() && !ru.stratagems?.[s.id]) miss.push(`стратагема ${s.name}`);
      for (const e of f.enhancements) if (e.text?.trim() && !ru.enhancements?.[e.id]) miss.push(`улучшение ${e.name}`);
      for (const d of f.detachments) for (const a of d.abilities ?? []) if (a.text?.trim() && !ru.detachments?.[d.id]?.rules?.[a.id]) miss.push(`правило ${d.name}: ${a.name}`);
      for (const rid of f.armyRules ?? []) if (f.rules?.[rid]?.text?.trim() && !ru.rules?.[rid]) miss.push(`армейское правило ${f.rules[rid].name}`);
      for (const ds of f.datasheets) {
        const r = ru.datasheets?.[ds.id];
        ds.abilities.forEach((a: { name: string; type: string; ref?: string; text: string }, i: number) => {
          if (a.type === 'core' || !(a.ref ? f.rules?.[a.ref]?.text : a.text)?.trim()) return;
          // две способности с одним названием: вторая — ключ «название#2» (04.12.2026)
          const nth = ds.abilities.slice(0, i + 1).filter((x: { name: string; type: string }) => x.name === a.name && x.type !== 'core' && x.type !== 'faction').length;
          if (a.ref ? !ru.rules?.[a.ref] : !r?.abilities?.[nth > 1 ? `${a.name}#${nth}` : a.name]) miss.push(`${ds.name}: ${a.name}${nth > 1 ? ' #' + nth : ''}`);
        });
        if (ds.loadout?.trim() && !r?.loadout) miss.push(`${ds.name}: снаряжение`);
        if (ds.leaderNote?.trim() && !r?.leaderNote) miss.push(`${ds.name}: лидер`);
      }
      expect(miss).toEqual([]);
    });
  }
});

describe('основные стратагемы и пояснение «Лидер» с wh-rules.ru', () => {
  test('снимок основных стратагем: 10 стратагем, отпечаток содержимого сходится', () => {
    const core = coreStratagems();
    expect(core.size).toBe(10);
    expect(core.get('fire overwatch')?.name).toBe('Упреждающий огонь');
    expect(core.get('heroic intervention')?.text).toContain('+1CP — Into the Fray (В гущу боя)');
  });
  test('«Лидер»: заголовок сайта + названия юнитов; исключение — footer сайта; иначе пробел', () => {
    const site = { text: 'Эту модель можно присоединить к следующим юнитам:', footer: 'Вы можете присоединить…' };
    expect(leaderNoteRu('This model can be attached to the following units: Assault Intercessor Squad, Intercessor Squad', site)).toBe(
      'Эту модель можно присоединить к следующим юнитам: Assault Intercessor Squad, Intercessor Squad',
    );
    expect(leaderNoteRu('You can attach this model to one of the above units even if…', site)).toBe('Вы можете присоединить…');
    expect(leaderNoteRu('You can attach this model…', { text: 'Эту модель можно присоединить к следующим юнитам:' })).toBeNull();
  });
});

describe('экраны берут русский текст по переключателю', () => {
  const src = (f: string) => fs.readFileSync(path.join(UI, f), 'utf8');
  test('Правила → Стратагемы', () => {
    const s = src('Rules.tsx');
    expect(s).toContain('useRu(');
    expect(s).toContain('ruStratagem(ru, s.id)');
  });
  test('карточка юнита: улучшения в выборе, «Лидер», пояснения вариантов снаряжения', () => {
    const s = src('UnitCard.tsx');
    expect(s).toContain('const re = ruEnhancement(ru, e.id)');
    expect(s).toContain('ruDatasheet(ru, ds.id)?.leaderNote');
    expect(s).toContain('optionTextsRu(ds, ruDatasheet(ru, ds.id)?.options)');
  });
  test('простой текст из разметки сайта и название «English (Русское)»', () => {
    expect(ruPlain('Цель получает **[gloss:benefit-of-cover:преимущество от укрытия]**, __не__ [core:Deep Strike].')).toBe(
      'Цель получает преимущество от укрытия, не Deep Strike.',
    );
    expect(ruName('Упреждающий огонь', 'FIRE OVERWATCH')).toBe('FIRE OVERWATCH (Упреждающий огонь)');
  });
});

describe('варианты способности (04.12.2026): реликвии, психосилы, способности Warmaster — по-русски каждый', () => {
  const index = JSON.parse(fs.readFileSync(path.join(DATA, 'index.json'), 'utf8'));
  test('у второй способности с тем же названием и текстом-набором русский текст есть у каждого варианта', () => {
    const miss: string[] = [];
    let sets = 0;
    for (const { id } of index.factions) {
      const f = JSON.parse(fs.readFileSync(path.join(DATA, 'f', `${id}.json`), 'utf8'));
      const ru = JSON.parse(fs.readFileSync(path.join(DATA, 'ru', `${id}.json`), 'utf8'));
      for (const ds of f.datasheets) {
        ds.abilities.forEach((a: { name: string; type: string; text: string }, i: number) => {
          if (a.type === 'core' || a.type === 'faction') return;
          const nth = ds.abilities.slice(0, i + 1).filter((x: { name: string; type: string }) => x.name === a.name && x.type !== 'core' && x.type !== 'faction').length;
          const opts = nth > 1 ? splitOptions(a.text) : null;
          if (!opts) return;
          sets++;
          const r = ru.datasheets?.[ds.id]?.abilities?.[`${a.name}#${nth}`];
          for (const o of opts) if (!r?.items?.find((x: { en: string; text?: string }) => x.en === o.en && x.text)) miss.push(`${id} ${ds.name}: ${o.en}`);
          // первая способность (правило выбора) и варианты — разные русские тексты
          if (r?.text && r.text === ru.datasheets?.[ds.id]?.abilities?.[a.name]?.text) miss.push(`${id} ${ds.name}: варианты = правило`);
        });
      }
    }
    expect(sets).toBeGreaterThan(30);
    expect(miss).toEqual([]);
  });

  test('приложение и генератор одинаково делят текст на варианты', () => {
    const t = 'The Fiery Heart (Aura)\nWhile a friendly unit is within 6".\n\nCenser of the Sacred Rose (Aura)\nYou can re-roll Battle-shock tests.';
    expect(splitOptionsUi(t)).toEqual(splitOptions(t));
    expect(splitOptionsUi(t)?.map((x) => x.en)).toEqual(['The Fiery Heart (Aura)', 'Censer of the Sacred Rose (Aura)']);
    expect(splitOptionsUi('Ranged weapons equipped by the bearer have the [IGNORES COVER] ability.')).toBeNull();
  });
});
