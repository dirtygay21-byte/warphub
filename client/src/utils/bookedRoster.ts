import type { BookingRoster } from '@/features/roster/bookingRosters';

// Local to this account. The roster itself never goes into a public booking.
function key(userId: string | number, id: string) {
  return 'wh:booked:' + userId + ':' + id;
}
export function rememberRoster(
  userId: string | number,
  id: string,
  r?: Pick<BookingRoster, 'id' | 'updatedAt' | 'points'> | null,
) {
  try {
    if (!r) {
      localStorage.removeItem(key(userId, id));
      return;
    }
    localStorage.setItem(key(userId, id), JSON.stringify({ id: r.id, updatedAt: r.updatedAt, points: r.points }));
  } catch {
    /* optional */
  }
}
export function bookedRoster(
  userId: string | number,
  id: string,
): Pick<BookingRoster, 'id' | 'updatedAt' | 'points'> | null {
  try {
    return JSON.parse(localStorage.getItem(key(userId, id)) || 'null');
  } catch {
    return null;
  }
}
