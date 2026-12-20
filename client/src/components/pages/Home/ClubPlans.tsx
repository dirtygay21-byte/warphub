import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '@/apiUtils/general';
import { getDndGames, type DndGame } from '@/apiUtils/dnd';
import { gameHasPoints, type WhGame, type WhPlayerDetails } from '@/apiUtils/booking';
import { useBookingOptions } from '@/hooks/useBookingOptions';
import { clubDateKeyOf, formatClubDate, formatClubTimeRange } from '@/utils/clubTime';
import { shareToChat, WARPHUB_BOT_URL } from '@/utils/telegramApp';
import { useReservationStore } from '@/stores/useReservationStore';
import { useRegistrationStageStore } from '@/stores/useRegistrationStageStore';
import { ClubDialog, primary, secondary } from './ClubDialog';
import { GameInvite } from './GameInvite';
import { JoinForm } from './Dnd/DndSection';

type Kind = 'again' | 'dnd' | 'find';
type Setup = { kind: Kind; serviceId?: number; day?: string; reservationId?: string; details?: WhPlayerDetails };
type Time = { startsAt: string; endsAt: string };
type Slot = Time & {
  serviceId: number;
  disciplineId: number;
  tableId: number;
  label: string;
  category?: 'wh' | 'small';
};
type Settings = {
  game?: WhGame;
  limit?: number;
  mode?: 'league' | 'friendly';
  beginner?: boolean;
  times: string[];
};
type Plan = {
  id: string;
  kind: Kind;
  settings: Settings;
  paired: boolean;
  owner: boolean;
  label: string;
  table: Slot[];
  games: DndGame[];
  totals: Record<string, number>;
  mine: string[];
  responded: number;
  common: string[];
  invite: string | null;
};
const titles = { find: 'Могу сыграть', again: 'Сыграем ещё?', dnd: 'Выбрать дату вместе' };
const post = <T,>(path: string, body: unknown) =>
  apiRequest<T>('/club-plans' + path, { method: 'POST', body: JSON.stringify(body) });
const format = (t: Time) => formatClubDate(t.startsAt) + ' · ' + formatClubTimeRange(t.startsAt, t.endsAt);
const item =
  secondary +
  ' aria-pressed:bg-accent/10 aria-pressed:text-accent aria-pressed:ring-1 aria-pressed:ring-inset aria-pressed:ring-accent/60';
const field = 'w-full min-w-0 rounded-xl bg-white/[0.07] p-3 text-base';
function toggle(list: string[], key: string) {
  return list.includes(key) ? list.filter((t) => t !== key) : [...list, key];
}

export function PlanButton(props: Setup) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="ds-press min-h-11 shrink-0 rounded-full bg-white/[0.07] px-3 text-sm font-semibold text-accent"
        type="button"
        onClick={() => setOpen(true)}
      >
        {titles[props.kind]}
      </button>
      {open && <PlanSetup {...props} close={() => setOpen(false)} />}
    </>
  );
}

function PlanSetup({ close, ...setup }: Setup & { close: () => void }) {
  const { kind, details } = setup;
  const [game, setGame] = useState<WhGame>(details?.game ?? '40k');
  const [now] = useState(() => new Date());
  const [day, setDay] = useState(setup.day ?? clubDateKeyOf(now));
  const [times, setTimes] = useState<string[]>([]);
  const [limit, setLimit] = useState(String(details?.points ?? ''));
  const [beginner, setBeginner] = useState(false);
  const [league, setLeague] = useState(details?.mode === 'league');
  const options = useBookingOptions();
  const api = useQueryClient();
  const active = useQuery({
    queryKey: ['club-plans'],
    queryFn: () => apiRequest<{ id: string; kind: Kind }[]>('/club-plans'),
    staleTime: 0,
  });
  const create = useMutation({
    mutationFn: () =>
      post<{ id?: string; invite?: string }>(
        '',
        kind === 'dnd'
          ? { kind, times }
          : {
              kind,
              times,
              game,
              limit: gameHasPoints(game) ? Number(limit) : undefined,
              beginner,
              mode: league ? 'league' : 'friendly',
              serviceId: setup.serviceId,
              reservationId: setup.reservationId,
            },
      ),
    onSuccess: () => void api.invalidateQueries({ queryKey: ['club-plans'] }),
  });
  const id = create.data?.id ?? active.data?.find((x) => x.kind === kind)?.id;
  const q = useQuery({
    queryKey: ['club-times', game, day, setup.serviceId],
    queryFn: () =>
      apiRequest<{ times: Time[] }>(
        '/club-plans/times?game=' + game + '&day=' + day + '&serviceId=' + setup.serviceId,
      ),
    enabled: !!day && kind !== 'dnd' && !id && !!setup.serviceId,
  });
  const dnd = useQuery({ queryKey: ['dnd-games'], queryFn: getDndGames, enabled: kind === 'dnd' && !id });
  const games = dnd.data?.filter((g) => g.startsAt && g.isBookable && g.available > 0) ?? [];
  const valid =
    kind === 'dnd'
      ? times.length === 2
      : times.length > 0 && (!gameHasPoints(game) || (Number(limit) > 0 && Number(limit) <= options.maxPoints));
  if (create.data?.invite) return <GameInvite close={close} id={create.data.invite} />;
  if (id && !active.isLoading) return <PlanView id={id} close={close} />;
  return (
    <ClubDialog title={titles[kind]} close={close}>
      {active.isLoading ? (
        <p>Проверяем предложения…</p>
      ) : kind === 'dnd' ? (
        <>
          <p className="text-sm text-fg-2">Отметьте две игры. Ответить смогут участники клуба с вашей ссылкой.</p>
          {dnd.isLoading ? (
            <p>Загружаем игры…</p>
          ) : dnd.isError ? (
            <button className={secondary} onClick={() => void dnd.refetch()}>
              Повторить загрузку
            </button>
          ) : games.length < 2 ? (
            <p>Для опроса нужны две игры с датой и свободными местами.</p>
          ) : (
            games.map((g) => (
              <button
                key={g.id}
                className={item}
                aria-pressed={times.includes(String(g.id))}
                disabled={times.length === 2 && !times.includes(String(g.id))}
                onClick={() => setTimes(toggle(times, String(g.id)))}
              >
                {g.title} · {g.scheduleLabel}
              </button>
            ))
          )}
        </>
      ) : (
        <>
          {kind === 'find' && (
            <div className="grid grid-cols-2 gap-1">
              {options.games.map((g) => (
                <button
                  key={g.value}
                  className={item}
                  aria-pressed={game === g.value}
                  onClick={() => {
                    setGame(g.value as WhGame);
                    setTimes([]);
                    setLimit('');
                  }}
                >
                  {g.label}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            {gameHasPoints(game) && (
              <input
                className={field}
                inputMode="numeric"
                aria-label="Лимит очков"
                placeholder="Лимит очков"
                value={limit}
                onChange={(e) => setLimit(e.target.value.replace(/\D/g, '').slice(0, 5))}
              />
            )}
            <button className={item} aria-pressed={league} onClick={() => setLeague(!league)}>
              {league ? 'В лигу' : 'Без рейтинга'}
            </button>
          </div>
          <label className="block text-sm">
            День игры
            <input
              type="date"
              className={field}
              value={day}
              min={clubDateKeyOf(now)}
              max={clubDateKeyOf(new Date(now.getTime() + 29 * 86400000))}
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
          <div className="no-scrollbar flex gap-2 overflow-x-auto">
            {q.isLoading ? (
              <p>Проверяем столы…</p>
            ) : q.isError ? (
              <button className={secondary} onClick={() => void q.refetch()}>
                Повторить загрузку
              </button>
            ) : q.data?.times.length ? (
              q.data.times.map((t) => (
                <button
                  key={t.startsAt}
                  className={item + ' shrink-0 !w-auto'}
                  aria-pressed={times.includes(t.startsAt)}
                  disabled={
                    !times.includes(t.startsAt) &&
                    (times.length >= (kind === 'again' ? 2 : 12) ||
                      new Set([...times, t.startsAt].map((t) => t.slice(0, 10))).size > 2)
                  }
                  onClick={() => setTimes(toggle(times, t.startsAt))}
                >
                  {formatClubTimeRange(t.startsAt, t.endsAt)}
                </button>
              ))
            ) : (
              <p className="text-sm text-fg-2">Нет свободных столов на полную партию. Выберите другой день.</p>
            )}
          </div>
          {times.length > 0 && (
            <div className="no-scrollbar flex gap-1 overflow-x-auto">
              {times.map((t) => (
                <button
                  className="min-h-10 shrink-0 px-2 text-sm text-accent"
                  key={t}
                  onClick={() => setTimes(toggle(times, t))}
                >
                  {formatClubDate(t)} · {t.slice(11, 16)} ×
                </button>
              ))}
            </div>
          )}
          {kind === 'find' && (
            <label className="flex min-h-10 items-center gap-2 text-sm">
              <input type="checkbox" checked={beginner} onChange={(e) => setBeginner(e.target.checked)} />
              Готов помочь новичку
            </label>
          )}
          <p className="text-sm text-fg-2">
            {kind === 'again'
              ? 'Предложите прошлому сопернику до двух вариантов.'
              : 'Отметьте удобное время на одну или две даты. При совпадении пришлём предложение.'}{' '}
            Стол пока останется свободным.
          </p>
        </>
      )}
      {create.isError && (
        <p role="alert" className="text-danger">
          {create.error.message}
        </p>
      )}
      <button
        className={primary}
        disabled={active.isLoading || create.isPending || !valid}
        onClick={() => create.mutate()}
      >
        {kind === 'dnd' ? 'Создать опрос' : kind === 'again' ? 'Предложить реванш' : 'Найти соперника'}
      </button>
    </ClubDialog>
  );
}

// Reuse the regular checkout, including the club's fee, army and consent checks.
function review(p: Plan, s: Slot) {
  const store = useReservationStore.getState();
  const stages = useRegistrationStageStore.getState();
  store.resetReservation();
  stages.resetStages();
  store.setDisciplineId(s.disciplineId);
  store.setServiceId(s.serviceId);
  const [y, m, d] = s.startsAt.slice(0, 10).split('-').map(Number);
  store.setSelectedDate(new Date(y!, m! - 1, d));
  const window = { startsAt: s.startsAt, endsAt: s.endsAt };
  store.setSelectedSlot({
    kind: 'new',
    label: s.label,
    category: s.category,
    tableId: s.tableId,
    window,
    capacity: 2,
    plan: { id: p.id, game: p.settings.game!, points: p.settings.limit ?? null, mode: p.settings.mode! },
    segments: [{ ...window, freeSeats: 2 }],
  });
  useReservationStore.setState({ suggestedStart: s.startsAt });
  stages.nextStage();
  stages.nextStage();
  stages.nextStage();
}

export function PlanView({ id, close }: { id: string; close: () => void }) {
  const api = useQueryClient();
  const navigate = useNavigate();
  const [dnd, join] = useState<DndGame>();
  const [draft, setDraft] = useState<string[]>();
  const q = useQuery({
    queryKey: ['club-plan', id],
    queryFn: () => apiRequest<Plan>('/club-plans/' + id),
    retry: false,
    refetchInterval: 15000,
  });
  const vote = useMutation({
    mutationFn: (times: string[] | null) => post('/' + id, { times }),
    onSuccess: async (_, times) => {
      void api.invalidateQueries({ queryKey: ['club-plans'] });
      if (!times) {
        close();
        api.removeQueries({ queryKey: ['club-plan', id] });
        return;
      }
      setDraft(undefined);
      await q.refetch();
    },
  });
  const p = q.data;
  if (q.isError || !p)
    return (
      <ClubDialog title="Предложение" close={close}>
        {q.isError ? (
          <>
            <p>{q.error.message}</p>
            <button className={secondary} onClick={() => void q.refetch()}>
              Проверить ещё раз
            </button>
          </>
        ) : (
          <p>Проверяем время…</p>
        )}
      </ClubDialog>
    );
  if (p.invite) return <GameInvite id={p.invite} close={close} />;
  if (dnd)
    return (
      <ClubDialog title="Запись на D&D" close={close}>
        <JoinForm
          game={dnd}
          onBack={() => join(undefined)}
          onDone={() => {
            close();
            navigate('/reservations');
          }}
        />
      </ClubDialog>
    );
  const selected = draft ?? p.mine;
  const poll = p.kind === 'dnd';
  const waiting = !poll && !p.paired;
  const ready = p.table.filter((t) => p.common.includes(t.startsAt));
  const items = poll
    ? p.games.map((g) => ({ id: String(g.id), text: g.title + ' · ' + g.scheduleLabel }))
    : p.table.map((t) => ({ id: t.startsAt, text: format(t) }));
  return (
    <ClubDialog
      title={
        poll
          ? 'Опрос D&D'
          : waiting
            ? 'Ищем соперника'
            : ready.length
              ? 'Время согласовано'
              : 'Выберите общее время'
      }
      close={close}
    >
      {poll ? (
        <p className="text-sm text-fg-2">
          Ответили {p.responded}. Опрос не занимает места. Запись подтверждается отдельно.
        </p>
      ) : (
        <p className="text-sm font-bold">
          {[
            p.label,
            p.settings.limit && 'до ' + p.settings.limit,
            p.settings.mode === 'league' ? 'В лигу' : 'Без рейтинга',
            p.settings.beginner ? 'Помощь новичку' : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {!items.length && (
        <p>Подходящее время уже заняли или оно прошло. Закройте предложение и выберите другие даты.</p>
      )}
      {!!items.length &&
        (waiting ? (
          <p className="text-sm">Сообщим о совпадении. Поиск закончится, когда пройдёт последний вариант.</p>
        ) : !poll && ready.length > 0 ? (
          <p className="text-sm">
            {p.owner
              ? 'Оформите своё место. Соперник получит приглашение за этот стол.'
              : 'Соперник оформляет своё место. Когда оно будет подтверждено, вы получите приглашение.'}
          </p>
        ) : (
          !draft && p.mine.length > 0 && <p className="text-sm text-fg-2">Ответ сохранён. Можно изменить выбор.</p>
        ))}
      {items.map((t) => (
        <button
          key={t.id}
          className={item + ' block'}
          disabled={waiting}
          aria-pressed={selected.includes(t.id)}
          onClick={() => setDraft(toggle(selected, t.id))}
        >
          {selected.includes(t.id) && <span aria-hidden>✓ </span>}
          {t.text}
          {poll ? ' · ' + p.totals[t.id] + ' из ' + p.responded : ''}
        </button>
      ))}
      {draft && (
        <button className={primary} disabled={!draft.length || vote.isPending} onClick={() => vote.mutate(draft)}>
          Подтвердить выбор
        </button>
      )}
      {poll && p.owner && (
        <button
          className={secondary + ' block'}
          onClick={() => shareToChat('Выберем время для D&D в WarpHub?', WARPHUB_BOT_URL + '?startapp=plan_' + id)}
        >
          Поделиться опросом
        </button>
      )}
      {!draft &&
        poll &&
        p.games
          .filter((g) => p.responded >= 2 && p.totals[String(g.id)] === p.responded)
          .map((g) => (
            <button className={primary} key={g.id} onClick={() => join(g)}>
              К записи · {g.scheduleLabel}
            </button>
          ))}
      {!draft &&
        p.owner &&
        ready.map((s) => (
          <button
            key={s.startsAt}
            className={primary}
            onClick={() => {
              close();
              review(p, s);
            }}
          >
            К записи · {ready.length === 1 ? formatClubTimeRange(s.startsAt, s.endsAt) : format(s)}
          </button>
        ))}
      {vote.isError && (
        <p role="alert" className="text-danger">
          {vote.error.message}
        </p>
      )}
      <button
        className="min-h-11 w-full text-sm text-fg-2"
        disabled={vote.isPending}
        onClick={() => vote.mutate(null)}
      >
        {poll
          ? p.owner
            ? 'Закрыть опрос'
            : 'Убрать мой ответ'
          : waiting
            ? 'Снять заявку'
            : 'Отказаться от встречи'}
      </button>
    </ClubDialog>
  );
}
