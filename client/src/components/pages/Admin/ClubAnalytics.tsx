import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { getReport, type Report, type Session, type Summary } from "@/apiUtils/analytics";
import { useAdminMe } from "@/hooks/useAdminMe";

const card = "rounded-2xl border border-white/10 bg-app-elevated p-4";
const button = "rounded-xl border border-white/15 px-3 py-2 text-sm";
const row = "flex items-center justify-between gap-3 py-1.5";
const title = "text-lg font-semibold";
const hint = "text-xs leading-5 text-fg-3";
const num = (n: number | null) => (n == null ? "—" : n.toLocaleString("ru-RU", { maximumFractionDigits: 2 }));
const rub = (n: number | null) => (n == null ? "—" : num(n / 100) + " ₽");
const date = (s: string) => s.slice(0, 10).split("-").reverse().join(".");
const time = (s: string) => s.slice(11, 16);
const range = (s: Summary) => date(s.from) + " – " + date(s.to);
const label = {
  came: "Явка",
  result: "Результат лиги",
  absent: "Неявка",
  unknown: "Нет подтверждения",
  conflict: "Проверить явку",
  active: "Идёт",
};
const weekdays = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

function Breakdown({ sums }: { sums: Map<string, number> }) {
  const max = Math.max(1, ...sums.values());
  if (!sums.size) return <p className={hint}>Нет данных</p>;
  return (
    <div className="space-y-2 py-2">
      {[...sums].map(([key, value]) => (
        <div key={key}>
          <div className={row}>
            <span>{key}</span>
            <b>{num(value)}</b>
          </div>
          <div className="h-1 rounded bg-white/10">
            <div className="h-full rounded bg-accent" style={{ width: (value * 100) / max + "%" }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Sources({ data, caption }: { data: Summary; caption: string }) {
  const { sessions, cash, excluded, cancelled } = data;
  const [expanded, setExpanded] = useState(false);
  return (
    <details className={card} onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">
        {caption} · {range(data)}
      </summary>
      {expanded && (
        <div className="break-words pt-3">
          <p>
            Сыграно {data.count} · Оплаты за эти игры {rub(data.total)}
          </p>
          <p className={hint}>Каждая строка содержит идентификаторы записей. Серым отмечены сеансы без подтверждённой игры.</p>
          <ul className="max-h-72 divide-y divide-white/10 overflow-auto">
            {sessions.map((s) => (
              <li key={s.ids[0]} className={"py-2 " + (s.state === "came" || s.state === "result" ? "" : "text-fg-3")}>
                {date(s.when)} · {time(s.when)} · {s.table} · {label[s.state]} {s.extra > 0 && " · +" + s.extra + " ч"}
                <p>
                  {rub(s.amount)} {!s.complete && "· Проверить счёт"}
                </p>
                <p className={hint + " break-all"}>{s.ids.join(" · ")}</p>
                {s.outside.map((p) => (
                  <p key={p.id} className={hint + " break-all"}>
                    Оплата вне периода · {date(p.createdAt)} · {rub(p.amount)} · {p.id}
                  </p>
                ))}
              </li>
            ))}
          </ul>
          {cancelled.length > 0 && <p className={hint + " break-all"}>Отменены · {cancelled.join(" · ")}</p>}
          {excluded.length > 0 && <p className={hint + " break-all"}>Без стола · {excluded.join(" · ")}</p>}
          <p className="mt-4 font-medium">Поступления · {rub(data.received)}</p>
          <ul className="max-h-72 divide-y divide-white/10 overflow-auto">
            {cash.map((p) => (
              <li key={p.id} className="py-2">
                {date(p.createdAt)} · {time(p.createdAt)} · {p.service} · {rub(p.amount)}
                {p.cancelled && <p className="text-amber-300">Запись отменена, проверьте возврат</p>}
                <p className={hint + " break-all"}>
                  Платёж {p.id}
                  <br />
                  Запись {p.reservationId}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </details>
  );
}

function Activity({ data }: { data: Summary }) {
  const played = data.sessions.filter((s) => s.state === "came" || s.state === "result");
  const group = (key: (s: Session) => string, keys: string[] = []) => {
    const map = new Map<string, number>(keys.map((k) => [k, 0]));
    for (const s of played) map.set(key(s), (map.get(key(s)) ?? 0) + 1);
    return map;
  };
  const services = new Map<string, number>();
  for (const p of data.cash) services.set(p.service, (services.get(p.service) ?? 0) + p.amount);
  const count = (state: Session["state"]) => data.sessions.filter((s) => s.state === state).length;
  return (
    <section className={card}>
      <h2 className={title}>Партии и услуги</h2>
      <p className={hint}>
        Игра за одним столом с общим стартом считается один раз. Учитываем завершённые партии с результатом лиги или отметками о
        явке всех участников. Продления входят в оплату. Тренировки учитываются отдельно.
      </p>
      <p className="py-2">
        Сыграно {played.length} · С продлением {played.filter((s) => s.extra > 0).length} · Идёт {count("active")}
      </p>
      <p className={hint}>
        Без подтверждения {count("unknown")} · Неявки {count("absent")} · Спорная явка {count("conflict")} · Отменённых записей{" "}
        {data.cancelled.length} · Без стола {data.excluded.length}
      </p>
      <p className={hint}>
        Оценка с учётом сеансов без подтверждения — {played.length + count("unknown")}. В средний чек они не входят.
      </p>
      <div className="mt-3 grid gap-4 sm:grid-cols-3">
        <div>
          По дням недели
          <Breakdown sums={group((s) => weekdays[s.weekday - 1], weekdays)} />
        </div>
        <div>
          По столам
          <Breakdown sums={group((s) => s.table)} />
        </div>
        <div>
          По часу начала
          <Breakdown sums={new Map([...group((s) => time(s.when).slice(0, 2) + ":00")].sort())} />
        </div>
      </div>
      <h3 className="mt-4 font-semibold">Поступления по услугам</h3>
      {services.size ? (
        [...services].map(([key, n]) => (
          <div className={row} key={key}>
            {key}
            <b>{rub(n)}</b>
          </div>
        ))
      ) : (
        <p className={hint}>Нет внесённых платежей</p>
      )}
    </section>
  );
}

function Compare({ selected: a, previous: b }: Report) {
  const metrics: [string, (s: Summary) => string][] = [
    ["Сыграно", (s) => num(s.count)],
    ["Поступило", (s) => rub(s.received)],
    ["Средний чек игры", (s) => rub(s.average)],
    ["Игр в день", (s) => num(s.count / s.days)],
    ["₽ за день", (s) => rub(s.received / s.days)],
    ["Игр в неделю", (s) => num((s.count * 7) / s.days)],
    ["₽ за неделю", (s) => rub((s.received * 7) / s.days)],
    ["Игровых дней по графику", (s) => num(s.workDays)],
    ["Игр за рабочий день", (s) => num(s.workDays ? s.count / s.workDays : null)],
    ["Поступлений за рабочий день", (s) => rub(s.workDays ? s.received / s.workDays : null)],
  ];
  return (
    <section className={card}>
      <h2 className={title}>Сравнение периодов</h2>
      <p className={hint}>
        Выбрано · {range(a)}
        <br />
        Ранее · {range(b)}
      </p>
      <div className="mt-3 divide-y divide-white/10 text-right text-xs sm:text-sm">
        <div className="grid grid-cols-3 gap-1 py-2 text-fg-3">
          <span />
          <span>Выбрано</span>
          <span>Ранее</span>
        </div>
        {metrics.map(([name, value]) => (
          <div key={name} className="grid grid-cols-3 items-center gap-1 py-2">
            <span className="text-left text-fg-2">{name}</span>
            <b>{value(a)}</b>
            <span className="text-fg-3">{value(b)}</span>
          </div>
        ))}
      </div>
      <p className={hint}>
        Дни без игр включены. Неделя равна семи средним дням. Рабочие дни определены по текущему расписанию игровых столов.
        Поступления считаются по дате оплаты, чек игры — по дате начала партии с учётом всех её платежей.
      </p>
      {(a.uncertain > 0 || b.uncertain > 0) && (
        <p className="mt-2 text-xs text-amber-300">
          Неполные или несверенные счета у {a.uncertain} игр за период и у {b.uncertain} ранее. Чек предварительный.
        </p>
      )}
    </section>
  );
}

function Goal({ month: m, goal: g }: Report) {
  const percent = (m.received / g.target) * 100;
  const monthName = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(m.from),
  );
  return (
    <section className={card + " border-accent/25"}>
      <h2 className={title}>Цель месяца · {monthName}</h2>
      <p className={hint}>
        {range(m)} · Все услуги · {g.closed ? "Месяц завершён" : "Текущий месяц"}
      </p>
      <div className={row}>
        <div>
          <b className="text-2xl">{rub(m.received)}</b> из {rub(g.target)}
        </div>
        <b className="text-accent">{num(percent)}%</b>
      </div>
      <div className="my-2 h-2 overflow-hidden rounded bg-white/10">
        <div className="h-full bg-accent" style={{ width: Math.min(percent, 100) + "%" }} />
      </div>
      <p className="py-2 text-base font-semibold">
        {g.gap === 0
          ? "Цель достигнута · осталось 0 игр"
          : (g.closed ? "Не хватило " : "До цели ") +
            rub(g.gap) +
            (g.needed === null ? "" : (g.closed ? " · эквивалент в играх — " : " · ещё игр — ") + g.needed)}
      </p>
      <p className={hint}>
        Средний чек игры за месяц · {rub(m.average)}.{" "}
        {g.required === null
          ? "Для прогноза нет данных об оплаченных играх."
          : "Расчёт по этому чеку. На всю цель без других услуг потребуется игр — " + num(g.required) + "."}
      </p>
      {m.uncertain > 0 && (
        <p className="mt-2 text-xs text-amber-300">
          Проверьте счета за игры ({m.uncertain}). Прогноз использует только внесённые суммы.
        </p>
      )}
      {!g.closed && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div>
              Текущий темп
              <br />
              <b>{num(m.workDays ? m.count / m.workDays : null)}</b> игр за рабочий день
            </div>
            <div>
              Нужный темп
              <br />
              <b>{num(g.pace)}</b> игр за день со слотами
            </div>
          </div>
          <details className="mt-3 border-t border-white/10 pt-3">
            <summary className="cursor-pointer">
              Свободные слоты · {g.slots.length} за {g.openDays} дн.
            </summary>
            <p className={hint}>
              Один из вариантов расстановки новых партий по четыре часа без пересечений. Только до конца месяца. Столы не
              резервируются.
            </p>
            <ul className="max-h-60 overflow-auto">
              {g.slots.map((s) => (
                <li key={s.tableId + s.start} className={row}>
                  <span>
                    {s.table} · {date(s.day)}
                  </span>
                  {time(s.start)} – {time(s.end)}
                </li>
              ))}
            </ul>
          </details>
          {!!g.shortage && <p className="mt-2 text-amber-300">Не хватает слотов для {g.shortage} игр при текущем чеке.</p>}
        </>
      )}
    </section>
  );
}

const todayInClub = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Yekaterinburg" }).format(new Date());

export default function ClubAnalytics() {
  const today = todayInClub();
  const first = today.slice(0, 8) + "01";
  const [from, setFrom] = useState(first);
  const [to, setTo] = useState(today);
  const [period, setPeriod] = useState({ from: first, to: today });
  const { me, accessError, retryAccess } = useAdminMe();
  const query = useQuery({
    queryKey: ["club-analytics", me?.telegramId, period],
    queryFn: ({ signal }) => getReport(period.from, period.to, signal),
    enabled: me?.full === true,
    retry: false,
    gcTime: 0,
    staleTime: 0,
  });
  const data = query.data;
  const apply = (start: string, end: string) => {
    setFrom(start);
    setTo(end);
    if (start === period.from && end === period.to) void query.refetch();
    else setPeriod({ from: start, to: end });
  };
  const lastMonth = new Date(Date.parse(first) - 86400000).toISOString().slice(0, 10);
  if (accessError)
    return (
      <div className="p-4 text-fg">
        <p>Не удалось проверить права доступа.</p>
        <button className={button} onClick={() => retryAccess()}>
          Повторить
        </button>
      </div>
    );
  if (me && !me.full) return <p className="p-4 text-fg">Отчёт доступен только администраторам с полным доступом.</p>;
  return (
    <div className="mx-auto max-w-4xl space-y-4 px-4 pb-28 pt-4 text-sm tabular-nums text-fg">
      <div className={row}>
        <h1 className="font-display text-3xl font-semibold uppercase">Аналитика клуба</h1>
        <button className={button} disabled={!me || query.isFetching} onClick={() => query.refetch()} aria-label="Обновить отчёт">
          <RefreshCw size={18} className={query.isFetching ? "animate-spin" : ""} />
        </button>
      </div>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          apply(from, to);
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={button} disabled={!me} onClick={() => apply(first, today)}>
            Этот месяц
          </button>
          <button type="button" className={button} disabled={!me} onClick={() => apply(lastMonth.slice(0, 8) + "01", lastMonth)}>
            Прошлый месяц
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label>
            С
            <input
              type="date"
              required
              min="2000-01-01"
              max={today}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className={button + " block w-full min-w-0 bg-app-elevated [color-scheme:dark]"}
            />
          </label>
          <label>
            По
            <input
              type="date"
              required
              min={from}
              max={today}
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className={button + " block w-full min-w-0 bg-app-elevated [color-scheme:dark]"}
            />
          </label>
        </div>
        <button
          disabled={!me || query.isFetching}
          className="w-full rounded-xl bg-accent py-3 font-semibold text-accent-foreground disabled:opacity-60"
        >
          Показать период
        </button>
      </form>
      <p className={hint}>Время Екатеринбурга. Цель относится к месяцу окончания периода. Поступления указаны до возвратов.</p>
      {query.isPending && <p role="status">Загружаем отчёт…</p>}
      {query.isError && (
        <p role="alert" className="text-amber-300">
          {query.error.message}
        </p>
      )}
      {data && !query.isError && me?.full && (
        <>
          <Goal {...data} />
          <Compare {...data} />
          <Activity data={data.selected} />
          <h2 className={title}>Записи и платежи</h2>
          <Sources data={data.selected} caption="Выбрано" />
          <Sources data={data.previous} caption="Ранее" />
          <Sources data={data.month} caption="Цель" />
        </>
      )}
    </div>
  );
}
