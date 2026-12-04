import { paidWargear, type ComputedUnit } from '../engine/compute';
import { sizeLabelRu } from './unitTextRu';

/** Состав, улучшение и платное снаряжение — строкой (строка юнита в списке, сводка настройки). */
export function unitMeta(c: ComputedUnit, en: boolean): string[] {
  const opt = c.band?.options.find((o) => o.label === c.unit.size);
  const meta: string[] = [];
  if (opt && (c.band!.options.length > 1 || opt.models > 1)) meta.push(en ? opt.label : sizeLabelRu(opt.label));
  if (c.enhancement) meta.push(c.enhancement.name);
  for (const [l, n] of [...Object.entries(c.unit.addons), ...Object.entries(paidWargear(c))]) if (n > 0) meta.push(`${n}× ${l}`);
  return meta;
}
