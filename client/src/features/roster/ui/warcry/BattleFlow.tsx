import { useState } from 'react';
import { Button } from '../kit';
import { ChoiceField, GameLabel } from '../common/GameControls';
import type { WarcryAbility, WarcryFaction } from '../../warcry/types';
import {
  arrivals,
  canEscape,
  GROUP_LABEL,
  isPoints,
  measures,
  missions,
  moves,
  timings,
  mustResolve,
  nextMark,
  nextReserve,
  onBoard,
  outcome,
  remaining,
  responses,
  rival,
  roundReady,
  seats,
  tally,
  who,
  type WcState,
  type WcEventBody,
  type Seat,
  type Move,
  type WarcryGameData,
} from '../../warcrygame';

type Props = { s: WcState; data: WarcryGameData; me: Seat | null; send: (e: WcEventBody) => boolean; catalog: Map<string, WarcryAbility> };
type Side = Props & { seat: Seat };
const card = 'space-y-2 rounded-2xl border border-white/10 bg-app-elevated p-3 text-sm text-fg';
const hint = 'text-xs leading-relaxed text-fg-2';
const label = (s: WcState, seat: Seat, id: string) => {
  const p = s.players[seat];
  return p.fighters.indexOf(id) + 1 + '. ' + (p.fighterData[id]?.name ?? id);
};
const groups = ['dagger', 'shield', 'hammer'] as const;
const options = (s: WcState, p: Seat) =>
  s.players[p].fighters.filter((id) => onBoard(s, p, id)).map((id) => ({ value: id, label: label(s, p, id) }));
export function MissionHint({ id }: { id: string }) {
  const row = missions[id];
  return row ? (
    <div className="my-2 rounded-xl bg-accent/10 p-3 text-[13px] leading-relaxed">
      <p className="font-semibold text-accent">{row[0]}</p>
      {row[1]}
    </div>
  ) : null;
}
export function DeploymentFlow({ s, data, me, send }: Props) {
  const b = s.battle!,
    active = s.phase === 'reserve' ? nextReserve(s, data) : undefined;
  const isolate = s.victoryId === 'isolated' && !b.isolated;
  const def = rival(s.attacker);
  return (
    <section className={card + ' mb-3'}>
      <GameLabel>
        {s.round === 1 ? 'Расстановка' : 'Подкрепления'} · раунд {s.round}
      </GameLabel>
      <p className={hint}>Сверьте зону своего цвета с картой расстановки. Номер перед именем совпадает с порядком бойцов в варбанде.</p>
      {seats.map((seat) => {
        const rows = arrivals(s, data, seat);
        return (
          <div key={seat}>
            <p className="font-semibold">
              {who(seat)} · {s.players[seat].color === 'red' ? 'красные' : 'синие'}
            </p>
            {groups.map((g) =>
              [...new Set(rows.filter((x) => x.group === g).map((x) => x.round))].map((round) => {
                const list = rows.filter((x) => x.group === g && x.round === round),
                  f = list[0]!;
                return (
                  <div key={g + round} className="my-1 border-l-2 border-accent/40 pl-2">
                    <p className="text-[13px]">
                      {GROUP_LABEL[g]} ·{' '}
                      {f.waiting
                        ? f.due && active === seat
                          ? 'выставить сейчас'
                          : 'резерв · раунд ' + round
                        : round === s.round
                          ? 'на поле с этого раунда'
                          : 'на поле'}{' '}
                      ·{' '}
                      {s.twistId === 'warning-cry' && round === 1 && f.offboard ? 'край поля' : f.offboard ? 'линия на карте' : 'точка на карте'}
                    </p>
                    <p className={hint}>{list.map((x) => label(s, seat, x.id)).join(' · ')}</p>
                  </div>
                );
              }),
            )}
          </div>
        );
      })}
      {isolate && (
        <>
          <p>Атакующий выбирает одну группу защиты на поле.</p>
          {(!me || s.attacker === me) &&
            groups
              .filter((g) => arrivals(s, data, def).some((f) => f.group === g && !f.waiting))
              .map((group) => (
                <Button key={group} onClick={() => send({ type: 'isolate', seat: s.attacker, group })}>
                  {GROUP_LABEL[group]}
                </Button>
              ))}
        </>
      )}
      {active && (
        <div className="space-y-2 rounded-xl bg-black/25 p-3">
          <p>{who(active)} размещает подкрепления</p>
          <p className={hint}>
            {s.twistId === 'warning-cry' && s.round === 1
              ? 'На 6 выставьте в 3″ от края, дальше 5″ от выставленных в этой фазе.'
              : 'Разместите в пределах 3″ по горизонтали от точки или отмеченного участка края.'}{' '}
            {s.twistId === 'late-arrivals' ? 'На 1 боец задерживается на раунд.' : ''}
          </p>
          {(!me || me === active) &&
            arrivals(s, data, active)
              .filter((f) => f.due)
              .map((f) => (
                <div key={f.id}>
                  <p className="text-xs">
                    {GROUP_LABEL[f.group]} · {label(s, active, f.id)}
                  </p>
                  {(s.twistId === 'warning-cry' && s.round === 1) || s.twistId === 'late-arrivals' ? (
                    <div className="grid grid-cols-6 gap-1">
                      {[1, 2, 3, 4, 5, 6].map((die) => (
                        <Button key={die} onClick={() => send({ type: 'arrival', seat: active, fighterId: f.id, die })}>
                          {die}
                        </Button>
                      ))}
                    </div>
                  ) : (
                    <Button className="w-full" onClick={() => send({ type: 'arrival', seat: active, fighterId: f.id })}>
                      На поле
                    </Button>
                  )}
                </div>
              ))}
        </div>
      )}
    </section>
  );
}

function Loss({ s, seat, id, send }: Pick<Side, 's' | 'seat' | 'send'> & { id: string }) {
  const [confirm, setConfirm] = useState(false);
  const out = s.battle!.out[seat][id];
  if (out)
    return out.round === s.round ? (
      <Button className="w-full" onClick={() => send({ type: 'status', seat, fighterId: id, kind: 'restore' })}>
        Исправить отметку
      </Button>
    ) : null;
  if (!onBoard(s, seat, id)) return null;
  return confirm ? (
    <div className="space-y-1">
      <p>Отметить потерю · {label(s, seat, id)}?</p>
      <Button className="w-full text-danger" onClick={() => send({ type: 'status', seat, fighterId: id, kind: 'dead' })}>
        Подтвердить гибель
      </Button>
      <Button className="w-full" onClick={() => setConfirm(false)}>
        Отмена
      </Button>
    </div>
  ) : (
    <div className="grid gap-1">
      <Button className="w-full text-danger" onClick={() => setConfirm(true)}>
        Погиб
      </Button>
      {canEscape(s, seat) && <Button onClick={() => send({ type: 'status', seat, fighterId: id, kind: 'escaped' })}>Вышел по миссии</Button>}
    </div>
  );
}
function Action({ s, seat, send, catalog }: Side) {
  const p = s.players[seat],
    b = s.battle!,
    active = b.active,
    foe = rival(seat);
  const [selected, pick] = useState(''),
    [move, setMove] = useState<Move>('move'),
    [target, aim] = useState(''),
    [ability, setAbility] = useState(''),
    [die, setDie] = useState<number | null>(null);
  const available = options(s, seat).filter((f) => remaining(s, seat, f.value) > 0);
  const id = active?.id ?? (available.some((x) => x.value === selected) ? selected : '');
  const left = id ? remaining(s, seat, id) : 2,
    attack = move === 'melee' || move === 'missile';
  const abilities = p.fighterData[id]?.abilities.filter((a) => ['double', 'triple', 'quad'].includes(a.cost)) ?? [];
  const rank = abilities.find((a) => a.id === ability)?.cost;
  if (!available.length && !active)
    return (
      <Button className="w-full" onClick={() => send({ type: 'pass', seat })}>
        Пас
      </Button>
    );
  return (
    <div className="space-y-2">
      {active ? (
        <p className="text-accent">
          {label(s, seat, id)} · осталось действий {left}
        </p>
      ) : (
        <ChoiceField
          label="Активация"
          placeholder="Выберите бойца"
          inlineMax={0}
          value={id}
          onChange={(v) => {
            pick(v);
            setAbility('');
            setDie(null);
          }}
          options={available.map((f) => ({ ...f, sub: 'Действий · ' + remaining(s, seat, f.value) }))}
        />
      )}
      {id && (
        <>
          {left > 0 && (
            <>
              <ChoiceField
                label={'Действие · осталось ' + left}
                value={move}
                onChange={(v) => {
                  setMove(v);
                  aim('');
                }}
                inlineMax={0}
                options={(['move', 'melee', 'missile', 'retreat', 'wait'] as Move[]).map((v) => ({ value: v, label: moves[v] }))}
              />
              {attack && <ChoiceField label="Цель" value={target} onChange={aim} inlineMax={0} options={options(s, foe)} />}
              <p className={hint}>
                {attack
                  ? 'Объявите цель до бросков. Дождитесь решения соперника.'
                  : move === 'move'
                    ? 'Подтвердите после перемещения модели.'
                    : move === 'retreat'
                      ? 'Объявите до перемещения.'
                      : left === 2
                        ? 'Ход перейдёт сопернику. У бойца останется одно действие.'
                        : 'Расходует последнее действие.'}
              </p>
              <Button
                variant="primary"
                className="w-full"
                disabled={attack && !onBoard(s, foe, target)}
                onClick={() => send({ type: 'act', seat, fighterId: id, move, target: attack ? target : undefined })}
              >
                {attack ? 'Объявить атаку' : moves[move]}
              </Button>
            </>
          )}
          {abilities.length > 0 && !active?.ability && (
            <details className="space-y-2">
              <summary className="cursor-pointer py-2">Способность бойца</summary>
              <ChoiceField
                value={ability}
                onChange={(v) => {
                  setAbility(v);
                  setDie(null);
                }}
                inlineMax={0}
                options={abilities.map((a) => ({ value: a.id, label: catalog.get(a.id)?.name ?? a.id, sub: a.cost }))}
              />
              {ability && (
                <>
                  <p className={hint}>{catalog.get(ability)?.text}</p>
                  {!s.abilityDiceManual && (
                    <ChoiceField
                      value={die}
                      onChange={setDie}
                      placeholder="Выберите кубик"
                      inlineMax={0}
                      options={p.dice.flatMap((d, i) =>
                        d.used || d.rank < (rank === 'double' ? 2 : rank === 'triple' ? 3 : 4)
                          ? []
                          : [{ value: i, label: d.rank + ' × ' + d.value }],
                      )}
                    />
                  )}
                  <Button
                    disabled={!s.abilityDiceManual && die === null}
                    onClick={() => send({ type: 'act', seat, fighterId: id, move: 'ability', abilityId: ability, die: die ?? undefined })}
                  >
                    Использовать способность
                  </Button>
                </>
              )}
            </details>
          )}
          {!left && (
            <Button variant="primary" className="w-full" onClick={() => send({ type: 'act', seat, fighterId: id, move: 'end' })}>
              Завершить активацию
            </Button>
          )}
          <Loss key={id} s={s} seat={seat} id={id} send={send} />
        </>
      )}
    </div>
  );
}

function Response({ s, seat, catalog, send }: Side) {
  const w = s.battle!.pending!,
    list = responses(s),
    [chosen, pick] = useState(''),
    [ally, setAlly] = useState(''),
    [confirmed, setConfirm] = useState(false);
  const r = list.find((x) => x.id + '/' + x.code === chosen);
  const card = r ? catalog.get(r.code) : null;
  const helpers = options(s, seat).filter((f) => f.value !== r?.id && s.players[seat].fighterData[f.value]?.factionId === 'skaven');
  return (
    <div className="space-y-2">
      <p className="text-accent">
        {moves[w.move]} · {label(s, rival(seat), w.actor)}
        {w.target ? ' → ' + label(s, seat, w.target) : ''}
      </p>
      {w.timing != null && <p className="font-semibold">{timings[w.timing]}</p>}
      <ChoiceField
        label="Реакция"
        placeholder="Выберите бойца и реакцию"
        value={chosen}
        inlineMax={0}
        onChange={(v) => {
          pick(v);
          setAlly('');
          setConfirm(false);
        }}
        options={list.map((x) => ({ value: x.id + '/' + x.code, label: catalog.get(x.code)?.name ?? x.code, sub: label(s, seat, x.id) }))}
      />
      {r && card && (
        <>
          <p className={hint}>{card.text}</p>
          <p className="text-xs">{r.code === '43a7aafc' ? 'Без расхода действия' : 'Останется действий · ' + (remaining(s, seat, r.id) - 1)}</p>
          {r.code === '836d0e6d' && (
            <ChoiceField
              label="Другой скавен в 3″"
              value={ally}
              onChange={(v) => {
                setAlly(v);
                setConfirm(false);
              }}
              options={helpers}
              inlineMax={0}
            />
          )}
          <label className="flex items-center gap-2 py-2">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirm(e.target.checked)} />
            {r.code === '7095764c'
              ? 'Цель в укрытии, бросков ещё не было'
              : r.code === '68a583a2'
                ? 'Цель объявлена, бросков ещё не было'
                : r.code === 'fddbbcf5'
                  ? 'Враг виден в 1″ и ещё не отошёл'
                  : r.code === '836d0e6d'
                    ? 'Враг закончил движение, виден в 3″. Союзник в 3″.'
                    : 'Момент и условия карточки проверены на столе'}
          </label>
          <Button
            variant="primary"
            className="w-full"
            disabled={!confirmed || (r.code === '836d0e6d' && !helpers.some((h) => h.value === ally))}
            onClick={() =>
              send({ type: 'respond', seat, windowId: w.id, fighterId: r.id, abilityId: r.code, ally: ally || undefined, confirmed })
            }
          >
            Использовать реакцию
          </Button>
        </>
      )}
      <Button className="w-full" onClick={() => send({ type: 'respond', seat, windowId: w.id })}>
        Пропустить реакцию
      </Button>
    </div>
  );
}

function Measure({ s, seat, send }: Side) {
  const m = measures(s, seat),
    [value, setValue] = useState('');
  if (!m) return null;
  const n = Number(value);
  return (
    <div className="space-y-2">
      <label className={hint}>
        {m.label} · {m.min}…{m.max}
        <input
          type="number"
          step={1}
          min={m.min}
          max={m.max}
          className="mt-1 h-11 w-full rounded-lg bg-black/30 px-3 text-base text-fg"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <Button
        className="w-full"
        disabled={!value || !Number.isInteger(n) || n < m.min || n > m.max}
        onClick={() => send({ type: 'measure', seat, count: n })}
      >
        Подтвердить показатель
      </Button>
    </div>
  );
}
function RosterStatus({ s, seat, send }: Side) {
  const [id, pick] = useState('');
  const b = s.battle!;
  const fighters = s.players[seat].fighters.filter((v) => !s.players[seat].reserves.includes(v) && b.out[seat][v]?.kind !== 'excluded');
  return (
    <details className="space-y-2">
      <summary className="cursor-pointer py-2 text-sm">Потери и исправления</summary>
      <ChoiceField
        label="Боец"
        inlineMax={0}
        value={id}
        onChange={pick}
        options={fighters.map((v) => ({ value: v, label: label(s, seat, v), sub: b.out[seat][v] ? 'Вне поля' : 'На поле' }))}
      />
      {id && <Loss s={s} seat={seat} send={send} key={id + String(b.out[seat][id]?.kind)} id={id} />}
      <p className={hint}>Исправление доступно до конца раунда. Действия бойца сохраняются.</p>
    </details>
  );
}

export function BattleFlow(props: Props & { factions: ReadonlyMap<string, WarcryFaction> }) {
  const { s, me, send, catalog } = props,
    b = s.battle!,
    live = s.stage === 'battle' && s.phase === 'combat';
  const mark = nextMark(s),
    seat = mark ?? b.pending?.seat ?? s.turn;
  const result = live ? outcome(s) : null;
  const last = s.endRound === s.round,
    wrap = s.passes === 2;
  const stop = mustResolve(s);
  const order = seat ? [seat, rival(seat)] : seats;
  return (
    <div className="space-y-3">
      {order.map((p) => {
        const own = !me || me === p,
          side = { ...props, seat: p };
        const out = b.out[p];
        const faction = s.players[p].fighterData[s.players[p].fighters[0]!]!.factionId;
        return (
          <article className={card} key={p}>
            <div className="flex flex-wrap justify-between gap-1">
              <span className="font-semibold">
                {who(p)} · {props.factions.get(faction)?.name ?? faction}
              </span>
              <span className={hint}>{options(s, p).length} на поле</span>
            </div>
            {live && !wrap && !stop && p === seat && (
              <>
                <GameLabel>{mark ? 'Отмеченный боец' : b.pending ? 'Ответ соперника' : 'Ход игрока'}</GameLabel>
                {!own ? (
                  <p role="status" className={hint}>
                    {b.pending ? 'Соперник решает, использовать ли реакцию.' : 'Соперник выбирает действие.'}
                  </p>
                ) : mark ? (
                  <ChoiceField
                    value=""
                    placeholder="Отметить бойца"
                    inlineMax={0}
                    onChange={(fighterId) => send({ type: 'mark', seat: p, fighterId })}
                    options={options(s, p)}
                  />
                ) : b.pending ? (
                  <Response key={b.pending.id} {...side} />
                ) : (
                  <Action
                    key={s.round + '-' + s.activationSerial + '-' + (b.active?.id ?? '') + '-' + (b.active ? remaining(s, p, b.active.id) : '')}
                    {...side}
                  />
                )}
              </>
            )}
            {b.marked[p] && <p className={hint}>Отмечен · {label(s, p, b.marked[p]!)}</p>}
            {s.victoryId === 'reaper' && <p className={hint}>Стоимость выведенных врагов за раунд · {tally(s, p)}</p>}
            {live && wrap && measures(s, p) && (
              <>
                <p className={hint}>Подтверждено · {b.inputs[p] ?? 'ожидается'}</p>
                {own && <Measure {...side} />}
              </>
            )}
            {Object.entries(out)
              .filter(([, x]) => x.kind !== 'excluded')
              .map(([id, x]) => (
                <p className={hint} key={id}>
                  {label(s, p, id)} · {x.kind === 'dead' ? 'погиб' : 'вышел по миссии'} · раунд {x.round}
                </p>
              ))}
            {live && own && !mark && <RosterStatus {...side} />}
          </article>
        );
      })}
      {live && result && (
        <div className={card}>
          <p>{result.reason}</p>
          <p className={hint}>Сверьте итог на столе и подтвердите завершение игры.</p>
          {result.choices.map((winner) => (
            <Button key={winner} className="w-full" onClick={() => send({ type: 'resolve', seat: me ?? s.initiative, winner })}>
              {winner === 'draw' ? 'Ничья' : 'Победил · ' + who(winner)}
            </Button>
          ))}
        </div>
      )}
      {live && wrap && !stop && (
        <Button variant="primary" className="w-full" disabled={!roundReady(s)} onClick={() => send({ type: 'end-round' })}>
          {last ? 'Подвести итог битвы' : 'Завершить раунд ' + s.round}
        </Button>
      )}
      {b.history.length > 0 && (
        <details className={card}>
          <summary>Журнал · {b.history.length} записей</summary>
          {[...b.history].reverse().map((entry, i) => (
            <div key={i} className={hint}>
              Раунд {entry.round} · {who(entry.seat)} ·{' '}
              {entry.text.replace(/(реакция |Способность )([a-z0-9]+)/, (_, prefix, id) => prefix + (catalog.get(id)?.name ?? id))}
            </div>
          ))}
        </details>
      )}
      {s.stage === 'finished' && !isPoints(s) && <p className={hint}>Победитель определён по условию карты без начисления VP.</p>}
    </div>
  );
}
