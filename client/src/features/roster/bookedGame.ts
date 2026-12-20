import { useEffect, useRef } from 'react';
import type { BookingGame, BookingRoster } from './bookingRosters';
import { call, type OnlineGame } from './online';
import { loadRosters, loadAosRosters, loadKtRosters, loadWarcryRosters } from './storage';

export const openBookedGame = (id: string) => call<OnlineGame>('/roster/games/booking/' + id, { method: 'POST' });

function snapshot<T extends { id: string; name: string; updatedAt: number }>(
  picked: BookingRoster,
  rows: T[],
  encode: (r: T) => string,
) {
  const found = rows.find((item) => item.id === picked.id);
  if (!found || found.updatedAt !== picked.updatedAt)
    throw new Error('Состав изменился. Выберите актуальную версию');
  return { name: found.name.slice(0, 180), code: encode(found) };
}

export async function exchange(room: OnlineGame, picked: BookingRoster | null) {
  const system = room.bookingSystem;
  if (!system) throw new Error('Откройте игру из билета');
  async function encode(item: BookingRoster) {
    switch (system) {
      case '40k':
        return snapshot(item, await loadRosters(), (await import('./engine/roster')).encodeRoster);
      case 'aos':
        return snapshot(item, await loadAosRosters(), (await import('./aos/roster')).encodeAosRoster);
      case 'kt':
        return snapshot(item, await loadKtRosters(), (await import('./kt/roster')).encodeKtRoster);
      case 'warcry':
        return snapshot(item, await loadWarcryRosters(), (await import('./warcry/roster')).encodeWarcryRoster);
    }
  }
  const lineup = picked ? { system, ...(await encode(picked)) } : null;
  const response = await call('/roster/games/' + room.id + '/lineup', {
    method: 'POST',
    body: JSON.stringify({ lineup }),
  });
  if (!response.ok) throw new Error(response.error);
}

type Launch = { system: BookingGame; code: string };
export function gameLaunch(): Launch | null {
  const request = typeof history !== 'undefined' && history.state?.usr?.bookedGame;
  return request && ['40k', 'aos', 'kt', 'warcry'].includes(request.system) && typeof request.code === 'string'
    ? request
    : null;
}

export function useBookedJoin(system: BookingGame, ready: boolean, join: (code: string) => Promise<boolean>) {
  const started = useRef(false);
  useEffect(() => {
    const request = gameLaunch();
    if (!ready || started.current || request?.system !== system) return;
    started.current = true;
    history.replaceState({ ...history.state, usr: { ...history.state.usr, bookedGame: null } }, '');
    void join(request.code);
  }, [system, ready, join]);
}
