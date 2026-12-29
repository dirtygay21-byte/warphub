import type { ReservationPricing } from "@/apiUtils/pricing";

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function billPreview(bill: ReservationPricing, lines: { unitPrice: number; share: number }[]) {
  const added = round(lines.reduce((sum, line) => sum + round(line.unitPrice * line.share), 0));
  const subtotal = round(round(bill.baseAmount + added) + bill.armyRentalAmount);
  const discounted = round(bill.discounts.reduce((sum, d) => {
    const factor = Math.max(0, 1 - (d.percent ?? 0) / 100);
    return Math.max(0, sum * factor - (d.amount ?? 0));
  }, subtotal));
  const total = round(discounted + (bill.extraTime?.amount ?? 0));
  const balance = round(total - bill.paidAmount);
  return { added, total, discount: round(subtotal - discounted), balance };
}
