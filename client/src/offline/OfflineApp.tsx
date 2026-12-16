import { useEffectEvent, useEffect, useMemo, useRef, useState } from 'react';

import '../global.css';
import './style.css';
import { WarcryEditor } from '../features/roster/ui/warcry/WarcryEditor';
import { encodeWarcryRoster, newWarcryRoster, warcryPoints, type WarcryRoster } from '../features/roster/warcry/roster';
import { Denied, readBox, request, unlock, type Vault } from './vault';

async function ready() {
  await navigator.serviceWorker.register('/offline/sw.js', { scope: '/offline/', updateViaCache: 'none' });
  const registration = await navigator.serviceWorker.ready;
  if (!registration.active) throw new Error('Установка прервана');
  const found = await caches.match('/offline/index.html');
  if (!found) throw new Error('Нужна повторная загрузка приложения');
}
const shell = ready().then(
  () => true,
  () => false,
);
const wait = 'Сохраняю на устройстве…';
const saved = 'Сохранено на устройстве';
const fail = 'Ошибка записи. Экспортируйте правки до закрытия.';
const noop = () => {};

export function OfflineApp() {
  const [exists, setExists] = useState<boolean>();
  const [state, setState] = useState<Vault>();
  const [status, setStatus] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [installed, setInstalled] = useState<boolean>();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [active, setActive] = useState(-1);
  const [online, setOnline] = useState(navigator.onLine);
  const [faction, setFaction] = useState('skaven');
  const [now, setNow] = useState(Date.now);
  const key = useRef<Awaited<ReturnType<typeof unlock>> | undefined>(undefined);
  const sequence = useRef(0);
  const sending = useRef(false);
  const pending = state?.items.filter((item) => item.dirty).length ?? 0;
  const expired = state && (now >= state.expires || state.expires - now > 30 * 86400000 + 300000);
  useEffect(() => {
    if (status !== wait && status !== fail) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);
  const data = useMemo(() => new Map(state?.pack.factions.map((f) => [f.id, f])), [state?.pack]);
  const current = state?.items[active];

  useEffect(() => {
    void shell.then(setInstalled);
    readBox()
      .then((box) => setExists(!!box))
      .catch(() => setMessage('Хранилище недоступно. Проверьте настройки браузера.'));
    const clock = () => setNow(Date.now());
    const timer = setInterval(clock, 1000);
    const connected = () => {
      setOnline(navigator.onLine);
      clock();
    };
    window.addEventListener('online', connected);
    window.addEventListener('offline', connected);
    document.addEventListener('visibilitychange', connected);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', connected);
      window.removeEventListener('offline', connected);
      document.removeEventListener('visibilitychange', connected);
    };
  }, []);

  async function store(next: Vault) {
    const serial = ++sequence.current;
    setStatus(wait);
    setState(next);
    try {
      await key.current!.save(next);
      if (serial === sequence.current) setStatus(saved);
      setExists(true);
    } catch {
      if (serial === sequence.current) setStatus(fail);
    }
  }

  async function sync(source: Vault, pairing = '') {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setMessage('');
    try {
      const next = await request(pairing, source);
      setActive(-1);
      setCode('');
      setNow(Date.now());
      await store(next);
      setMessage('Синхронизация завершена');
    } catch (error) {
      if (error instanceof Denied && !pairing) {
        setActive(-1);
        await store({ ...source, expires: 0 });
      }
      setMessage(error instanceof Denied || pairing ? (error as Error).message : 'Связь прервалась. Повторите синхронизацию.');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const flush = useEffectEvent((value: Vault) => {
    void sync(value);
  });
  // Do not close a fighter panel when connectivity changes. Flush on returning to the list.
  useEffect(() => {
    if (!online || !state || expired || active !== -1 || !pending || status !== saved || busy || message) return;
    const timer = setTimeout(() => flush(state), 150);
    return () => clearTimeout(timer);
  }, [online, active, pending, status, state, expired, busy, message]);
  useEffect(() => {
    const clear = () => setMessage('');
    window.addEventListener('online', clear);
    return () => window.removeEventListener('online', clear);
  }, []);

  async function enter() {
    setBusy(true);
    setMessage('');
    try {
      const box = await readBox();
      if (exists !== !!box) throw new Error('Закройте другие вкладки и перезагрузите приложение.');
      const session = await unlock(password, box);
      key.current = session;
      if (session.value) {
        setPassword('');
        setState(session.value);
        setStatus(saved);
        if (navigator.onLine && session.value.expires > Date.now()) await sync(session.value);
      } else {
        if (!(await Promise.race([shell, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 20000))])))
          throw new Error('Не удалось установить приложение. Проверьте доступ к хранилищу и обновите страницу.');
        const first = await request(code.trim());
        setPassword('');
        setCode('');
        await store(first);
        void navigator.storage?.persist?.().catch(noop);
      }
    } catch (error) {
      setMessage(exists ? 'Не удалось открыть копию. Проверьте пароль.' : (error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function add(roster: WarcryRoster) {
    if (!state) return;
    setActive(state.items.length);
    setMessage('');
    void store({ ...state, items: [...state.items, { roster, version: null, dirty: true }] });
  }

  function update(roster: WarcryRoster) {
    if (!state || !current || sending.current) return;
    const items = state.items.slice();
    if (roster.updatedAt === current.roster.updatedAt && roster.fighters === current.roster.fighters && roster.name === current.roster.name) {
      items[active] = { ...current, roster };
      setState({ ...state, items });
      return;
    }
    items[active] = { ...current, roster, dirty: true };
    setMessage('');
    void store({ ...state, items });
  }

  const pairing = (
    <input
      className="wb-input"
      aria-label="Код Telegram"
      placeholder="Одноразовый код из Telegram"
      autoComplete="off"
      value={code}
      onChange={(e) => setCode(e.target.value)}
    />
  );
  const version = state?.pack.index.source.commit;
  const backup = state && (
    <details>
      <summary>Экспорт ростеров · WC1</summary>
      <p>Сохраните каждый код отдельно. В WarpBuilder откройте Warcry и нажмите «Импорт».</p>
      {state.items.map(({ roster }, i) => (
        <label key={i}>
          {roster.name}
          <textarea className="wb-input" readOnly onFocus={(e) => e.target.select()} value={encodeWarcryRoster(roster)} />
        </label>
      ))}
    </details>
  );
  return (
    <main className="wb-app">
      <div className="wb-head">
        <span>WARPBUILDER / WARCRY</span>
        <span>{online ? 'В сети' : 'Без сети'}</span>
      </div>
      {state && (
        <div className="wb-state" role="status">
          <span>
            {status} · {version}
          </span>
          <span>{pending ? 'В очереди · ' + pending : 'Очередь пуста'}</span>
        </div>
      )}
      {installed === false && <p className="wb-note">Автономный запуск не подтверждён. При подключении обновите страницу.</p>}
      {message && status !== fail && (
        <p role="alert" className="wb-note">
          {message}
        </p>
      )}
      {status === fail && (
        <div className="wb-box">
          {backup}
          <button className="wb-btn" onClick={() => state && store(state)}>
            Повторить запись
          </button>
        </div>
      )}
      {!state ? (
        <form
          className="wb-box"
          onSubmit={(e) => {
            e.preventDefault();
            void enter();
          }}
        >
          <img src="/offline/icon-192.png" width="66" height="66" alt="" />
          <h1>{exists ? 'Открыть варбанды' : 'Warcry без сети'}</h1>
          {!exists && (
            <>
              <p>
                В Safari или Chrome добавьте WarpBuilder на главный экран. Откройте его по значку и введите код из раздела Warcry в Telegram.
              </p>
              <p>Правила и бойцы займут около 0,84 МБ плюс интерфейс. Доступ действует 30 дней после проверки. Для продления нужен интернет.</p>
              {pairing}
              <p>
                Придумайте пароль от локальной копии. Он остаётся на этом устройстве. Восстановить несинхронизированные правки без пароля нельзя.
              </p>
            </>
          )}
          <input
            className="wb-input"
            type="password"
            aria-label="Пароль"
            autoComplete={exists ? 'current-password' : 'new-password'}
            placeholder="Пароль · от 8 символов"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button className="wb-btn primary" disabled={busy || exists === undefined || password.length < 8 || (!exists && !code.trim())}>
            {busy ? 'Проверяю…' : exists ? 'Открыть' : 'Загрузить Warcry'}
          </button>
        </form>
      ) : current && !expired ? (
        <WarcryEditor
          key={active}
          localData={data}
          roster={current.roster}
          index={state.pack.index}
          onChange={update}
          onBack={() => setActive(-1)}
          onDuplicate={add}
          onStartGame={noop}
          onTestArmy={noop}
          onDelete={noop}
        />
      ) : (
        <div className="wb-box">
          <h1>{expired ? 'Подтвердите доступ' : 'Мои варбанды'}</h1>
          {expired ? (
            <>
              <p>Правки сохранены. Получите новый код того же аккаунта в Telegram. Экспорт своих списков доступен без сети.</p>
              {pairing}
              <button className="wb-btn primary" disabled={busy || !code.trim()} onClick={() => sync(state, code.trim())}>
                Подтвердить доступ
              </button>
            </>
          ) : (
            <>
              <p>
                Правила до {new Date(state.expires).toLocaleString('ru-RU')} · {state.pack.factions.length} файлов фракций и альянсов
              </p>
              {state.items.map(({ roster, version: v, dirty }, i) => {
                const conflict = state.items.some((x, j) => j !== i && x.roster.id === roster.id);
                return (
                  <button
                    key={v ?? i}
                    className="wb-row"
                    disabled={busy}
                    onClick={() => {
                      setMessage('');
                      setActive(i);
                    }}
                  >
                    <b>{roster.name}</b>
                    <strong>{warcryPoints(roster, data)} / 1000</strong>
                    <small>
                      {conflict ? 'Параллельная версия · ' + v?.slice(0, 6) + ' · ' : ''}
                      {roster.fighters.length} бойц.{dirty ? ' · ожидает отправки' : ''}
                    </small>
                  </button>
                );
              })}
              <select className="wb-input" aria-label="Фракция" value={faction} onChange={(e) => setFaction(e.target.value)}>
                {state.pack.index.factions
                  .filter((f) => !f.generic)
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
              </select>
              <button disabled={busy} className="wb-btn primary" onClick={() => add(newWarcryRoster(data.get(faction)!, version!))}>
                Создать варбанду
              </button>
              <button className="wb-btn" disabled={!online || busy || status !== saved} onClick={() => sync(state)}>
                {busy ? 'Сверяю версии…' : 'Синхронизировать'}
              </button>
              <p>Изменения отправляются при возврате к списку. Матчи, запись в клуб и оплата доступны в Telegram при подключении к сети.</p>
            </>
          )}
          {status !== fail && backup}
          <button className="wb-btn" disabled={busy || status !== saved} onClick={() => location.reload()}>
            Заблокировать
          </button>
          <button
            className="wb-link"
            disabled={busy || status !== saved || !!pending}
            onClick={async () => {
              if (!confirm('Удалить синхронизированную копию только с этого устройства?')) return;
              try {
                await key.current!.remove();
                location.reload();
              } catch {
                setMessage('Не удалось удалить копию');
              }
            }}
          >
            Сменить аккаунт на устройстве
          </button>
        </div>
      )}
    </main>
  );
}
