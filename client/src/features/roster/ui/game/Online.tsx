import { MasterControl } from '../common/MasterControl';
import { useState } from 'react';
import { haptic, shareText } from '../../telegram';
import { Button } from '../kit';
import { cx } from '../util';
import type { Seat } from '../../game';
import type { OnlineGame } from '../../online';
import { useT } from '../common/i18n';

/** Что нужно экрану игры на двух телефонах — общее для 40K (useGame) и AoS (useAosGame, 30.10.2026). */
export type OnlineLike = {
  online: (OnlineGame & { seat: Seat }) | null;
  state: { players: Record<Seat, { name: string }> } | null;
  sync: { sending: boolean; offline: boolean };
  joinOnline: (code: string) => Promise<boolean>;
  closeGame: () => void;
};

export type OnlineSystem = '40k' | 'aos' | 'kt' | 'warcry';

const SYSTEM_LABEL: Record<OnlineSystem, { title: string; route: string }> = {
  '40k': { title: 'Warhammer 40,000', route: '' },
  aos: { title: 'Age of Sigmar', route: ' → Age of Sigmar' },
  kt: { title: 'Kill Team', route: ' → Kill Team' },
  warcry: { title: 'Warcry', route: ' → Warcry' },
};

/**
 * Игра на двух телефонах (T3): создать игру (этот телефон — игрок 1, сопернику — код) или войти по коду (игрок 2);
 * вернуться к незаконченной. Журнал хранит сервер; каждый телефон действует только за своего игрока.
 */
export function OnlineStart({ game, onCreate, busy }: { game: OnlineLike; onCreate: () => Promise<void>; busy: boolean }) {
  const [code, setCode] = useState('');
  const [working, setWorking] = useState(false);
  const run = async (f: () => Promise<unknown>) => {
    setWorking(true);
    await f();
    setWorking(false);
  };
  const disabled = busy || working;
  const t = useT();
  if (location.pathname.startsWith('/offline/')) return <p className="text-sm text-fg-3">{t('Игра на двух телефонах доступна в Telegram при подключении к сети.', 'Play on two phones in Telegram with an internet connection.')}</p>;
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <p className="font-display text-xl font-semibold uppercase">{t('На двух телефонах', 'On two phones')}</p>
      <p className="mt-1 text-sm leading-snug text-fg-2">
        {t(
          'Каждый игрок ведёт игру на своём телефоне: свой ростер, тайный выбор, свои карты и CP. Счёт и ход видны обоим. Начатые игры — в «Сохранённых играх».',
          'Each player runs the game on their own phone: own roster, secret choices, own cards and CP. Score and turn are visible to both. Started games are in “Saved games”.',
        )}
      </p>
      <Button className="mt-3 w-full" disabled={disabled} onClick={() => void run(onCreate)}>
        {t('Создать игру и позвать соперника', 'Create a game and invite the opponent')}
      </Button>
      <div className="mt-3 flex gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          maxLength={8}
          placeholder={t('Код игры', 'Game code')}
          autoCapitalize="characters"
          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 font-mono text-sm uppercase tracking-widest text-white outline-none focus:border-accent"
        />
        <Button disabled={disabled || code.trim().length < 4} onClick={() => void run(() => game.joinOnline(code.trim()))}>
          {t('Войти', 'Join')}
        </Button>
      </div>
    </div>
  );
}

/** Полоса игры на двух телефонах: код, кто я, есть ли соперник, связь; «Позвать» и «К списку» (игра остаётся в сохранённых). */
export function OnlineBar({ game, system = '40k' }: { game: OnlineLike; system?: OnlineSystem }) {
  const t = useT();
  const o = game.online;
  if (!o) return null;
  const opp = o.seat === 'p1' ? 'p2' : 'p1';
  const me = game.state?.players[o.seat].name ?? (o.seat === 'p1' ? t('Игрок 1', 'Player 1') : t('Игрок 2', 'Player 2'));
  const joined = !!o.players[opp];
  const invite = () => {
    shareText(
      t(
        `Игра ${SYSTEM_LABEL[system].title} в WarpHub: откройте WarpBuilder${SYSTEM_LABEL[system].route} → «Начать игру» → «На двух телефонах» и введите код ${o.code}`,
        `${SYSTEM_LABEL[system].title} game in WarpHub: open WarpBuilder${SYSTEM_LABEL[system].route} → “Start game” → “On two phones” and enter the code ${o.code}`,
      ),
    );
    haptic.tap();
  };
  const status = game.sync.offline ? t('нет связи', 'offline') : game.sync.sending ? t('отправка…', 'sending…') : t('на связи', 'online');
  return (
    <div className="mb-3 rounded-xl border border-accent/30 bg-accent/[0.06] px-3 py-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="font-mono text-sm font-semibold tracking-widest text-accent">{o.code}</span>
        <span className="min-w-0 flex-1 truncate text-fg-2">
          {o.master?.me ? 'За' : t('Вы —', 'You are')} <b className="text-white">{me}</b> · {o.seat === 'p1' ? t('игрок 1', 'player 1') : t('игрок 2', 'player 2')}
        </span>
        <span className={cx('flex items-center gap-1', game.sync.offline ? 'text-danger' : 'text-fg-3')}>
          <span className={cx('size-1.5 rounded-full', game.sync.offline ? 'bg-danger' : game.sync.sending ? 'bg-warn' : 'bg-accent')} />
          {status}
        </span>
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <span className="min-w-0 flex-1 text-fg-3">{joined ? `${t('Соперник', 'Opponent')}: ${o.players[opp]!.name}` : t('Соперник ещё не вошёл — отправьте ему код', 'The opponent has not joined yet — send them the code')}</span>
        {!joined && (
          <button type="button" onClick={invite} className="rounded-full border border-accent/50 px-2.5 py-1 font-semibold text-accent active:bg-accent/10">
            {t('Позвать', 'Invite')}
          </button>
        )}
        <MasterControl room={o} leave={game.closeGame} />
        <button type="button" onClick={game.closeGame} className="rounded-full border border-white/15 px-2.5 py-1 font-semibold text-fg-2 active:bg-white/10">
          {t('К списку', 'To list')}
        </button>
      </div>
    </div>
  );
}
