import { sql } from 'drizzle-orm';
import { db } from '../../db';

export const closed = (day: string) => /^2027-01-0[1-5]$/.test(day);
export const holidayKey = (date: Date) => new Date(date.getTime() + 5 * 3600000).toISOString().slice(0, 10);

export async function allowedException(day: string, userId?: string, executor: Pick<typeof db, 'execute'> = db) {
  if (!userId || !closed(day)) return false;
  const rows = await executor.execute(sql`select 1 from wh_january_access where player=${userId} and day=${day}`);
  return rows.length > 0;
}
export async function checkHoliday(at: Date, userId: string, executor: Pick<typeof db,'execute'>) {
  const day = holidayKey(at);
  return !closed(day) || allowedException(day, userId, executor);
}
