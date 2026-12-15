export function pointsLeft(limit: number, spent: number): number | null {
  return limit > 0 && Number.isFinite(limit) && Number.isFinite(spent) ? limit - spent : null;
}

export type BudgetPrice = { price: number | null; blocked?: boolean };

/** Стабильная сортировка. Недоступные по другим правилам идут после превышений, неизвестные цены — последними. */
export function byBudget<T>(items: readonly T[], left: number, quote: (item: T) => BudgetPrice): T[] {
  return items
    .map((item) => {
      const { price, blocked } = quote(item);
      const known = price !== null && Number.isFinite(price);
      const fits = known && price <= left;
      return { item, group: !known ? 3 : blocked ? 2 : fits ? 0 : 1, rank: !known ? 0 : fits && !blocked ? -price : price };
    })
    .sort((a, b) => a.group - b.group || a.rank - b.rank)
    .map((row) => row.item);
}
