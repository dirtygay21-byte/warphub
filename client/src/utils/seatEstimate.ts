import type { PublicServicePricing } from '../apiUtils/pricing';

// Оценка для одного участника. Аренда относится к нему, время за столом делится на всех.
export function seatEstimate(
  price:
    | Pick<PublicServicePricing, 'unitPrice' | 'billingMode' | 'extraHourPrice' | 'armyRentalPricePer1000'>
    | undefined,
  seats: number,
  extraHours: number,
  rentalPoints = 0,
) {
  if (!price || seats < 1) return null;
  const total =
    price.unitPrice / (price.billingMode === 'per_table' ? seats : 1) +
    (extraHours ? (extraHours * price.extraHourPrice) / seats : 0) +
    (rentalPoints ? (price.armyRentalPricePer1000 * rentalPoints) / 1000 : 0);
  return Number.isFinite(total) ? total.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽' : null;
}
