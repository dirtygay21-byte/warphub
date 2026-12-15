import { byBudget, type BudgetPrice } from './budget';
import { bandFor, chapterGrant, computeRoster, unitChapter, type ComputedRoster, type DataLookup } from './compute';
import { newUnit, withUnit } from './roster';
import type { Datasheet, Roster, SizeOption } from './types';

export type PickerQuote = BudgetPrice & { option?: SizeOption };

/** Считаем изменение всего ростера: первая модель ордена может изменить цены уже взятых юнитов. */
export function pickerQuote(ds: Datasheet, count: number, roster: Roster, cr: ComputedRoster, L: DataLookup, bestFit: boolean): PickerQuote {
  const grant = chapterGrant(ds, cr.detachments);
  const chapter = cr.chapter ?? (ds.group === 'own' && !grant ? unitChapter(ds, L.faction.chapters) : null);
  const opts = bandFor(ds, count + 1, chapter)?.options ?? [];
  let uid = 'preview';
  while (cr.byUid.has(uid)) uid += '_';
  const unit = newUnit(ds, uid);
  const quotes = opts
    .filter((o) => Number.isFinite(o.cost))
    .map((option) => {
      const next = withUnit(roster, ds, !grant?.grant.noWarlord, unit, option.label);
      const preview = computeRoster(next, L);
      // Присоединение SUPPORT выполняется отдельно, после выбора отряда.
      const blocked = preview.issues.some((i) => i.level === 'error' && i.code !== 'support' && i.unitUids?.includes(uid));
      const price = preview.points - cr.points;
      return { option, price: Number.isFinite(price) ? price : null, blocked };
    });
  // «Помещается» без приоритета оставляет самый дешёвый доступный размер.
  return byBudget(quotes, bestFit ? cr.pointsLimit - cr.points : -Infinity, (row) => row)[0] ?? { price: null };
}
