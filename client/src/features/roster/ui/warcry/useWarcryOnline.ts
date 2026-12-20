import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { appendRemote } from '../../game/online';
import type { GameEvent } from '../../game';
import { createOnlineGame, getOnlineEvents, joinOnlineGame, postOnlineEvent, type OnlineGame } from '../../online';
import { replayWarcry, type WcEvent, type Seat } from '../../warcrygame';
import type { WarcryGameData } from '../../skirmish/types';

type Room = OnlineGame & { seat: Seat };
type Session = {
  room: Room;
  log: WcEvent[];
  writing: boolean;
  reading: boolean;
  blocked: boolean;
  revision: number;
  uncertain?: WcEvent;
};
const initial = { offline: false, sending: false, checking: false };
const wire = (e: WcEvent) => e as unknown as GameEvent;
const connectionError = 'Связь прервана. Сверяем журнал перед следующим действием.';

// Only acknowledged events are published to the screen and saved-game index.
// Keep the cursor per room, independently of React render timing.
export function useWarcryOnline(data: WarcryGameData | null | undefined, setEvents: Dispatch<SetStateAction<WcEvent[]>>) {
  const active = useRef<Session | null>(null);
  const generation = useRef(0);
  const [online, setOnline] = useState<Room | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sync, setSync] = useState(initial);

  const refresh = useCallback(async (full = false) => {
    const s = active.current;
    if (!data || !s || s.writing || (s.reading && !full)) return;
    if (full) {
      s.blocked = true;
      setSync(prev => ({ ...prev, checking: true }));
    }
    const rev = ++s.revision;
    s.reading = true;
    const valid = () => active.current === s && s.revision === rev;
    const after = full || s.blocked ? 0 : s.log.length;
    try {
      const result = await getOnlineEvents(s.room.id, after);
      if (!valid()) return;
      if(!result.ok && result.status===403){
        active.current=null;setEvents([]);setOnline(null);setError('Доступ к партии закрыт');return;
      }
      if (!result.ok) throw new Error(result.status === 0 ? connectionError : result.error);
      const { game, events } = result.data;
      if (game.id !== s.room.id || !game.seat) throw new Error('Проверьте место в комнате');
      const list = appendRemote<WcEvent>(after ? s.log : [], events as unknown as WcEvent[]);
      if (!list || list.length < game.lastSeq || list.length < s.log.length) throw new Error('Журнал неполный. Повторяем сверку.');
      if (list.length && (list[0].type !== 'game-created' || list[0].game !== 'warcry')) throw new Error('Это не комната Warcry');
      if (!after || events.length) {
        const replay = replayWarcry(list, data);
        if (!replay.ok) throw new Error(replay.error);
        s.log = list;
        setEvents(list);
      }
      if (s.uncertain) {
        const pending = s.uncertain;
        setError(list[pending.seq - 1]?.id === pending.id ? null : 'Действие не записано. Проверьте обновлённую партию и повторите его, если нужно.');
        s.uncertain = undefined;
      } else if (s.blocked) setError(null);
      s.room = { ...game, seat: game.seat };
      setOnline(s.room);
      s.blocked = false;
      setSync(initial);
    } catch (cause) {
      if (!valid()) return;
      s.blocked = true;
      setError(cause instanceof Error ? cause.message : connectionError);
      setSync({ ...initial, offline: true });
    } finally {
      if (valid()) s.reading = false;
    }
  }, [data, setEvents]);

  const leave = useCallback(() => {
    generation.current++;
    active.current = null;
    setOnline(null);
    setError(null);
    setSync(initial);
  }, []);

  const open = async (target: string | WcEvent) => {
    if (!data) return false;
    leave();
    const epoch = generation.current;
    setSync({ ...initial, checking: true });
    try {
      const result = await (typeof target === 'string' ? joinOnlineGame(target) : createOnlineGame());
      if (epoch !== generation.current) return false;
      if (!result.ok) throw new Error(result.error);
      const { id, seat } = result.data;
      if (!seat) throw new Error('Нет свободного места');
      if (typeof target !== 'string') {
        const saved = await postOnlineEvent(id, 0, wire(target));
        if (epoch !== generation.current) return false;
        if (!saved.ok) throw new Error(saved.error);
      }
      const resultLog = await getOnlineEvents(id, 0);
      if (epoch !== generation.current) return false;
      if (!resultLog.ok) throw new Error(resultLog.error);
      const log = resultLog.data.events as unknown as WcEvent[];
      if (log[0]?.type !== 'game-created' || log[0].game !== 'warcry') throw new Error('Проверьте код игры Warcry');
      const replay = replayWarcry(log, data);
      if (!replay.ok) throw new Error(replay.error);
      const room = { ...resultLog.data.game, seat };
      active.current = { room, log, writing: false, reading: false, blocked: false, revision: 0 };
      setOnline(room);
      setEvents(log);
      return true;
    } catch (cause) {
      if (epoch === generation.current) setError(cause instanceof Error ? cause.message : connectionError);
      return false;
    } finally {
      if (epoch === generation.current) setSync(initial);
    }
  };

  const send = (event: WcEvent) => {
    const s = active.current;
    if (!s || s.room.id !== online?.id || s.writing || s.blocked || event.seq !== s.log.length + 1) return false;
    s.revision++;
    s.reading = false;
    s.writing = true;
    setSync({ ...initial, sending: true });
    setError(null);
    void (async () => {
      try {
        const result = await postOnlineEvent(s.room.id, s.log.length, wire(event));
        if (active.current !== s) return;
        if (result.ok && result.data.lastSeq === event.seq) {
          s.log = [...s.log, event];
          setEvents(s.log);
          s.writing = false;
          setSync(initial);
          return;
        }
        if (!result.ok && result.status !== 0 && result.status < 500 && result.code !== 'CONFLICT') {
          setError(result.error);
          s.writing = false;
          setSync(initial);
          return;
        }
      } catch {
        // A missing response does not imply the server rejected the write.
      }
      if (active.current !== s) return;
      s.uncertain = event;
      s.writing = false;
      await refresh(true);
    })();
    return true;
  };

  useEffect(() => () => { generation.current++; active.current = null; }, []);
  const roomId = online?.id;
  useEffect(() => {
    if (!roomId) return;
    const resume = () => { if (!document.hidden) void refresh(true); };
    window.addEventListener('warphub:room',resume);
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 2500);
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      window.removeEventListener('warphub:room',resume);
      window.clearInterval(timer);
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [roomId, refresh]);
  return { online, sync, error, leave, send, start: open, join: open, refresh };
}
