import { LoadingBlock } from '@/components/ui/ds';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { loadBattlefield, loadMissions, type BattlefieldData, type BfDeployment, type BfLayout, type MissionsData, type Pt } from '../data';
import { matchupMission } from '../game';
import { CapsNote, MissionCardView, SecondaryList } from './MissionCard';
import { openExternal, pushOverlay } from '../telegram';
import { IconButton, FullscreenButton } from './kit';
import { cx } from './util';
import { isEn, tx, txName, useEn } from './common/i18n';

const LETTERS = ['A', 'B', 'C'];

// Цвета карты. Поле в дюймах: 60″ × 44″, на экране повёрнуто «портретом» (44 в ширину, 60 в высоту).
const C = {
  board: '#26261f',
  grid: 'rgba(255,255,255,0.06)',
  dense: '#4ade80',
  light: '#facc15',
  attacker: '#f87171',
  defender: '#60a5fa',
  wall: 'rgba(255,255,255,0.92)',
};

/** Точка поля (x вдоль 60″, y вдоль 44″) → экран: поворот на 90°, 44 по ширине. */
const disp = ([x, y]: Pt, h = 44): Pt => [h - y, x];
const ptsAttr = (poly: Pt[]) => poly.map((p) => disp(p).join(',')).join(' ');

/** Общая граница территорий защитника и атакующего — линия раздела поля. */
function divider(dep: BfDeployment): [Pt, Pt] | null {
  const d = dep.territories.find((t) => t.player === 'defender');
  const a = dep.territories.find((t) => t.player === 'attacker');
  if (!d || !a) return null;
  const shared = d.poly.filter((p) => a.poly.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01));
  return shared.length >= 2 ? [shared[0]!, shared[shared.length - 1]!] : null;
}

type Guide = BfLayout['guides'][number];

/** Край поля на экране (карта повёрнута): левый край поля — сверху, правый — снизу, верхний — справа, нижний — слева. */
const SCREEN_EDGE: Record<Guide['edge'], 'top' | 'bottom' | 'right' | 'left'> = { left: 'top', right: 'bottom', top: 'right', bottom: 'left' };
const EDGE_RU: Record<'top' | 'bottom' | 'right' | 'left', string> = {
  top: 'от верхнего края',
  bottom: 'от нижнего края',
  left: 'от левого края',
  right: 'от правого края',
};
const EDGE_EN: Record<'top' | 'bottom' | 'right' | 'left', string> = {
  top: 'from the top edge',
  bottom: 'from the bottom edge',
  left: 'from the left edge',
  right: 'from the right edge',
};

/** 17.5 → «17½″», 16.25 → «16¼″», 12.34 → «12,34″». */
function inches(d: number): string {
  const whole = Math.floor(d + 1e-9);
  const frac = Math.round((d - whole) * 100) / 100;
  const q: Record<string, string> = { '0': '', '0.25': '¼', '0.5': '½', '0.75': '¾' };
  if (String(frac) in q) return `${whole || (frac ? '' : '0')}${q[String(frac)]}″`;
  return `${isEn() ? d.toFixed(2) : d.toFixed(2).replace('.', ',')}″`;
}

/** Линия «от края до элемента» в экранных координатах. */
function guideLine(g: Guide): { from: Pt; to: Pt; screen: 'top' | 'bottom' | 'right' | 'left' } {
  const to = disp(g.at);
  const screen = SCREEN_EDGE[g.edge];
  const from: Pt = screen === 'top' ? [to[0], 0] : screen === 'bottom' ? [to[0], 60] : screen === 'right' ? [44, to[1]] : [0, to[1]];
  return { from, to, screen };
}

function Guides({ guides }: { guides: Guide[] }) {
  return (
    <g>
      {guides.map((g, i) => {
        const { from, to, screen } = guideLine(g);
        const vertical = screen === 'top' || screen === 'bottom';
        // подпись — у середины линии, чуть сбоку; на коротких линиях — у края
        const mx = (from[0] + to[0]) / 2;
        const my = (from[1] + to[1]) / 2;
        const lx = vertical ? mx + 0.35 : mx;
        const ly = vertical ? my + 0.35 : my - 0.4;
        return (
          <g key={i}>
            <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} stroke="#eaff44" strokeWidth={0.1} strokeDasharray="0.45 0.3" />
            <circle cx={to[0]} cy={to[1]} r={0.2} fill="#eaff44" />
            <text
              x={lx}
              y={ly}
              textAnchor={vertical ? 'start' : 'middle'}
              fontSize={1.05}
              fontWeight={700}
              fill="#eaff44"
              stroke="#111110"
              strokeWidth={0.32}
              paintOrder="stroke"
              fontFamily="Inter Tight, sans-serif"
            >
              {inches(g.d)}
            </text>
          </g>
        );
      })}
    </g>
  );
}

export function BattleMap({
  layout,
  dep,
  className,
  guides,
  selected,
  onSelect,
}: {
  layout: BfLayout;
  dep: BfDeployment;
  className?: string;
  /** какие размеры рисовать: все, ничего или только у выбранного элемента */
  guides?: 'all' | 'none' | 'selected';
  selected?: number | null;
  onSelect?: (piece: number | null) => void;
}) {
  const div = divider(dep);
  const shownGuides =
    guides === 'all' ? layout.guides : guides === 'selected' && selected != null ? layout.guides.filter((g) => g.piece === selected) : [];
  const ticks = Array.from({ length: 11 }, (_, i) => i * 6).filter((v) => v > 0 && v < 60);
  const ticksX = Array.from({ length: 8 }, (_, i) => i * 6).filter((v) => v > 0 && v < 44);
  return (
    <svg viewBox="-1.5 -1.5 47 63" className={className} role="img" aria-label={`${tx('Раскладка', 'Layout')}: ${txName(dep)}`} onClick={onSelect ? () => onSelect(null) : undefined}>
      <rect x={0} y={0} width={44} height={60} rx={0.4} fill={C.board} />
      {/* сетка через 6″ */}
      <g stroke={C.grid} strokeWidth={0.08}>
        {ticks.map((v) => (
          <line key={'h' + v} x1={0} x2={44} y1={v} y2={v} />
        ))}
        {ticksX.map((v) => (
          <line key={'v' + v} y1={0} y2={60} x1={v} x2={v} />
        ))}
      </g>
      {/* зоны деплоя */}
      {dep.zones.map((z) => (
        <polygon key={z.player} points={ptsAttr(z.poly)} fill={C[z.player]} fillOpacity={0.16} stroke={C[z.player]} strokeWidth={0.22} strokeOpacity={0.85} />
      ))}
      {div && (
        <line x1={disp(div[0])[0]} y1={disp(div[0])[1]} x2={disp(div[1])[0]} y2={disp(div[1])[1]} stroke="rgba(255,255,255,0.45)" strokeWidth={0.16} strokeDasharray="0.8 0.6" />
      )}
      {/* участки террейна: плотный — зелёный, лёгкий — жёлтый */}
      {layout.pieces.map((p, i) => {
        if (p.kind !== 'area') return null;
        const c = p.cat === 'light' ? C.light : C.dense;
        const on = selected === i;
        return (
          <polygon
            key={'a' + i}
            points={ptsAttr(p.poly)}
            fill={c}
            fillOpacity={on ? 0.55 : selected != null ? 0.18 : 0.3}
            stroke={on ? '#fff' : c}
            strokeWidth={on ? 0.3 : 0.12}
            strokeLinejoin="round"
            onClick={onSelect ? (e) => (e.stopPropagation(), onSelect(on ? null : i)) : undefined}
            style={onSelect ? { cursor: 'pointer' } : undefined}
          />
        );
      })}
      {/* стены руин и прочие детали */}
      {layout.pieces
        .filter((p) => p.kind === 'feature')
        .map((p, i) =>
          p.walls?.length ? (
            <g key={'f' + i} pointerEvents="none" stroke={C.wall} strokeWidth={0.3} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={p.floor ? 0.5 : 1}>
              {p.walls.map((w, j) => (
                <polyline key={j} points={ptsAttr(w)} strokeDasharray={p.floor ? '0.5 0.4' : undefined} />
              ))}
            </g>
          ) : (
            <polygon key={'f' + i} pointerEvents="none" points={ptsAttr(p.poly)} fill="rgba(255,255,255,0.28)" stroke="rgba(255,255,255,0.7)" strokeWidth={0.1} />
          ),
        )}
      {/* размеры для расстановки */}
      {shownGuides.length > 0 && <Guides guides={shownGuides} />}
      {/* маркеры целей (40 мм ≈ 1,6″) */}
      {layout.objectives.map((o, i) => {
        const [x, y] = disp([o.x, o.y]);
        return (
          <g key={'o' + i} pointerEvents="none">
            <circle cx={x} cy={y} r={0.79} fill="#111110" stroke="#fff" strokeWidth={0.22} />
            <circle cx={x} cy={y} r={0.25} fill={o.role === 'center' ? '#eaff44' : '#fff'} />
          </g>
        );
      })}
      {/* линейка по краям: каждые 6″ */}
      <g fill="rgba(255,255,255,0.45)" fontSize={1.05} fontFamily="Inter Tight, sans-serif">
        {ticks.map((v) => (
          <text key={'ty' + v} x={-0.35} y={v + 0.35} textAnchor="end">
            {v}
          </text>
        ))}
        {ticksX.map((v) => (
          <text key={'tx' + v} x={v} y={61.2} textAnchor="middle">
            {v}
          </text>
        ))}
      </g>
    </svg>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        'rounded-xl border px-2.5 py-2 text-left text-[13px] font-semibold leading-tight transition',
        active ? 'border-accent bg-accent/15 text-white' : 'border-white/10 bg-white/[0.03] text-fg-2 active:bg-white/10',
      )}
    >
      {children}
    </button>
  );
}

/** «Поле боя»: зоны деплоя и раскладки террейна Chapter Approved 2026–27 по паре типов армий. */
export function Battlefield({ onBack, initialDisposition }: { onBack: () => void; initialDisposition?: string | null }) {
  useEn(); // подписка на язык: tx() ниже перерисовывается при смене RU/EN
  const [data, setData] = useState<BattlefieldData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [you, setYou] = useState<string | null>(null);
  const [foe, setFoe] = useState<string | null>(null);
  const [variant, setVariant] = useState(1);
  // миссии (07.11.2026): основная миссия пары типов армий и вторичные карты; без них карта всё равно показывается
  const [missions, setMissions] = useState<MissionsData | null>(null);
  const [missionsError, setMissionsError] = useState(false);
  const [side, setSide] = useState<'you' | 'foe'>('you');

  useEffect(() => {
    loadMissions().then(setMissions, () => setMissionsError(true));
  }, []);

  useEffect(() => {
    loadBattlefield().then((d) => {
      setData(d);
      // тип армии из ростера приходит английским названием («Take and Hold»)
      const mine = d.dispositions.find((x) => x.name === initialDisposition || x.id === initialDisposition)?.id ?? d.dispositions[0]!.id;
      setYou(mine);
      setFoe(mine);
    }, (e) => setError(String(e.message ?? e)));
  }, [initialDisposition]);

  const pairLayouts = useMemo(() => {
    if (!data || !you || !foe) return [];
    const key = [you, foe].sort().join('|');
    return data.layouts.filter((l) => l.pair.join('|') === key).sort((a, b) => a.variant - b.variant);
  }, [data, you, foe]);

  if (error) {
    return (
      <Shell onBack={onBack}>
        <p className="mt-10 text-center text-sm text-fg-3">{error}</p>
      </Shell>
    );
  }
  if (!data || !you || !foe) {
    return (
      <Shell onBack={onBack}>
        <LoadingBlock rows={4} className="mt-6" />
      </Shell>
    );
  }

  const layout = pairLayouts.find((l) => l.variant === variant) ?? pairLayouts[0];
  const dep = layout ? data.deployments.find((d) => d.id === layout.deployment) : undefined;

  return (
    <Shell onBack={onBack}>
      <section className="space-y-3">
        <div>
          <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-fg-3">{tx('Ваш тип армии', 'Your Force Disposition')}</p>
          <div className="grid grid-cols-2 gap-1.5 min-[380px]:grid-cols-3">
            {data.dispositions.map((d) => (
              <Chip key={d.id} active={you === d.id} onClick={() => setYou(d.id)}>
                {txName(d)}
                <span className="block text-[12px] font-normal text-fg-3">{d.name}</span>
              </Chip>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-fg-3">{tx('Противник', 'Opponent')}</p>
          <div className="grid grid-cols-2 gap-1.5 min-[380px]:grid-cols-3">
            {data.dispositions.map((d) => (
              <Chip key={d.id} active={foe === d.id} onClick={() => setFoe(d.id)}>
                {txName(d)}
                <span className="block text-[12px] font-normal text-fg-3">{d.name}</span>
              </Chip>
            ))}
          </div>
        </div>
      </section>

      {/* раскладки A / B / C */}
      <div className="mt-4 grid grid-cols-3 gap-1.5">
        {pairLayouts.map((l, i) => {
          const d = data.deployments.find((x) => x.id === l.deployment);
          return (
            <button
              key={l.id}
              type="button"
              onClick={() => setVariant(l.variant)}
              className={cx(
                'min-w-0 rounded-xl border px-2.5 py-2 text-left transition',
                layout?.id === l.id ? 'border-accent bg-accent/15' : 'border-white/10 bg-white/[0.03] active:bg-white/10',
              )}
            >
              <span className="block text-[12px] font-semibold uppercase tracking-wider text-fg-3">{tx('Раскладка', 'Layout')}</span>
              <span className="font-display block text-2xl font-semibold leading-none">{LETTERS[i]}</span>
              <span className="mt-1 block break-words text-[12px] leading-tight text-fg-3">{txName(d)}</span>
            </button>
          );
        })}
      </div>

      {layout && dep && <MapPanel key={layout.id} layout={layout} dep={dep} letter={LETTERS[pairLayouts.indexOf(layout)] ?? ''} className="mt-3" />}

      <MissionsBlock data={data} missions={missions} failed={missionsError} you={you} foe={foe} side={side} onSide={setSide} />

      <MapCredit data={data} />
    </Shell>
  );
}

/**
 * Карта раскладки со всеми инструментами — одна на «Поле боя» и «Начать игру»: заголовок деплоя, переключатель размеров,
 * карта (нажатие — крупно), подсказка, легенда; крупная карта на весь экран с выбором элемента и его размерами.
 * «Назад» Telegram закрывает крупную карту. Состояние сбрасывается сменой key (новая раскладка).
 */
export function MapPanel({ layout, dep, letter, className }: { layout: BfLayout; dep: BfDeployment; letter: string; className?: string }) {
  const [zoom, setZoom] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const companion = layout.eventCompanion;
  useEffect(() => (zoom ? pushOverlay(() => (setZoom(false), setSelected(null))) : undefined), [zoom]);

  return (
    <div className={className}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-lg font-semibold uppercase leading-none">{txName(dep)}</p>
          <p className="mt-0.5 text-xs text-fg-3">{dep.name}</p>
        </div>
        <GuidesToggle on={showGuides} onChange={setShowGuides} />
      </div>
      <button type="button" onClick={() => setZoom(true)} className="mt-2 block w-full rounded-2xl border border-white/10 bg-black/30 p-2" aria-label={tx('Открыть карту крупно', 'Open the map enlarged')}>
        <BattleMap layout={layout} dep={dep} guides={showGuides ? 'all' : 'none'} className="mx-auto block w-full max-w-[420px]" />
      </button>
      <p className="mt-1.5 text-center text-[12px] leading-relaxed text-fg-3">
        {tx('Нажмите на карту, чтобы увеличить. На большой карте нажмите на элемент — останутся только его размеры.', 'Tap the map to enlarge. On the large map, tap a piece to show only its measurements.')}
        <br />
        {tx('Размеры — от края стола до отмеченной точки элемента · сетка 6″ · стол 44″ × 60″', 'Measurements — from the table edge to the marked point of the piece · 6″ grid · 44″ × 60″ table')}
      </p>
      {companion?.geometryPending && (
        <p className="mt-2 text-center text-xs text-warn">
          {tx('На экране предыдущая версия раскладки.', 'The preview shows the previous layout.')}{' '}
          <button type="button" className="font-semibold underline" onClick={() => openExternal(`${companion.url}#page=${companion.page}`)}>
            {tx(`Карта GW v${companion.version}, стр. ${companion.page}`, `GW map v${companion.version}, p. ${companion.page}`)}
          </button>
        </p>
      )}
      <Legend />

      {zoom && (
        <div className="fade-enter fixed inset-0 z-50 flex flex-col bg-black">
          <div className="flex items-center gap-2 px-4 pb-2 pt-3">
            <p className="font-display min-w-0 flex-1 truncate text-lg font-semibold uppercase">
              {tx('Раскладка', 'Layout')} {letter} · {txName(dep)}
            </p>
            <GuidesToggle on={showGuides} onChange={(v) => (setShowGuides(v), setSelected(null))} />
            <IconButton icon="close" label={tx('Закрыть', 'Close')} onClick={() => (setZoom(false), setSelected(null))} className="size-9" />
          </div>
          <div className="min-h-0 flex-1 overflow-auto overscroll-contain px-2 pb-6">
            <BattleMap
              layout={layout}
              dep={dep}
              guides={selected != null ? 'selected' : showGuides ? 'all' : 'none'}
              selected={selected}
              onSelect={setSelected}
              className="block w-[200%] max-w-none"
            />
          </div>
          {selected != null && <PieceInfo layout={layout} index={selected} onClose={() => setSelected(null)} />}
        </div>
      )}
    </div>
  );
}

/** Источник геометрии раскладок — под картой на обоих экранах. */
export function MapCredit({ data }: { data: BattlefieldData }) {
  const companion = data.source.eventCompanion;
  return (
    <p className="mt-6 text-center text-[12px] leading-relaxed text-fg-3">
      {tx('Раскладки Chapter Approved 2026–27 (Games Workshop), перерисованы по размерам.', 'Chapter Approved 2026–27 layouts (Games Workshop), redrawn to scale.')}
      <br />
      {tx('Геометрия', 'Geometry')}: Battlemaster ·{' '}
      <button type="button" className="font-semibold text-fg-3 underline" onClick={() => openExternal(data.source.url)}>
        {data.source.credit}
      </button>{' '}
      v{data.source.version} (CC BY 4.0)
      {companion && (
        <>
          <br />
          Event Companion v{companion.version} ·{' '}
          <button type="button" className="font-semibold text-fg-3 underline" onClick={() => openExternal(companion.reference)}>
            Rapid Ingress
          </button>
        </>
      )}
    </p>
  );
}

function GuidesToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      className={cx(
        'shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition',
        on ? 'border-accent bg-accent/15 text-accent' : 'border-white/15 text-fg-2 active:bg-white/10',
      )}
    >
      {on ? tx('Размеры: вкл', 'Measurements: on') : tx('Размеры: выкл', 'Measurements: off')}
    </button>
  );
}

/** Карточка выбранного элемента: его размеры словами, по краям экрана. */
function PieceInfo({ layout, index, onClose }: { layout: BfLayout; index: number; onClose: () => void }) {
  const piece = layout.pieces[index];
  const gs = layout.guides.filter((g) => g.piece === index);
  return (
    <div className="sheet-enter border-t border-white/10 bg-app-elevated px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 text-sm font-semibold">{piece?.cat === 'light' ? tx('Лёгкий террейн', 'Light terrain') : tx('Плотный террейн', 'Dense terrain')}</p>
        <IconButton icon="close" label={tx('Показать все размеры', 'Show all measurements')} onClick={onClose} className="size-8" />
      </div>
      {gs.length ? (
        <ul className="mt-2 grid grid-cols-2 gap-1.5">
          {gs.map((g, i) => (
            <li key={i} className="rounded-xl border border-accent/30 bg-accent/10 px-3 py-2">
              <span className="font-display block text-xl font-semibold leading-none text-accent">{inches(g.d)}</span>
              <span className="mt-1 block text-[12px] text-fg-2">{(isEn() ? EDGE_EN : EDGE_RU)[SCREEN_EDGE[g.edge]]}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-fg-3">{tx('Для этого элемента размеров на карте нет.', 'This piece has no measurements on the map.')}</p>
      )}
      <p className="mt-2 text-[12px] text-fg-3">{tx('Меряйте от края стола до точки, отмеченной на карте. Ориентация — как на экране.', 'Measure from the table edge to the point marked on the map. Orientation — as on screen.')}</p>
    </div>
  );
}

export function Legend() {
  const item = (swatch: ReactNode, label: string) => (
    <span className="flex items-center gap-1.5">
      {swatch}
      {label}
    </span>
  );
  const box = (c: string) => <span className="size-3 rounded-[3px] border" style={{ background: c + '4d', borderColor: c }} />;
  return (
    <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-fg-2">
      {item(box(C.dense), tx('Плотный террейн', 'Dense terrain'))}
      {item(box(C.light), tx('Лёгкий террейн', 'Light terrain'))}
      {item(box(C.defender), tx('Зона защитника', "Defender's zone"))}
      {item(box(C.attacker), tx('Зона атакующего', "Attacker's zone"))}
      {item(<span className="h-0.5 w-3 rounded bg-white" />, tx('Стены руин', 'Ruin walls'))}
      {item(<span className="h-0 w-3 border-t border-dashed border-accent" />, tx('Размер от края, дюймы', 'Distance from edge, inches'))}
      {item(
        <span className="flex size-3 items-center justify-center rounded-full border-2 border-white bg-black">
          <span className="size-1 rounded-full bg-accent" />
        </span>,
        tx('Цель (жёлтая — центр)', 'Objective (yellow — centre)'),
      )}
    </div>
  );
}

/** Основная миссия каждой стороны для выбранной пары типов армий и вторичные карты колоды Chapter Approved. */
function MissionsBlock({ data, missions, failed, you, foe, side, onSide }: { data: BattlefieldData; missions: MissionsData | null; failed: boolean; you: string; foe: string; side: 'you' | 'foe'; onSide: (s: 'you' | 'foe') => void }) {
  if (failed) return <p className="mt-4 text-center text-sm text-fg-3">{tx('Миссии не загрузились — проверьте связь.', 'Missions did not load — check the connection.')}</p>;
  if (!missions) return <LoadingBlock rows={2} title={false} className="mt-4" />;
  const dName = (id: string) => txName(data.dispositions.find((d) => d.id === id)) ?? id;
  const card = (a: string, b: string) => missions.cards.find((c) => c.id === matchupMission(data.matchups, a, b));
  const mine = card(you, foe);
  const theirs = card(foe, you);
  const shown = side === 'you' ? mine : theirs;
  const secondary = missions.cards.filter((c) => c.type === 'secondary');
  return (
    <section className="mt-5 space-y-3">
      <div>
        <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-fg-3">{tx('Основная миссия', 'Primary Mission')}</p>
        <div className="grid grid-cols-2 gap-1.5">
          {(['you', 'foe'] as const).map((s) => {
            const c = s === 'you' ? mine : theirs;
            return (
              <Chip key={s} active={side === s} onClick={() => onSide(s)}>
                <span className="block text-[12px] font-normal text-fg-3">{s === 'you' ? tx('Вы', 'You') : tx('Противник', 'Opponent')} · {dName(s === 'you' ? you : foe)}</span>
                {c?.name ?? tx('нет данных', 'no data')}
              </Chip>
            );
          })}
        </div>
      </div>
      {shown ? <MissionCardView key={shown.id} card={shown} foeName={dName(side === 'you' ? foe : you)} /> : <p className="text-sm text-fg-3">{tx('Для этой пары типов армий основной миссии в данных нет.', 'No primary mission in the data for this pair of Force Dispositions.')}</p>}
      <CapsNote caps={missions.caps} />
      <details className="rounded-xl border border-white/10 bg-white/[0.03]">
        <summary className="cursor-pointer list-none px-3 py-2.5 text-sm font-semibold">{tx('Вторичные карты', 'Secondary cards')} ({secondary.length})</summary>
        <div className="px-3 pb-3">
          <SecondaryList cards={secondary} />
        </div>
      </details>
    </section>
  );
}

function Shell({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <div className="tg-safe-top mx-auto min-h-dvh max-w-lg px-4 pb-10 pt-5 lg:max-w-4xl lg:pt-8">
      <header className="mb-4 flex items-end gap-3">
        <IconButton icon="back" label={tx('Назад', 'Back')} onClick={onBack} className="mb-0.5 size-9" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">Chapter Approved 2026–27</p>
          <h1 className="font-display mt-1 text-3xl font-semibold uppercase leading-none">{tx('Поле боя', 'Battlefield')}</h1>

        </div>
        <FullscreenButton className="mb-0.5" />
      </header>
      {children}
    </div>
  );
}
