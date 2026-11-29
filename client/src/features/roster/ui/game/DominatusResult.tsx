import { agendasActive, type Seat } from '../../game';
import { AGENDA_ACHIEVED_VP, dominatusRewards } from '../../dominatus/rewards';
import { haptic } from '../../telegram';
import { Segmented } from '../kit';
import { ActAs } from './ActAs';
import { RecordBattle } from './DominatusCampaign';
import type { GameHook } from './useGame';
import { tx } from '../common/i18n';

const SEATS: Seat[] = ['p1', 'p2'];
const KIND_RU = { honour: 'Battle Honour', skill: 'Battle Skill', 'path-to-conquest': 'Path to Conquest' } as const;

/**
 * Итог битвы Dominatus (DM1): Agenda Achieved (отмечает игрок; подсказка — 35+ ПО по Agenda), какие карты тянуть
 * за итог битвы (с Agenda Achieved — на одну больше, оставить одну) и напоминание о локации. Карты физические.
 */
export function DominatusResult({ game }: { game: GameHook }) {
  const state = game.state!;
  const { catalog, dominatus } = game.data!;
  const rewards = dominatusRewards(state, catalog);
  const d = state.dominatus!;
  if (!rewards || !dominatus) return null;
  const location = dominatus.locations.find((l) => l.id === d.locationId);
  const agendaName = (id: string | null) => dominatus.cards.find((c) => c.id === id);
  const active = agendasActive(state);
  return (
    <div className="space-y-2 rounded-2xl border border-accent/30 bg-accent/[0.06] p-3">
      <p className="text-[12px] font-semibold uppercase tracking-wider text-accent">Dominatus · {tx('фаза', 'phase')} {d.phase}</p>
      {SEATS.map((s) => {
        const r = rewards[s];
        const agenda = agendaName(r.agenda);
        return (
          <div key={s} className="rounded-xl border border-white/10 bg-black/20 p-3 text-sm">
            <p className="font-semibold">
              {state.players[s].name} · {r.outcome === 'win' ? tx('победа', 'win') : r.outcome === 'loss' ? tx('поражение', 'loss') : tx('ничья', 'draw')}
            </p>
            {active && agenda && (
              <ActAs game={game} seat={s}>
                <div className="mt-2 space-y-1.5">
                  <p className="text-fg-2">
                    Agenda «{agenda.name}»: {r.primaryVp} {tx('ПО', 'VP')}
                    {r.suggestedAchieved ? ` — ${AGENDA_ACHIEVED_VP}+, ${tx('Agenda Achieved заработана', 'Agenda Achieved earned')}` : ''}
                  </p>
                  <p className="text-[12px] text-fg-3">{tx('Или условие карты', 'Or the card condition')}: {agenda.achieved.slice(1).join(' / ') || '—'}</p>
                  {agenda.achievedExtra && <p className="text-[12px] text-fg-3">{tx('Вторая карта', 'Second card')}: {agenda.achievedExtra.join(' / ')}</p>}
                  <Segmented
                    value={r.achieved === null ? null : (String(r.achieved) as '0' | '1' | '2')}
                    options={[
                      { value: '0', label: tx('Нет', 'No') },
                      { value: '1', label: tx('1 карта', '1 card') },
                      ...(agenda.achievedExtra ? [{ value: '2' as const, label: tx('2 карты', '2 cards') }] : []),
                    ]}
                    onChange={(v) => game.dispatch({ type: 'dom-achieved', target: s, cards: Number(v) as 0 | 1 | 2 }) && haptic.select()}
                  />
                </div>
              </ActAs>
            )}
            <p className="mt-2">
              {r.reward ? (
                <>
                  {tx('Тянуть', 'Draw')}: <b>{r.reward.kind === 'path-to-conquest' ? KIND_RU[r.reward.kind] : `${KIND_RU[r.reward.kind]}${r.reward.kind === 'honour' ? ` (${tx('фаза', 'phase')} ${r.reward.phase})` : ''}`}</b>
                  {r.reward.draw > 1 ? tx(` — ${r.reward.draw} карты, оставить одну (Agenda Achieved)`, ` — ${r.reward.draw} cards, keep one (Agenda Achieved)`) : ''}
                </>
              ) : (
                <span className="text-fg-3">{tx('Карт за итог битвы нет.', 'No cards for the battle result.')}</span>
              )}
            </p>
          </div>
        );
      })}
      <p className="text-[12px] leading-snug text-fg-3">
        {tx(
          `Карты Agenda Achieved — держать не больше 3. Контроль локации${location ? ` «${location.name}» (бонус ${location.bonus})` : ''}, Ascendancy и Relics — в конце фазы кампании.`,
          `Agenda Achieved cards — hold no more than 3. Location control${location ? ` “${location.name}” (bonus ${location.bonus})` : ''}, Ascendancy and Relics — at the end of the campaign phase.`,
        )}
      </p>
      <RecordBattle game={game} />
    </div>
  );
}
