// Warcrier · Battleplan Generator · Victory Conditions. Full source text stays on each card.
import type { WcState, Seat } from './engine';
export const missions: Record<string, [string, string]> = {
  'treasure-hunters': ['Финал 4-го раунда', 'Сравните число бойцов, несущих сокровища. Выигрывает сторона с большим числом носителей.'],
  'the-cursed-relic': [
    'Конец активации и финал 4-го',
    'Носитель получает D6 урона в конце активации. Побеждает владелец реликвии. Если её никто не несёт, сравните число бойцов в 3″.',
  ],
  'glimmers-in-the-dark': [
    'Начало каждой боевой фазы',
    'Проверить появление сокровищ. В доступной записи нет критерия победы. Итог вручную до уточнения.',
  ],
  'no-quarter': [
    'Финал 4-го',
    'Захватите четверть, если в ней целиком находится хотя бы один ваш боец и ни одного врага. Победит тот, кто захватил больше четвертей.',
  ],
  'higher-ground': ['Каждый конец раунда', 'По 1 очку за своего бойца на платформе высотой от 2″. Итог после 4-го.'],
  raze: [
    'После движения и финал 4-го',
    'После движения в 1″ от вражеского края можно выйти по миссии. Побеждает сторона с большим числом проникших бойцов.',
  ],
  reaper: [
    'Каждый конец раунда',
    'Сравнить суммарную стоимость выведенных за раунд врагов. Большая сумма даёт 1 очко, равенство — 0 обоим. Итог после 4-го.',
  ],
  'cut-off-the-head': [
    'Сразу при потере лидера',
    'Побеждает противник. В конце каждого раунда лидер в пределах 4″ от края погибает. Отметьте это вручную.',
  ],
  bloodmarked: [
    'Начало боя и потеря отмеченного',
    'В начале первой боевой фазы выберите по одному бойцу на поле, первым выбирает игрок с инициативой. При его гибели выигрывает противник. С конца 4-го раунда проверьте край поля в 4″.',
  ],
  'ley-lines': [
    'Начало боя и конец раунда',
    'Без инициативы можно пробудить цель. В конце раунда по 1 очку за каждую пробуждённую цель под контролем. Итог после 4-го.',
  ],
  'the-hidden-vault': ['Конец 1-го, 2-го и 4-го', 'Убрать по одной цели в первых двух раундах, в финале проверить контроль последней.'],
  'the-comet': ['Начало боя во 2-м и финал 4-го', 'Игрок с инициативой бросает кубик для размещения цели. Победит тот, кто её контролирует.'],
  'defend-the-find': ['Конец раундов 2–4', 'Все сокровища у атакующего — его победа. Иначе после 4-го побеждает защитник.'],
  'the-delivery': [
    'Конец раундов 2–4',
    'Учитывать вышедших по правилам с сокровищами. Два выхода дают защитнику победу. Иначе после 4-го выигрывает атакующий.',
  ],
  'the-true-prize': ['Начало боя и финал 4-го', 'Убирать ложные жетоны. Защитник побеждает, если в финале несёт настоящий приз.'],
  'seize-territory': ['Финал 4-го', 'Сравнить число контролируемых целей. При равенстве выигрывает атакующий.'],
  'the-raid': [
    'Каждый конец раунда',
    'Атакующий может сжечь занятую цель без врагов в 3″. Третья сожжённая цель приносит победу. Иначе после 4-го побеждает защитник.',
  ],
  'the-ritual': [
    'Конец каждого раунда',
    'Защитник получает D6 за главный и D3 за каждый вторичный объект под контролем, теряет D3 за каждый объект соперника. Минимум 0. После 4-го нужно 16 для победы.',
  ],
  'the-gauntlet': [
    'После выхода или потери',
    'При выходе хотя бы половины защитников выигрывают они. При потере хотя бы половины — атакующий. Не смешивать статусы.',
  ],
  'bring-to-ruin': ['Финал 4-го', 'Подсчитать бойцов в 3″ от бастиона, лидер учитывается за троих.'],
  'drive-them-back': [
    'Конец каждого раунда',
    'В 6″ от территории защитника по горизонтали каждый боец приносит своей стороне 1 очко за защитника или 2 за атакующего. Итог после 4-го.',
  ],
  assassinate: [
    'Сразу и финал 4-го',
    'Потеря лидера защиты даёт победу атакующему. Если лидер выжил, выигрывает защитник. В конце каждого раунда отметьте потерю лидера защиты в 4″ от края.',
  ],
  isolated: [
    'До боя, при потере и в финале',
    'Участвует выбранная группа защиты. Остальных исключить с учётом режима. Уничтожение группы даёт победу атакующему, иначе после 4-го — защитнику.',
  ],
  'no-mercy': [
    'Сразу и финал 4-го',
    'Атакующий выигрывает при потере хотя бы половины защитников. Иначе после 4-го выигрывает защита. В конце каждого раунда защитники в 4″ от края погибают.',
  ],
};
export const isPoints = (s: WcState) => ['reaper', 'higher-ground', 'drive-them-back', 'ley-lines', 'the-ritual'].includes(s.victoryId);
export const seats: Seat[] = ['p1', 'p2'];
export const rival = (p: Seat): Seat => (p === 'p1' ? 'p2' : 'p1');
export const who = (p: Seat) => (p === 'p1' ? 'Игрок 1' : 'Игрок 2');
export const onBoard = (s: WcState, seat: Seat, id: string) => {
  const p = s.players[seat];
  return p.fighters.includes(id) && !p.reserves.includes(id) && !s.battle!.out[seat][id];
};
export function tally(s: WcState, seat: Seat) {
  const enemy = rival(seat);
  const p = s.players[enemy];
  return p.fighters.reduce((sum, id) => {
    const loss = s.battle!.out[enemy][id];
    return sum + (loss?.kind === 'dead' && loss.round === s.round ? p.fighterData[id]!.points! : 0);
  }, 0);
}
export function measures(s: WcState, seat: Seat) {
  const alive = s.players[seat].fighters.filter((id) => onBoard(s, seat, id)).length;
  switch (s.victoryId) {
    case 'higher-ground':
      return { label: 'Бойцы на высоте от 2″', max: alive, min: 0 };
    case 'drive-them-back':
      return { label: 'Бойцы в 6″ от территории защиты', max: alive, min: 0 };
    case 'ley-lines':
      return { label: 'Пробуждённые цели под контролем', max: Math.min(5, s.round + 1), min: 0 };
    case 'the-ritual':
      return seat !== s.attacker ? { label: 'Сумма бросков с учётом вычетов', min: -9, max: 12 } : null;
    case 'treasure-hunters':
      return s.round === 4 ? { label: 'Бойцы с сокровищами', min: 0, max: Math.min(5, alive) } : null;
    default:
      return null;
  }
}
export function roundReady(s: WcState) {
  return s.phase === 'combat' && s.passes === 2 && seats.every((p) => !measures(s, p) || s.battle!.inputs[p] != null);
}
export function closeRound(s: WcState): string | null {
  const b = s.battle!,
    v = s.victoryId;
  if (!roundReady(s)) return 'Завершите ходы и подтвердите показатели миссии';
  const total = (b.inputs.p1 ?? 0) + (b.inputs.p2 ?? 0);
  if ((v === 'ley-lines' && total > Math.min(5, s.round + 1)) || (v === 'treasure-hunters' && total > 5))
    return 'Проверьте общий результат по карте';
  for (const seat of seats) {
    const p = s.players[seat],
      count = b.inputs[seat] ?? 0;
    let reason = measures(s, seat)?.label,
      delta = count;
    if (v === 'reaper') {
      const mine = tally(s, seat),
        theirs = tally(s, rival(seat));
      reason = 'Стоимость выведенных врагов ' + mine + ' против ' + theirs;
      delta = Number(mine > theirs);
    }
    if (!reason) continue;
    if (v === 'drive-them-back' && seat === s.attacker) delta *= 2;
    if (v === 'the-ritual') delta = Math.max(-p.score, count);
    const numeric = isPoints(s);
    if (numeric) p.score += delta;
    b.history.push({
      round: s.round,
      seat,
      text:
        reason +
        (v === 'reaper' ? '' : ' · ' + count) +
        (numeric ? ' → ' + (delta >= 0 ? '+' : '') + delta + (v === 'the-ritual' ? ' ритуал' : ' VP') : ''),
    });
  }
  if (s.endRound === s.round && (isPoints(s) || v === 'treasure-hunters')) {
    const a = v === 'treasure-hunters' ? b.inputs.p1! : s.players.p1.score;
    const c = v === 'treasure-hunters' ? b.inputs.p2! : s.players.p2.score;
    s.winner =
      v === 'the-ritual' ? (s.players[rival(s.attacker)].score >= 16 ? rival(s.attacker) : s.attacker) : a === c ? 'draw' : a > c ? 'p1' : 'p2';
    s.stage = 'finished';
  }
  b.inputs = {};
  return null;
}
// A direct win never awards arbitrary VP. Position, tokens and special effects are confirmed at the table.
export function outcome(s: WcState): { choices: (Seat | 'draw')[]; reason: string } | null {
  if (s.stage !== 'battle' || s.phase !== 'combat') return null;
  const v = s.victoryId,
    b = s.battle!,
    def = rival(s.attacker),
    end = s.passes === 2,
    final = end && s.round === s.endRound;
  const win = (p: Seat, reason: string) => ({ choices: [p], reason });
  const losses = (p: Seat, kind: string) => Object.values(b.out[p]).filter((l) => l.kind === kind).length;
  for (const p of seats) {
    const id = v === 'bloodmarked' ? b.marked[p] : s.players[p].fighters[0];
    if (id && b.out[p][id]?.kind === 'dead' && (v === 'bloodmarked' || v === 'cut-off-the-head' || (v === 'assassinate' && p === def)))
      return win(rival(p), 'Погиб ' + s.players[p].fighterData[id]!.name);
  }
  if (v === 'isolated' && b.isolated && s.players[def].fighters.every((id) => b.out[def][id]))
    return win(s.attacker, 'Группа защиты уничтожена');
  if (['the-gauntlet', 'no-mercy'].includes(v) && losses(def, 'dead') * 2 >= s.players[def].fighters.length)
    return win(s.attacker, 'Погибла половина защиты или больше');
  if (v === 'the-gauntlet' && losses(def, 'escaped') * 2 >= s.players[def].fighters.length) return win(def, 'Вышла половина защиты или больше');
  if (v === 'the-delivery' && losses(def, 'escaped') >= 2) return win(def, 'Вышли два носителя сокровищ');
  if (v === 'glimmers-in-the-dark' && !b.pending) return { choices: ['p1', 'p2', 'draw'], reason: 'Итог по договорённости игроков' };
  if (!end) return null;
  if (v === 'the-raid' || (v === 'defend-the-find' && s.round >= 2))
    return { choices: final ? [s.attacker, def] : [s.attacker], reason: missions[v]![1] };
  if (!final || isPoints(s) || v === 'treasure-hunters') return null;
  if (['assassinate', 'isolated', 'no-mercy'].includes(v)) return win(def, 'Условие атаки не выполнено');
  if (v === 'the-delivery') return win(s.attacker, 'Вышло меньше двух носителей');
  if (v === 'raze' && losses('p1', 'escaped') !== losses('p2', 'escaped'))
    return win(losses('p1', 'escaped') > losses('p2', 'escaped') ? 'p1' : 'p2', 'Больше проникших бойцов');
  return { choices: ['the-true-prize', 'seize-territory'].includes(v) ? ['p1', 'p2'] : ['p1', 'p2', 'draw'], reason: missions[v]![1] };
}

export function mustResolve(s: WcState) {
  if (!outcome(s) || s.victoryId === 'glimmers-in-the-dark') return false;
  return !['defend-the-find', 'the-raid'].includes(s.victoryId) || s.round === s.endRound;
}
