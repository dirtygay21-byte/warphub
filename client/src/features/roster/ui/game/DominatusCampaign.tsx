import { useEffect, useMemo, useState } from 'react';
import { agendasActive, battleResult, type Seat } from '../../game';
import { ALLIANCE_RU, claimCampaignCard, deckFor, getDominatusGitExport, hasCampaign, KIND_RU, recordCampaignBattle, retryDominatusBattle, saveDominatusBattleToGit, uploadDominatusBattle, useCampaign, type CampaignCard, type CampaignView, type DominatusGitFile } from '../../dominatus/api';
import type { AllianceId, CampaignPhase } from '../../dominatus/types';
import { haptic, pushOverlay } from '../../telegram';
import { Button, IconButton, Tag } from '../kit';
import { useMySeat } from './cardViewer';
import type { GameHook } from './useGame';
import { tx } from '../common/i18n';

const SEATS: Seat[] = ['p1', 'p2'];
const ALLIANCES: AllianceId[] = ['liberators', 'oppressors', 'raiders'];
const SELECT = 'h-11 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 text-sm font-semibold text-white outline-none focus:border-accent';
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(tx('ru-RU', 'en-GB'), { day: 'numeric', month: 'short' });

/**
 * Кампания Dominatus (DM2): фазы и локации, счёт альянсов, мои карты (награды ждут выбора: «тяните N, оставьте одну» —
 * отметьте, какую оставили), битвы. Кампанию ведёт Warmaster в админ-панели.
 */
export function DominatusCampaign({ onClose }: { onClose: () => void }) {
  useEffect(() => pushOverlay(onClose), [onClose]);
  const { view, error, reload, loading } = useCampaign();
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2">
        <IconButton icon="back" label={tx('Назад', 'Back')} onClick={onClose} className="size-8" />
        <p className="font-display min-w-0 flex-1 text-xl font-semibold uppercase">{tx('Кампания Dominatus', 'Dominatus campaign')}</p>
      </div>
      {loading && <div className="mx-auto mt-10 size-8 animate-spin rounded-full border-2 border-white/15 border-t-accent" />}
      {error && <p className="py-6 text-center text-sm text-fg-3">{error}</p>}
      {view && !hasCampaign(view) && <p className="py-6 text-center text-sm text-fg-3">{tx('Активной кампании нет. Кампанию создаёт Warmaster (администратор клуба).', 'No active campaign. The Warmaster (club admin) creates the campaign.')}</p>}
      {hasCampaign(view) && <CampaignBody view={view} reload={reload} />}
    </section>
  );
}

function CampaignBody({ view, reload }: { view: CampaignView; reload: () => Promise<unknown> }) {
  const open = view.phases.find((p) => p.status === 'open');
  return (
    <>
      <div className="rounded-2xl border border-accent/30 bg-accent/[0.06] p-3">
        <p className="font-display text-lg font-semibold uppercase leading-tight">{view.campaign.name}</p>
        <p className="mt-0.5 text-sm text-fg-2">
          {open ? `${tx('Фаза', 'Phase')} ${open.phase} · ${open.location?.name ?? '—'}${open.location ? ` (${tx('бонус', 'bonus')} ${open.location.bonus})` : ''}` : tx('Фаза не начата — ждём Warmaster', 'Phase not started — waiting for the Warmaster')}
        </p>
        {view.me ? (
          <p className="mt-1 text-[12px] text-fg-3">{tx('Ваш альянс', 'Your alliance')}: {ALLIANCE_RU[view.me.alliance]}</p>
        ) : (
          <p className="mt-1 text-[12px] text-warn">{tx('Вы не в кампании — попросите Warmaster добавить вас.', 'You are not in the campaign — ask the Warmaster to add you.')}</p>
        )}
      </div>

      <Standings view={view} />
      {view.me && <MyCards view={view} reload={reload} />}
      <Phases view={view} />
      <Battles view={view} />
    </>
  );
}

function Standings({ view }: { view: CampaignView }) {
  const rows = ALLIANCES.filter((a) => view.players.some((p) => p.alliance === a));
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <p className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-fg-3">{tx('Альянсы', 'Alliances')}</p>
      <table className="w-full text-sm">
        <thead className="text-[11px] text-fg-3">
          <tr>
            <th className="text-left font-normal" />
            <th className="font-normal">NP</th>
            <th className="font-normal">{tx('Битвы', 'Battles')}</th>
            <th className="font-normal">{tx('Победы', 'Wins')}</th>
            <th className="font-normal">Honour</th>
            <th className="font-normal">Agenda</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => {
            const s = view.standings[a];
            return (
              <tr key={a} className="text-center">
                <td className="py-1 text-left font-semibold">{ALLIANCE_RU[a]}</td>
                <td className="font-semibold text-accent">{s.narrative}</td>
                <td>{s.battles}</td>
                <td>{s.wins}</td>
                <td>
                  {s.honours}
                  {view.currentPhase ? <span className="text-fg-3"> ({s.phaseHonours})</span> : null}
                </td>
                <td>{s.agendas}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] leading-snug text-fg-3">
        {tx(
          'NP — Narrative Points. Honour — Battle Honour за кампанию (в скобках — за текущую фазу: по ним контроль локации). Agenda — карты Agenda Achieved на руках (по ним Ascendancy; сбрасываются в конце фазы).',
          'NP — Narrative Points. Honour — Battle Honours for the campaign (in brackets — for the current phase: they decide location control). Agenda — Agenda Achieved cards held (they decide Ascendancy; discarded at the end of the phase).',
        )}
      </p>
    </div>
  );
}

function MyCards({ view, reload }: { view: CampaignView; reload: () => Promise<unknown> }) {
  const me = view.me!;
  const pending = me.cards.filter((c) => c.pending);
  const kept = me.cards.filter((c) => !c.pending && c.kind !== 'agenda');
  const agendas = me.cards.filter((c) => c.kind === 'agenda').length;
  return (
    <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <p className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">{tx('Мои карты', 'My cards')}</p>
      {pending.map((c) => (
        <ClaimRow key={c.id} view={view} card={c} reload={reload} />
      ))}
      {kept.length ? (
        <ul className="space-y-1 text-sm">
          {kept.map((c) => (
            <li key={c.id} className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">{c.name}</span>
              <span className="text-[12px] text-fg-3">
                {KIND_RU[c.kind]}
                {c.kind === 'honour' ? ` · ${tx('фаза', 'phase')} ${c.phase}` : ''}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        !pending.length && <p className="text-sm text-fg-3">{tx('Карт пока нет.', 'No cards yet.')}</p>
      )}
      <p className="text-[12px] text-fg-3">{tx('Agenda Achieved на руках', 'Agenda Achieved held')}: {agendas} {tx('из', 'of')} 3</p>
    </div>
  );
}

/** Награда ждёт выбора: игрок тянет карты из физической колоды и отмечает, какую оставил. */
function ClaimRow({ view, card, reload }: { view: CampaignView; card: CampaignCard; reload: () => Promise<unknown> }) {
  const me = view.me!;
  const owned = new Set(me.cards.map((c) => c.name).filter(Boolean));
  const deck = deckFor(view, card, me.alliance).filter((n) => !owned.has(n));
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!deck.length)
    return (
      <p className="rounded-xl border border-white/10 p-2.5 text-sm text-fg-3">
        {KIND_RU[card.kind]}: {tx('все карты колоды уже у вас — выбрать нечего. Скажите Warmaster.', 'you already have every card in the deck — nothing to choose. Tell the Warmaster.')}
      </p>
    );
  const save = async () => {
    setBusy(true);
    const r = await claimCampaignCard(card.id, name);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    haptic.ok();
    await reload();
  };
  return (
    <div className="space-y-1.5 rounded-xl border border-accent/30 bg-accent/[0.05] p-2.5">
      <p className="text-sm">
        <Tag tone="accent">{tx('ждёт выбора', 'awaiting choice')}</Tag> <b>{KIND_RU[card.kind]}</b>
        {card.kind === 'honour' ? ` (${tx('фаза', 'phase')} ${card.phase})` : ''} —{' '}
        {card.draw > 1 ? tx(`тяните ${card.draw} карты, оставьте одну`, `draw ${card.draw} cards, keep one`) : tx('тяните 1 карту', 'draw 1 card')}
        {card.source === 'relic' ? tx(' (конец фазы, по Agenda Achieved)', ' (end of phase, by Agenda Achieved)') : ''}
      </p>
      <select value={name} onChange={(e) => setName(e.target.value)} className={SELECT} aria-label={tx('Какую карту оставили', 'Which card was kept')}>
        <option value="">{tx('Какую карту оставили…', 'Which card was kept…')}</option>
        {deck.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      {error && <p className="text-xs text-warn">{error}</p>}
      <Button className="w-full" disabled={!name || busy} onClick={() => void save()}>
        {tx('Оставить карту', 'Keep card')}
      </Button>
    </div>
  );
}

function Phases({ view }: { view: CampaignView }) {
  if (!view.phases.length) return null;
  return (
    <div className="space-y-1.5 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <p className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">{tx('Фазы', 'Phases')}</p>
      {view.phases.map((p) => (
        <div key={p.phase} className="text-sm">
          <p>
            <b>{tx('Фаза', 'Phase')} {p.phase}</b> · {p.location?.name ?? '—'}
            {p.locationRoll ? <span className="text-fg-3"> · D6 {p.locationRoll}</span> : null}
            {p.status === 'open' && (
              <>
                {' '}
                <Tag tone="accent">{tx('идёт', 'in progress')}</Tag>
              </>
            )}
          </p>
          {p.status === 'resolved' && (
            <p className="text-[12px] text-fg-3">
              {tx('Контроль', 'Control')}: {p.controller ? ALLIANCE_RU[p.controller] : tx('никто', 'none')} · Ascendancy: {p.ascendant.length ? p.ascendant.map((a) => ALLIANCE_RU[a]).join(', ') : tx('никто', 'none')}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

function Battles({ view }: { view: CampaignView }) {
  if (!view.battles.length) return null;
  return (
    <div className="space-y-1.5 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <p className="text-[12px] font-semibold uppercase tracking-wider text-fg-3">{tx('Битвы', 'Battles')}</p>
      {view.battles.map((b) => (
        <div key={b.id} className="flex items-baseline justify-between gap-2 text-sm">
          <span className="min-w-0">
            <span className={b.result === 'p1' ? 'font-semibold' : ''}>{b.player1}</span> {b.vp1} : {b.vp2}{' '}
            <span className={b.result === 'p2' ? 'font-semibold' : ''}>{b.player2}</span>
          </span>
          <span className="shrink-0 text-[12px] text-fg-3">
            {tx('ф.', 'Ph.')}{b.phase} · {fmtDate(b.playedAt)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Явная загрузка уже записанной битвы на публичный сайт Dominatus; статус синхронизируется по gameKey. */
function ExportBattle({ battle, reload }: { battle: CampaignView['battles'][number]; reload: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const status = battle.exportStatus;
  const pending = status === 'pending' || status === 'sending';
  const applied = status === 'applied';
  const failed = status === 'retry' || status === 'dead';

  const submit = async () => {
    setBusy(true);
    setError(null);
    const response = failed ? await retryDominatusBattle(battle.gameKey) : await uploadDominatusBattle(battle.gameKey);
    setBusy(false);
    if (!response.ok) return setError(response.error);
    haptic.ok();
    await reload();
  };

  return (
    <div className="space-y-2 rounded-xl border border-accent/25 bg-accent/[0.04] p-3 text-sm">
      {applied ? (
        <p className="text-accent">
          {tx('Загружено на Dominatus', 'Uploaded to Dominatus')}{battle.exportBattleId ? (
            <>
              {' '}
              · <a className="underline underline-offset-2" href={`https://warp-dominatus.ru/battles/${battle.exportBattleId}`} target="_blank" rel="noreferrer">{tx('открыть битву', 'open battle')}</a>
            </>
          ) : null}
        </p>
      ) : pending ? (
        <p className="text-fg-3">{tx('Загружаем битву на Dominatus…', 'Uploading the battle to Dominatus…')}</p>
      ) : failed ? (
        <p className="text-warn">{tx('Не удалось загрузить на Dominatus', 'Could not upload to Dominatus')}{battle.exportError ? `: ${battle.exportError}` : '.'}</p>
      ) : (
        <p className="text-fg-3">{tx('Битва записана в кампанию. Можно отправить её на публичный сайт.', 'The battle is recorded in the campaign. You can send it to the public site.')}</p>
      )}
      {error && <p className="text-xs text-warn">{error}</p>}
      <Button variant="primary" className="w-full" disabled={busy || pending} onClick={() => void submit()}>
        {applied ? tx('Обновить на Dominatus', 'Update on Dominatus') : failed ? tx('Повторить загрузку', 'Retry upload') : tx('Загрузить на Dominatus', 'Upload to Dominatus')}
      </Button>
    </div>
  );
}

/** Сохранение полного JSON битвы в отдельную ветку GitHub с историей изменений файла. */
function GitExportBattle({ battle, reload }: { battle: CampaignView['battles'][number]; reload: () => Promise<unknown> }) {
  const [file, setFile] = useState<DominatusGitFile | { path: null; sha: null; htmlUrl: null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void getDominatusGitExport(battle.gameKey).then((result) => {
      if (alive && result.ok && result.data) setFile(result.data);
    });
    return () => {
      alive = false;
    };
  }, [battle.gameKey]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const result = await saveDominatusBattleToGit(battle.gameKey);
    setBusy(false);
    if (!result.ok) return setError(result.error);
    setFile(result.data);
    haptic.ok();
    await reload();
  };

  return (
    <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm">
      {file?.path ? (
        <p className="text-accent">
          {tx('Сохранено в GitHub', 'Saved to GitHub')} · <a className="underline underline-offset-2" href={file.htmlUrl} target="_blank" rel="noreferrer">{tx('открыть JSON', 'open JSON')}</a>
        </p>
      ) : (
        <p className="text-fg-3">{tx('Можно сохранить полный JSON битвы в отдельную ветку GitHub.', 'You can save the full battle JSON to a separate GitHub branch.')}</p>
      )}
      {error && <p className="text-xs text-warn">{error}</p>}
      <Button className="w-full" disabled={busy} onClick={() => void submit()}>
        {file?.path ? tx('Обновить в GitHub', 'Update on GitHub') : tx('Сохранить в GitHub', 'Save to GitHub')}
      </Button>
    </div>
  );
}

// ---------- «Начать игру»: подстановка из кампании и запись битвы ----------

/** Шаг «Кампания»: фаза и локация открытой фазы кампании (одной кнопкой). */
export function CampaignFill({ game, onPhase }: { game: GameHook; onPhase: (p: CampaignPhase) => void }) {
  const { view } = useCampaign();
  const d = game.state!.dominatus!;
  if (!hasCampaign(view) || !view.currentPhase) return null;
  const open = view.phases.find((p) => p.phase === view.currentPhase);
  if (!open?.location) return null;
  const same = d.phase === open.phase && d.locationId === open.location.id;
  return (
    <div className="rounded-xl border border-accent/30 bg-accent/[0.06] p-3 text-sm">
      <p>
        {tx('Кампания', 'Campaign')} «{view.campaign.name}»: {tx('фаза', 'phase')} {open.phase}, <b>{open.location.name}</b>
        {view.me ? ` · ${tx('ваш альянс', 'your alliance')} ${ALLIANCE_RU[view.me.alliance]}` : ''}
      </p>
      {!same && (
        <Button
          className="mt-2 w-full"
          onClick={() => {
            onPhase(open.phase as CampaignPhase);
            if (game.dispatch({ type: 'dom-location-set', phase: open.phase as CampaignPhase, locationId: open.location!.id, source: 'manual' })) haptic.ok();
          }}
        >
          {tx('Взять из кампании', 'Take from campaign')}
        </Button>
      )}
    </div>
  );
}

/**
 * Итог битвы: «Записать битву в кампанию» — участник кампании выбирает, кто из игроков кампании сидел на каждом месте;
 * ПО, итог, Agenda и Agenda Achieved берутся из игры. Повторная запись той же игры обновляет битву (пока карты не выбраны).
 */
export function RecordBattle({ game }: { game: GameHook }) {
  const { view, reload } = useCampaign();
  const state = game.state!;
  const d = state.dominatus!;
  const mySeat = useMySeat();
  const result = battleResult(state, game.data!.catalog);
  const active = agendasActive(state);
  // выбор игрока на месте; не выбрано — значение по умолчанию (defaults)
  const [picked, setPicked] = useState<Partial<Record<Seat, number | null>>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const campaign = hasCampaign(view) ? view : null;
  // по умолчанию: имя игрока совпадает с именем в кампании; иначе я — на своём месте (два телефона) или на месте моего альянса
  const defaults = useMemo(() => {
    const out: Record<Seat, number | null> = { p1: null, p2: null };
    if (!campaign) return out;
    for (const s of SEATS) {
      const byName = campaign.players.filter((p) => p.name.toLowerCase() === state.players[s].name.trim().toLowerCase());
      if (byName.length === 1) out[s] = byName[0]!.id;
    }
    const me = campaign.me;
    if (me && !SEATS.some((s) => out[s] === me.playerId)) {
      const seat = mySeat ?? SEATS.find((s) => d.players[s].alliance === me.alliance && out[s] === null) ?? null;
      if (seat && out[seat] === null) out[seat] = me.playerId;
    }
    return out;
  }, [campaign, state.players, d.players, mySeat]);
  const seats: Record<Seat, number | null> = { p1: 'p1' in picked ? (picked.p1 ?? null) : defaults.p1, p2: 'p2' in picked ? (picked.p2 ?? null) : defaults.p2 };

  if (!campaign || !result || !d.phase) return null;
  if (!campaign.me) return <p className="text-[12px] text-fg-3">{tx(`Кампания «${campaign.campaign.name}»: вы не в кампании — записать битву может только участник.`, `Campaign “${campaign.campaign.name}”: you are not in the campaign — only a participant can record the battle.`)}</p>;
  if (campaign.currentPhase !== d.phase)
    return (
      <p className="text-[12px] text-fg-3">
        {tx(
          `Кампания «${campaign.campaign.name}»: ${campaign.currentPhase ? `идёт фаза ${campaign.currentPhase}` : 'фаза не начата'} — битву фазы ${d.phase} не записать.`,
          `Campaign “${campaign.campaign.name}”: ${campaign.currentPhase ? `phase ${campaign.currentPhase} is in progress` : 'phase not started'} — a phase ${d.phase} battle cannot be recorded.`,
        )}
      </p>
    );

  const player = (id: number | null) => campaign.players.find((p) => p.id === id) ?? null;
  const recorded = campaign.battles.find((b) => b.gameKey === state.id) ?? null;
  // предел Agenda Achieved (3 на руках): видно только свои карты
  const mine = SEATS.find((s) => seats[s] === campaign.me!.playerId) ?? null;
  const held = campaign.me.cards.filter((c) => c.kind === 'agenda').length;
  const gaining = mine && active && !recorded ? d.players[mine].achieved ?? 0 : 0;
  const overLimit = gaining > 0 && held + gaining > 3 ? held + gaining - 3 : 0;
  const p1 = player(seats.p1);
  const p2 = player(seats.p2);
  const achievedMissing = active && SEATS.some((s) => d.players[s].achieved === null);
  const problem = !p1 || !p2
    ? tx('Выберите игроков кампании', 'Choose campaign players')
    : p1.id === p2.id
      ? tx('Игроки должны быть разными', 'Players must be different')
      : p1.alliance === p2.alliance
        ? tx('Игроки должны быть из разных альянсов', 'Players must be from different alliances')
        : ![p1.id, p2.id].includes(campaign.me.playerId)
          ? tx('Записать битву может только её участник', 'Only a participant can record the battle')
          : achievedMissing
            ? tx('Отметьте Agenda Achieved у обоих игроков', 'Mark Agenda Achieved for both players')
            : null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const r = await recordCampaignBattle({
      gameKey: state.id,
      player1Id: p1!.id,
      player2Id: p2!.id,
      vp1: result.totals.p1,
      vp2: result.totals.p2,
      result: result.winner ?? 'draw',
      agenda1: active ? d.players.p1.agenda : null,
      agenda2: active ? d.players.p2.agenda : null,
      achieved1: active ? d.players.p1.achieved ?? 0 : 0,
      achieved2: active ? d.players.p2.achieved ?? 0 : 0,
      details: {
        mode: 'dominatus',
        phase: d.phase,
        locationId: d.locationId,
        names: { p1: state.players.p1.name, p2: state.players.p2.name },
        alliances: { p1: d.players.p1.alliance, p2: d.players.p2.alliance },
        upgrades: { p1: d.players.p1.upgrades, p2: d.players.p2.upgrades },
        by: result.by,
      },
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    haptic.ok();
    const lost = r.data.agendaLimitReached.length
      ? tx(` Предел Agenda Achieved (3): лишние карты не добавлены — ${r.data.agendaLimitReached.join(', ')}.`, ` Agenda Achieved limit (3): extra cards not added — ${r.data.agendaLimitReached.join(', ')}.`)
      : '';
    setDone(`${r.data.updated ? tx('Запись обновлена', 'Record updated') : tx('Битва записана', 'Battle recorded')}. ${tx('Выбор карт — в «Кампания Dominatus».', 'Choose cards in “Dominatus campaign”.')}${lost}`);
    await reload();
  };

  return (
    <div className="space-y-2 rounded-xl border border-white/10 bg-black/20 p-3">
      <p className="text-sm font-semibold">{tx('Кампания', 'Campaign')} «{campaign.campaign.name}»</p>
      {SEATS.map((s) => (
        <label key={s} className="block space-y-1">
          <span className="text-[12px] text-fg-3">
            {state.players[s].name}
            {d.players[s].alliance ? ` · ${ALLIANCE_RU[d.players[s].alliance as AllianceId]}` : ''} — {tx('игрок кампании', 'campaign player')}
          </span>
          <select value={seats[s] ?? ''} onChange={(e) => setPicked({ ...picked, [s]: e.target.value ? Number(e.target.value) : null })} className={SELECT}>
            <option value="">—</option>
            {campaign.players.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.username ? ` (@${p.username})` : ''} · {ALLIANCE_RU[p.alliance]}
              </option>
            ))}
          </select>
        </label>
      ))}
      {recorded && !done && (
        <p className="text-xs text-accent">
          {tx('Битва уже записана', 'Battle already recorded')}: {recorded.player1} {recorded.vp1} : {recorded.vp2} {recorded.player2}.{' '}
          {tx('Записать ещё раз — обновить запись (пока никто не выбрал карту).', 'Record again to update it (while nobody has chosen a card).')}
        </p>
      )}
      {overLimit > 0 && <p className="text-xs text-warn">{tx(`У вас ${held} Agenda Achieved из 3 — ${overLimit === 1 ? 'одна новая карта пропадёт' : `${overLimit} новые карты пропадут`}.`, `You hold ${held} Agenda Achieved of 3 — ${overLimit === 1 ? 'one new card will be lost' : `${overLimit} new cards will be lost`}.`)}</p>}
      {problem && <p className="text-xs text-warn">{problem}</p>}
      {error && <p className="text-xs text-warn">{error}</p>}
      {done && <p className="text-xs text-accent">{done}</p>}
      <Button variant="primary" className="w-full" disabled={!!problem || busy} onClick={() => void submit()}>
        {done || recorded ? tx('Обновить запись', 'Update record') : tx('Записать битву в кампанию', 'Record battle in campaign')}

      </Button>
      {recorded && <ExportBattle battle={recorded} reload={reload} />}
      {recorded && <GitExportBattle battle={recorded} reload={reload} />}
    </div>
  );
}
