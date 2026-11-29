import type { ReactNode } from 'react';
import type { DataIndex } from '../../engine/types';
import { rollOff, setupMissing, type Seat } from '../../game';
import { withLang } from '../../engine/lang';
import { haptic } from '../../telegram';
import { Button } from '../kit';
import { CardLink } from './CardSheet';
import { Dice } from './Dice';
import { RosterButton } from './RosterViewer';
import type { GameHook } from './useGame';
import { DiceHead } from '../common/DiceMode';
import { useDiceMode } from '../common/useDiceMode';
import { isEn, txName, tx } from '../common/i18n';

const LETTERS = ['A', 'B', 'C'];

/**
 * Шаг «Первый ход» (правила: бросок «кто выше», победитель ходит первым — выбора нет) + сводка подготовки +
 * «Начать битву». По договорённости первый ход можно назначить вручную.
 */
export function StepStart({ game, index }: { game: GameHook; index: DataIndex }) {
  const state = game.state!;
  const names = { p1: state.players.p1.name, p2: state.players.p2.name };
  const attempt = state.rollCount['first-turn'];
  const dice = useDiceMode((s) => s.mode);
  const missing = withLang(isEn() ? 'en' : 'ru', () => setupMissing(state)).filter((m) => m !== 'кто ходит первым' && m !== 'who goes first');

  const rollFirst = () => {
    const r = rollOff(state.seed, 'first-turn', attempt);
    if (game.dispatch({ type: 'first-turn-set', first: r.winner, source: 'random', roll: { attempt } })) haptic.ok();
  };
  const setFirst = (s: Seat) => {
    if (game.dispatch({ type: 'first-turn-set', first: s, source: 'manual' })) haptic.select();
  };
  const start = () => {
    if (game.dispatch({ type: 'battle-started' })) haptic.ok();
  };

  return (
    <div className="mt-3 space-y-2.5">
      <DiceHead title={tx('Первый ход: бросок «кто выше»', 'First turn: roll-off')} hint={tx('победителя — он ходит первым', 'the winner — they go first')} />
      {state.firstTurn ? (
        <div className="rounded-xl border border-white/10 bg-black/20 p-3">
          {state.firstTurnSource === 'random' && state.rolls['first-turn'] && (
            <Dice rolls={state.rolls['first-turn'].rolls} winner={state.rolls['first-turn'].winner} names={names} />
          )}
          <p className="mt-2 text-sm">
            {tx('Первым ходит', 'First turn:')} <span className="font-semibold text-accent">{names[state.firstTurn]}</span>
            <span className="text-fg-3"> · {state.firstTurnSource === 'random' ? tx('по броску', 'by roll-off') : tx('по договорённости', 'by agreement')}</span>
          </p>
          <div className={`mt-2 grid gap-1.5 ${dice === 'app' ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {dice === 'app' && <Button onClick={rollFirst}>{tx('Перебросить', 'Re-roll')}</Button>}
            {(['p1', 'p2'] as const).map((s) => (
              <Button key={s} disabled={state.firstTurn === s} onClick={() => setFirst(s)}>
                {names[s]}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2">
          {dice === 'app' ? (
            <Button variant="primary" onClick={rollFirst}>
              {tx('Бросить кубики — победитель ходит первым', 'Roll dice — the winner goes first')}
            </Button>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              {(['p1', 'p2'] as const).map((s) => (
                <Button key={s} variant="primary" onClick={() => setFirst(s)}>
                  {tx('Первым —', 'First:')} {names[s]}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      <Summary game={game} index={index} />

      {missing.length > 0 && <p className="text-xs text-warn">{tx('Не готово', 'Not ready')}: {missing.join(', ')}</p>}
      <Button variant="primary" className="h-12 w-full" disabled={!state.firstTurn || missing.length > 0} onClick={start}>
        {tx('Начать битву', 'Start the battle')}
      </Button>
    </div>
  );
}

/** Сводка подготовки: игроки, типы армий и основные миссии, роли, вторичные, раскладка. */
export function Summary({ game, index }: { game: GameHook; index: DataIndex }) {
  const state = game.state!;
  const { battlefield, missions } = game.data!;
  const dName = (id: string | null) => txName(battlefield.dispositions.find((d) => d.id === id)) ?? '—';
  const cName = (id: string | null) => missions.cards.find((c) => c.id === id)?.name ?? '—';
  const fName = (id?: string) => index.factions.find((f) => f.id === id)?.name ?? null;
  const layouts = battlefield.layouts.filter((l) => l.pair.join('|') === battlefield.layouts.find((x) => x.id === state.layoutId)?.pair.join('|')).sort((a, b) => a.variant - b.variant);
  const layoutIdx = layouts.findIndex((l) => l.id === state.layoutId);
  const dep = battlefield.deployments.find((d) => d.id === state.deploymentId);
  return (
    <div className="rounded-xl border border-white/10 bg-black/20 p-3 text-sm">
      <p className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">{tx('Сводка', 'Summary')}</p>
      {(['p1', 'p2'] as const).map((s) => {
        const p = state.players[s];
        const faction = fName(p.roster.factionId);
        return (
          <div key={s} className="mt-2 border-t border-white/10 pt-2 first:border-0 first:pt-0">
            <p className="flex items-center gap-2 font-semibold">
              <span className="min-w-0 flex-1">
                {p.name}
                <span className="font-normal text-fg-3"> · {p.role === 'attacker' ? tx('атакующий', 'Attacker') : p.role === 'defender' ? tx('защитник', 'Defender') : '—'}</span>
              </span>
              <RosterButton seat={s} />
            </p>
            <Row label={tx('Армия', 'Army')}>
              {p.roster.source !== 'none' && p.roster.name ? `${p.roster.name}${faction ? ` · ${faction}` : ''}` : (faction ?? tx('без ростера', 'no roster'))}
            </Row>
            <Row label={tx('Тип армии', 'Force Disposition')}>
              {dName(p.disposition)} →{' '}
              {state.primary[s] ? <CardLink id={state.primary[s]!} seat={s} name={cName(state.primary[s])} className="text-accent" /> : '—'}
            </Row>
            <Row label={tx('Вторичные', 'Secondary')}>
              {p.secondaryMode === 'fixed' ? (
                <>
                  {tx('фиксированные:', 'fixed:')}{' '}
                  {(p.fixed ?? []).map((id, i) => (
                    <span key={id}>
                      {i > 0 && ', '}
                      <CardLink id={id} seat={s} name={cName(id)} className="text-accent" />
                    </span>
                  ))}
                </>
              ) : p.secondaryMode === 'tactical' ? (
                tx('тактические', 'tactical')
              ) : (
                '—'
              )}
            </Row>
          </div>
        );
      })}
      <div className="mt-2 border-t border-white/10 pt-2">
        <Row label={tx('Раскладка', 'Layout')}>{layoutIdx >= 0 ? `${LETTERS[layoutIdx]} · ${txName(dep) ?? ''}` : '—'}</Row>
        <Row label={tx('Первый ход', 'First turn')}>{state.firstTurn ? state.players[state.firstTurn].name : '—'}</Row>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="mt-0.5 text-[13px] leading-snug">
      <span className="text-fg-3">{label}: </span>
      {children}
    </p>
  );
}
