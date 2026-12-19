import { useState } from 'react';
import { Rich } from '@/components/tutorial/Rich';
import { tutorialOf, type TutorialGame } from '@/components/tutorial/content';
import { Sheet, Button } from '../kit';

type Force = { name?: string; points?: number; detachments?: string[] };
type Player = { name?: string; roster?: Force; rosterId?: string; startingOperatives?: number; fighterData?: Record<string, { name?: string }> };
type Props = {
  system: TutorialGame['id'];
  round: number;
  players: Record<'p1' | 'p2', Player>;
  rosters?: { id: string; name: string }[];
};

/** Only public information from the active game. Never expose a player's secret cards. */
export function TableGuide({ system, round, players, rosters }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pins, setPins] = useState<string[]>([]);
  const game = tutorialOf(system)!;
  const visible = game.steps.filter(step => [step.title, ...step.points, step.note].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b) => Number(pins.includes(b.diagram)) - Number(pins.includes(a.diagram)));
  return <>
    <Button className="mb-3 min-h-11 w-full" variant="ghost" onClick={() => setOpen(true)}>
      На столе · Составы и памятка
    </Button>
    <Sheet title={'На столе · Раунд ' + round} open={open} onClose={() => setOpen(false)} tall>
      <div className="mb-4 space-y-3">
        {(['p1','p2'] as const).map((seat, i) => {
          const player = players[seat];
          const force = player.roster;
          const name = force?.name ?? rosters?.find(r => r.id === player.rosterId)?.name;
          const fighters = Object.values(player.fighterData ?? {}).map(f => f.name).filter(Boolean);
          return <div key={seat} className="break-words rounded-[18px] border border-white/10 bg-app-elevated p-3">
            <p className="text-xs font-semibold uppercase text-accent">{player.name || 'Игрок ' + (i + 1)}</p>
            <p className="mt-1 font-semibold">{name ?? (fighters.length ? 'Отряд' : 'Состав не указан')}{force?.points != null && ' · ' + force.points + ' очк.'}</p>
            <p className="text-sm text-fg-2">{force?.detachments?.join(' · ') || fighters.join(' · ') ||
              (player.startingOperatives ? 'Оперативников в начале · ' + player.startingOperatives : '')}</p>
          </div>;
        })}
        <input aria-label="Найти в памятке" placeholder="Найти в памятке" value={query} onChange={e => setQuery(e.target.value)}
          className="min-h-11 w-full rounded-[14px] bg-white/5 px-3 text-fg" />
        {visible.map(step => <details key={step.diagram} className="rounded-2xl border border-white/10 bg-app-elevated px-3">
          <summary className="min-h-11 cursor-pointer py-3 text-[15px] font-semibold">{pins.includes(step.diagram) ? '★ ' : ''}{step.title}</summary>
          {step.points.map((line,i) => <p key={i} className="mb-2 text-sm text-fg-2"><Rich text={line} /></p>)}
          {step.note && <p className="text-sm text-warn"><Rich text={step.note} /></p>}
          <button type="button" aria-pressed={pins.includes(step.diagram)} className="min-h-11 text-sm font-semibold text-accent" onClick={() => setPins(prev => prev.includes(step.diagram) ? prev.filter(id => id !== step.diagram) : [...prev,step.diagram])}>
            {pins.includes(step.diagram) ? 'Открепить' : 'Закрепить вверху'}
          </button>
          <p className="mb-3 text-xs text-fg-3">Закреплённые подсказки идут первыми, пока открыт экран партии.</p>
        </details>)}
        {!visible.length && <p className="text-sm text-fg-2">Совпадений нет</p>}
        <p className="text-xs text-fg-3">{game.source}</p>
      </div>
    </Sheet>
  </>;
}
