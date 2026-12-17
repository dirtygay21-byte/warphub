import { androidShell } from './android';
import { encodeRoster } from '../features/roster/engine/roster';
import { encodeAosRoster } from '../features/roster/aos/roster';
import { encodeKtRoster } from '../features/roster/kt/roster';
import { useRosterLang } from '../features/roster/ui/common/useRosterLang';
import { useDiceMode } from '../features/roster/ui/common/useDiceMode';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { RosterBuilder } from '../features/roster/ui/App';
import { TutorialRound, TutorialViewer, TutorialHub } from '../components/tutorial/TutorialPages';
import { startDevice, closeDevice } from '../features/roster/device';
import { clearDeviceData } from '../features/roster/data';
import { loadCatalog } from './catalog';
import { useEffectEvent, useEffect, useMemo, useRef, useState } from 'react';

import '../global.css';
import './style.css';
import { WarcryEditor } from '../features/roster/ui/warcry/WarcryEditor';
import { encodeWarcryRoster, newWarcryRoster, warcryPoints, type WarcryRoster } from '../features/roster/warcry/roster';
import { Denied, readBox, request, unlock, type Vault } from './vault';

async function ready() {
  if (androidShell) return;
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

function BuilderRoutes({ exit }: { exit: () => void }) {
  const route = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!androidShell || !route.pathname.startsWith('/learn')) return;
    const back = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (route.key !== 'default') navigate(-1);
      else navigate('/', { replace: true });
    };
    window.addEventListener('warp-back', back, true);
    return () => window.removeEventListener('warp-back', back, true);
  }, [route, navigate]);
  return (
    <>
      <div hidden={route.pathname.startsWith('/learn')}>
        <RosterBuilder onExit={exit} />
      </div>
      <Routes>
        <Route path="/learn" element={<TutorialHub />} />
        <Route path="/learn/:game" element={<TutorialViewer />} />
        <Route path="/learn/:game/round" element={<TutorialRound />} />
        <Route path="*" element={null} />
      </Routes>
    </>
  );
}

export function OfflineApp() {
  const [full, setFull] = useState(false);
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
      return true;
    } catch {
      if (serial === sequence.current) setStatus(fail);
      return false;
    }
  }

  function openFull(value: Vault) {
    if (!value.catalog || value.expires <= Date.now() || value.expires - Date.now() > 30 * 86400000 + 300000) return;
    setMessage('');
    clearDeviceData();
    startDevice(value, key.current!.photos, (next) => void store(next));
    useRosterLang.setState({ lang: value.local?.['warphub:roster-40k-lang'] === 'en' ? 'en' : 'ru' });
    useDiceMode.setState({ mode: value.local?.['warphub:dice-mode'] === 'manual' ? 'manual' : 'app' });
    setFull(true);
  }
  useEffect(() => {
    if (!androidShell || full || !state) return;
    const back = (e: Event) => {
      if (busy || status === wait) {
        e.preventDefault();
        return;
      }
      if (active >= 0) {
        e.preventDefault();
        setActive(-1);
      } else if (state.catalog && state.expires > Date.now()) {
        e.preventDefault();
        openFull(state);
      }
    };
    window.addEventListener('warp-back', back);
    return () => window.removeEventListener('warp-back', back);
  });
  function leaveFull() {
    closeDevice();
    clearDeviceData();
    setFull(false);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    if (full && expired) {
      const id = setTimeout(leaveFull, 0);
      return () => clearTimeout(id);
    }
  }, [expired, full]);

  async function complete(next: Vault, launch: boolean) {
    try {
      const catalog = await loadCatalog(next.owner, next.token, next.catalog);
      if (!catalog) throw new Denied('Подтвердите доступ в Telegram');
      const updated = { ...next, catalog };
      if (!(await store(updated))) return;
      if (!launch) setMessage('Справочники обновлены');
      if (launch) openFull(updated);
    } catch (error) {
      if (error instanceof Denied) {
        await store({ ...next, expires: 0 });
        setMessage(error.message);
        return;
      }
      await store(next);
      setMessage('Не удалось обновить справочники. Доступна прежняя копия. Повторите загрузку при устойчивой связи.');
    }
  }

  async function sync(source: Vault, pairing = '', launch = false) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setMessage('');
    try {
      const next = await request(pairing, source);
      setActive(-1);
      setCode('');
      setNow(Date.now());
      await complete(next, launch);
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
    if (full || !online || !state || expired || active !== -1 || !pending || status !== saved || busy || message) return;
    const timer = setTimeout(() => flush(state), 150);
    return () => clearTimeout(timer);
  }, [full, online, active, pending, status, state, expired, busy, message]);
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
        if (session.value.catalog) openFull(session.value);
        else if (navigator.onLine && session.value.expires > Date.now()) await sync(session.value, '', true);
      } else {
        if (!(await Promise.race([shell, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 150000))])))
          throw new Error('Не удалось установить приложение. Проверьте доступ к хранилищу и обновите страницу.');
        const first = await request(code.trim());
        setPassword('');
        setCode('');
        if (!(await store(first))) return;
        await complete(first, true);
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
    if (
      roster.updatedAt === current.roster.updatedAt &&
      roster.fighters === current.roster.fighters &&
      roster.name === current.roster.name
    ) {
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
  const codes = useMemo(() => {
    if (!state || (status !== fail && !expired && full)) return [];
    const lists = state.local ?? {};
    return [
      ...(JSON.parse(lists['warphub.rosters.v1'] ?? '[]') as Parameters<typeof encodeRoster>[0][]).map(encodeRoster),
      ...(JSON.parse(lists['warphub.aos-rosters.v1'] ?? '[]') as Parameters<typeof encodeAosRoster>[0][]).map(encodeAosRoster),
      ...(JSON.parse(lists['warphub.kt-rosters.v1'] ?? '[]') as Parameters<typeof encodeKtRoster>[0][]).map(encodeKtRoster),
      ...state.items.map((i) => encodeWarcryRoster(i.roster)),
    ];
  }, [state, expired, status, full]);
  const backup = state && (
    <details>
      <summary>Экспорт всех ростеров · {codes.length}</summary>
      <p>Скопируйте коды и вставьте в WarpBuilder → «Перенести ростеры».</p>
      <textarea className="wb-input" aria-label="Все коды" readOnly onFocus={(e) => e.target.select()} value={codes.join('\n')} />
    </details>
  );
  if (full && state && !expired)
    return (
      <main className="wb-app">
        <div className="wb-toolbar">
          <button className="text-accent font-semibold" onClick={leaveFull}>
            Устройство
          </button>
          <span role="status" className={status === fail ? 'text-red-300' : ''}>
            {status}
          </span>
          <span>{online ? 'В сети' : 'Без сети'}</span>
        </div>
        {status === fail && (
          <div className="wb-box">
            {backup}
            <button className="wb-btn" onClick={() => void store(state)}>
              Повторить запись
            </button>
          </div>
        )}
        <MemoryRouter>
          <BuilderRoutes exit={leaveFull} />
        </MemoryRouter>
      </main>
    );
  return (
    <main className="wb-app">
      <div className="wb-head">
        <span>WARPBUILDER / УСТРОЙСТВО</span>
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
      {busy && !state && !exists && (
        <p className="wb-note">
          {androidShell ? 'Проверяю доступ и загружаю правила…' : 'Сохраняю интерфейс, карты и правила.'} Не закрывайте приложение до
          окончания загрузки.
        </p>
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
          <h1>{exists ? 'Открыть WarpBuilder' : 'WarpBuilder без сети'}</h1>
          {!exists && (
            <>
              <p>
                {androidShell
                  ? 'В Telegram откройте WarpBuilder → «WarpBuilder без сети» или «Код для приложения». Нажмите «Получить код на 10 минут» и вставьте код сюда.'
                  : 'В Safari или Chrome добавьте WarpBuilder на главный экран. Откройте его по значку и введите код из раздела «WarpBuilder без сети» в Telegram.'}
              </p>
              <p>
                40K, Age of Sigmar, Kill Team и Warcry.{' '}
                {androidShell
                  ? 'Карты уже установлены. Подключитесь к интернету один раз, чтобы скачать правила всех четырёх игр.'
                  : 'Для первой загрузки с картами выделите около 60 МБ и подключитесь к Wi-Fi.'}{' '}
                Доступ действует 30 дней после проверки. Для продления нужен интернет.
              </p>
              {pairing}
              <p>
                Придумайте пароль от локальной копии. Он остаётся на этом устройстве. Восстановить несинхронизированные правки без пароля
                нельзя.
              </p>
            </>
          )}
          <input
            className="wb-input"
            type="password"
            aria-label="Пароль"
            autoComplete={exists ? 'current-password' : 'new-password'}
            placeholder={exists ? 'Ваш пароль' : 'Придумайте пароль · от 8 символов'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button className="wb-btn primary" disabled={busy || exists === undefined || password.length < 8 || (!exists && !code.trim())}>
            {busy ? 'Загружаю…' : exists ? 'Открыть' : 'Загрузить WarpBuilder'}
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
          <h1>{expired ? 'Подтвердите доступ' : state.catalog ? 'На этом устройстве' : 'Мои варбанды'}</h1>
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
                Правила до {new Date(state.expires).toLocaleString('ru-RU')} · {state.catalog ? 'Все 4 системы' : 'Только Warcry'}
              </p>
              {!state.catalog &&
                state.items.map(({ roster, version: v, dirty }, i) => {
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
              {!state.catalog && (
                <>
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
                </>
              )}
              {state.catalog && (
                <button className="wb-btn primary" disabled={busy} onClick={() => openFull(state)}>
                  Открыть WarpBuilder
                </button>
              )}
              <button
                className="wb-btn"
                disabled={!online || busy || status !== saved}
                onClick={() => sync(state, '', androidShell && !state.catalog)}
              >
                {busy ? 'Сверяю версии…' : state.catalog ? 'Обновить правила и синхронизировать Warcry' : 'Скачать все системы'}
              </button>
              <p>
                Ростеры и партии сохраняются на устройстве. Для переноса 40K, AoS и Kill Team откройте «Перенести ростеры» на главном
                экране. Warcry синхронизируется при выходе в этот раздел. Игра на двух телефонах доступна в Telegram.
              </p>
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
              if (
                !confirm(
                  'Удалить с устройства все локальные ростеры, игры, фото и правила? Сначала экспортируйте нужные списки. Это действие необратимо.',
                )
              )
                return;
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
