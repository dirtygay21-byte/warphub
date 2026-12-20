import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getRosterAccess } from '@/apiUtils/roster';
import type { WhPlayerDetails } from '@/apiUtils/booking';
import { bookedRoster, rememberRoster } from '@/utils/bookedRoster';
import { useAuthStore } from '@/stores/useAuthStore';
import { ClubDialog, primary, secondary } from '../../Home/ClubDialog';
import type { BookingRoster } from '@/features/roster/bookingRosters';
import type { OnlineGame } from '@/features/roster/online';
import { RosterPick } from '@/components/booking/RosterPick';

export function BookedGame({ id, details }: { id: string; details: WhPlayerDetails }) {
  const access = useQuery({ queryKey: ['roster-access'], queryFn: getRosterAccess, retry: false });
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [visible, show] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [picked, pick] = useState<BookingRoster | null>(null);
  const [room, setRoom] = useState<OnlineGame | null>(null);
  const game = details.game ?? '40k';
  if (!access.data?.hasAccess || !user) return null;
  const saved = bookedRoster(user.id, id);
  const side = room?.playerSeat;
  const current = side && room?.lineups?.[side];
  const changed = !!saved && saved.id === picked?.id && saved.updatedAt !== picked.updatedAt;
  const delta =
    details.points && saved?.points != null && picked?.points != null ? picked.points - saved.points : 0;
  const over = details.points && picked?.points && picked.points > details.points;
  async function run(fn: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось открыть партию');
    } finally {
      setBusy(false);
    }
  }
  async function open() {
    setRoom(null);
    pick(null);
    show(true);
    const api = await import('@/features/roster/bookedGame');
    const result = await api.openBookedGame(id);
    if (!result.ok) throw new Error(result.error);
    if (result.data.bookingSystem !== game) throw new Error('Игра изменилась. Обновите записи');
    setRoom(result.data);
    if (saved) {
      const list = await (await import('@/features/roster/bookingRosters')).bookingRosters(game);
      pick(list.find((r) => r.id === saved.id) ?? null);
    }
  }
  function enter(active: OnlineGame) {
    navigate('/roster', { state: { bookedGame: { system: game, code: active.code } } });
  }
  return (
    <div className="px-4 pb-2">
      <button className={secondary} disabled={busy} onClick={() => void run(open)}>
        Начать игру · WarpBuilder
      </button>
      {visible && (
        <ClubDialog title="Партия из брони" close={() => show(false)}>
          {room && (
            <>
              <p className="text-sm text-fg-2">
                {room.players.p1?.name} · {room.players.p2?.name}
              </p>
              {current ? (
                <>
                  <strong>{current.name}</strong>
                  <p>
                    {room.lineups?.p1 && room.lineups?.p2
                      ? 'Оба ростера открыты в памятке'
                      : 'Ваш ростер скрыт до согласия соперника'}
                  </p>
                  <button className={primary} disabled={busy} onClick={() => enter(room)}>
                    Продолжить игру
                  </button>
                  <button
                    className={secondary}
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await (await import('@/features/roster/bookedGame')).exchange(room, null);
                        setRoom({ ...room, lineups: null });
                      })
                    }
                  >
                    Закрыть обмен
                  </button>
                </>
              ) : (
                <>
                  <RosterPick game={game} onPick={pick} />
                  {picked && (
                    <p className="break-words font-bold">
                      {picked.name}
                      {details.points && picked.points != null
                        ? ' · ' + picked.points + ' / ' + details.points
                        : ''}
                    </p>
                  )}
                  {changed && (
                    <p className="text-sm text-warn">
                      После записи ростер изменился{delta ? ' (' + (delta > 0 ? '+' : '') + delta + ' очк.)' : ''}.
                      При обмене откроется текущая версия.
                    </p>
                  )}
                  {!!over && <p className="text-sm text-danger">Состав превышает лимит. Выберите другой ростер.</p>}
                  <p className="text-sm text-fg-2">
                    Снимки откроются в памятке после согласия обоих. Настройки и действия самой партии видят все
                    участники.
                  </p>
                  {picked && (
                    <button
                      className={primary}
                      disabled={busy || !!over}
                      onClick={() =>
                        void run(async () => {
                          await (await import('@/features/roster/bookedGame')).exchange(room, picked);
                          rememberRoster(user.id, id, picked);
                          enter(room);
                        })
                      }
                    >
                      Согласен на обмен и вход
                    </button>
                  )}
                  <button className={picked ? secondary : primary} disabled={busy} onClick={() => enter(room)}>
                    Войти без обмена
                  </button>
                </>
              )}
            </>
          )}
          {busy && <p role="status">Проверяем состав стола…</p>}
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          {!room && !busy && (
            <button className={secondary} onClick={() => void run(open)}>
              Повторить
            </button>
          )}
        </ClubDialog>
      )}
    </div>
  );
}
