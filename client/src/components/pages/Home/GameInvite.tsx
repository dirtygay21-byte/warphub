import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { getServicePricing } from '@/apiUtils/pricing';
import { seatEstimate } from '@/utils/seatEstimate';
import { getGameInvite } from '@/apiUtils/booking';
import { formatClubDate, formatClubTimeRange } from '@/utils/clubTime';
import { gameTerms } from '@/utils/openGameShare';
import { useJoinGame } from './useJoinGame';
import { ClubDialog, primary, secondary } from './ClubDialog';

export function GameInvite({ id, close }: { id: string; close: () => void }) {
  const [target, setTarget] = useState(id);
  const navigate = useNavigate();
  const join = useJoinGame();
  const q = useQuery({
    queryKey: ['game-invite', target],
    queryFn: () => getGameInvite(target),
    retry: false,
    staleTime: 0,
  });
  const data = q.data;
  const g = data?.status === 'open' ? data.game : null;
  const player = g?.players[0];
  const pricing = useQuery({
    queryKey: ['service-pricing', g?.serviceId],
    queryFn: () => getServicePricing(g!.serviceId),
    enabled: !!g,
    retry: false,
  });
  const price = g && seatEstimate(pricing.data, g.occupied + 1, g.extraHours ?? 0);
  return (
    <ClubDialog title={g?.serviceTitle || 'Приглашение в клуб'} close={close}>
      {q.isFetching ? (
        <p>Проверяем место…</p>
      ) : q.isError || !data ? (
        <button className={secondary} onClick={() => void q.refetch()}>
          Не удалось проверить. Повторить
        </button>
      ) : data.status === 'mine' ? (
        <>
          <p>Вы уже записаны на эту игру.</p>
          <button
            className={primary}
            onClick={() => {
              close();
              navigate('/reservations?booking=' + data.reservationId);
            }}
          >
            Моя запись
          </button>
        </>
      ) : data.status === 'open' && g ? (
        <>
          <div className="space-y-1 rounded-2xl bg-white/5 p-4">
            <strong>
              {player?.gameLabel} · {/стол/i.test(g.tableName) ? g.tableName : 'Стол ' + g.tableName}
            </strong>
            <p>
              {formatClubDate(g.startsAt)} · {formatClubTimeRange(g.startsAt, g.endsAt)}
            </p>
            <p className="text-sm text-fg-2">
              {[player?.firstName, player?.army, player?.experienceLabel].filter(Boolean).join(' · ')}
            </p>
            <p>{gameTerms(player)}</p>
            <p className="text-sm text-fg-2">
              Свободных мест {g.freeSeats} ·{' '}
              {price
                ? '≈ ' + price + ' за место до скидок и аренды'
                : pricing.isLoading
                  ? 'Уточняем цену…'
                  : 'Уточните цену в клубе'}
            </p>
          </div>
          <button
            className={primary}
            onClick={() => {
              close();
              join(g);
            }}
          >
            Проверить условия и записаться
          </button>
        </>
      ) : (
        data.status !== 'open' && (
          <>
            <p>
              {
                {
                  moved: 'Запись отменили или перенесли',
                  past: 'Игра уже началась',
                  full: 'Место уже заняли или оно недоступно',
                  unavailable: 'Приглашение недоступно',
                }[data.status]
              }
            </p>
            {data.alternatives?.map((a) => (
              <button key={a.hostId} className={secondary} onClick={() => setTarget(a.hostId!)}>
                {a.players[0]?.gameLabel} · {formatClubDate(a.startsAt)} ·{' '}
                {formatClubTimeRange(a.startsAt, a.endsAt)}
              </button>
            ))}
            <button className={primary} onClick={close}>
              На главную
            </button>
          </>
        )
      )}
    </ClubDialog>
  );
}
