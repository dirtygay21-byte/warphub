import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Transfer, type Lists } from '../Transfer';
import { apiRequest } from '@/apiUtils/general';
import { openExternal, tg } from '../../telegram';
import { sanitizeWarcryRoster, type WarcryRoster } from '../../warcry/roster';
import { Button, Icon, Sheet } from '../kit';

// Set in the Mini App build only once the signed download is published.
const apkUrl = import.meta.env.VITE_ANDROID_APK_URL as string | undefined;
const android =
  !!apkUrl &&
  /^https:\/\//.test(apkUrl) &&
  (/Android/i.test(navigator.userAgent) || /^android/.test((tg as { platform?: string } | undefined)?.platform ?? ''));

type Copy = { version: string; roster: WarcryRoster };

export function OfflineBridge({
  lists,
  add,
  onCreate,
}: {
  lists: Lists;
  add: (group: Lists) => void;
  onCreate: (item: WarcryRoster) => void;
}) {
  const rosters = lists.wcRosters;
  const [open, setOpen] = useState(false);
  const [selected, select] = useState('');
  const [code, setCode] = useState('');
  const [copies, setCopies] = useState<Copy[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, show] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const [expires, setExpires] = useState(0);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!expires) return;
    const update = () => {
      const remaining = Math.max(0, Math.ceil((expires - Date.now()) / 1000));
      setSeconds(remaining);
      if (!remaining) {
        setCode('');
        setExpires(0);
        show('Срок действия кода истёк. Получите новый код.');
      }
    };
    const timer = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [expires]);

  async function run(action: 'pair' | 'copies' | 'revoke', includeRoster = false) {
    setBusy(true);
    const report = action === 'copies' || includeRoster ? setCopyMessage : show;
    report('');
    try {
      if (action === 'copies') {
        const rows = await apiRequest<Copy[]>('/roster/offline/copies', { cache: 'no-store' });
        setCopies(rows);
        if (!rows.length) report('На сервере пока нет копий.');
        return;
      }
      const issued = Date.now();
      const item = includeRoster ? rosters.find((x) => x.id === selected) : undefined;
      if (includeRoster && !item) return report('Выберите варбанду заново.');
      const roster = item && { ...item };
      if (roster) delete roster.summary;
      const reply = await apiRequest<{ code: string }>('/roster/offline/' + action, {
        method: 'POST',
        body: JSON.stringify(action === 'pair' ? { roster } : {}),
      });
      if (action === 'pair') {
        if (!reply?.code) throw new Error('Empty code');
        setSeconds(600);
        setExpires(issued + 600000);
        setCode(reply.code);
        show('');
        if (includeRoster) {
          setCopyMessage('Копия сохранена. Новый код доступен в разделе «Код для приложения».');
        }
      } else {
        setCode('');
        setExpires(0);
        setCopyMessage('');
        show('Устройства отключены. Загруженные правила доступны до конца срока проверки.');
      }
    } catch {
      report('Не удалось подключиться. Проверьте интернет и доступ к WarpBuilder.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        className="ds-press mb-3 flex min-h-11 w-full items-center gap-2 rounded-xl border border-accent/20 bg-accent/10 px-3 text-left text-sm font-semibold text-accent"
        onClick={() => setOpen(true)}
      >
        <Icon name="upload" className="size-4 rotate-180" />
        <span className="flex-1">Открыть WarpBuilder офлайн</span>
        <Icon name="chevron" className="size-4" />
      </button>
      {open &&
        createPortal(
          <Sheet
            open
            onClose={() => setOpen(false)}
            title="WarpBuilder офлайн"
            footer={
              android && (
                <Button variant="primary" className="min-h-12 w-full" onClick={() => openExternal(apkUrl!)}>
                  <Icon name="upload" className="size-5 rotate-180" /> Скачать APK
                </Button>
              )
            }
          >
            <p className="mb-4 text-sm leading-5 text-fg-2">
              {android ? 'Сначала скачайте и установите APK.' : 'Откройте билдер в браузере и добавьте его на главный экран.'} При первом
              запуске введите код и загрузите правила. После этого можно играть без интернета до 30 дней.
            </p>
            <details className="rounded-2xl border border-white/10 p-3 text-sm">
              <summary className="cursor-pointer font-semibold text-accent">Код для приложения</summary>
              <div className="mt-3 grid grid-cols-1 gap-3">
                <p>Скопируйте код и вставьте его в приложение при первом входе или продлении доступа. Никому его не передавайте.</p>
                <Button variant={code ? 'outline' : 'primary'} disabled={busy} onClick={() => run('pair')}>
                  {code ? 'Заменить код' : 'Получить код на 10 минут'}
                </Button>
                {code && (
                  <>
                    <p className="text-sm text-fg-2">
                      Один вход · осталось{' '}
                      <strong className="tabular-nums text-accent">
                        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
                      </strong>
                    </p>
                    <input
                      aria-label="Одноразовый код"
                      className="w-full min-w-0 select-all rounded-xl bg-app-bg p-2 font-mono text-sm"
                      readOnly
                      value={code}
                      onFocus={(e) => e.target.select()}
                    />
                    <Button
                      variant="primary"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(code);
                          show('Код скопирован');
                        } catch {
                          show('Выделите код и скопируйте вручную.');
                        }
                      }}
                    >
                      Скопировать код
                    </Button>
                  </>
                )}
                {message && <p role="status">{message}</p>}
                <details className="text-fg-2">
                  <summary className="cursor-pointer">Управление доступом</summary>
                  <Button
                    variant="danger"
                    className="mt-2 w-full"
                    disabled={busy}
                    onClick={() => {
                      if (confirm('Отключить все устройства WarpBuilder?')) void run('revoke');
                    }}
                  >
                    Отключить устройства
                  </Button>
                </details>
              </div>
            </details>
            <Transfer lists={lists} add={add}>
              <details className="border-t border-white/10 pt-3">
                <summary className="cursor-pointer text-fg-2">Облачные копии Warcry</summary>
                <div className="mt-3 grid grid-cols-1 gap-3">
                  {rosters.length > 0 && (
                    <>
                      <p>Сохраните варбанду для привязанных устройств. При этом прежний код входа заменится новым.</p>
                      <select
                        className="w-full rounded-xl bg-app-bg p-3"
                        aria-label="Варбанда для копирования"
                        value={selected}
                        onChange={(e) => select(e.target.value)}
                      >
                        <option value="">Выберите варбанду</option>
                        {rosters.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                      <Button disabled={busy || !selected} onClick={() => run('pair', true)}>
                        Сохранить копию и заменить код
                      </Button>
                    </>
                  )}
                  <Button disabled={busy} onClick={() => run('copies')}>
                    Загрузить копии с устройств
                  </Button>
                  {copies.map(({ roster, version }) => {
                    const id = 'wc-' + version.slice(0, 24);
                    const exists = rosters.some((r) => r.id === id);
                    return (
                      <Button
                        key={id}
                        disabled={exists}
                        onClick={() => {
                          const clean = sanitizeWarcryRoster({
                            ...roster,
                            id,
                            name: roster.name.slice(0, 66) + ' · ' + version.slice(0, 6),
                          });
                          if (clean) onCreate(clean);
                        }}
                      >
                        {exists ? 'Добавлено' : 'Добавить копию'} · {roster.name} · {version.slice(0, 6)}
                      </Button>
                    );
                  })}
                  {copyMessage && <p role="status">{copyMessage}</p>}
                </div>
              </details>
            </Transfer>
            <Button
              variant={android ? 'ghost' : 'primary'}
              className="w-full"
              onClick={() => openExternal(location.origin + '/offline/index.html')}
            >
              Открыть в браузере
            </Button>
          </Sheet>,
          document.body,
        )}
    </>
  );
}
