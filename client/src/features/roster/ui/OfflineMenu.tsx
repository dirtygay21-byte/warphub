import { createPortal } from 'react-dom';
import { useEffect, useState } from 'react';
import { apiRequest } from '@/apiUtils/general';
import { openExternal, tg } from '../telegram';
import { standalone } from '../device';
import { Button, Icon, Sheet } from './kit';
import { Transfer, type Lists } from './Transfer';

const apkUrl = import.meta.env.VITE_ANDROID_APK_URL as string | undefined;

const android =
  !!apkUrl &&
  apkUrl.startsWith('https://') &&
  (/Android/i.test(navigator.userAgent) || /^android/.test((tg as { platform?: string } | undefined)?.platform ?? ''));

export function OfflineMenu({ lists, add }: { lists: Lists; add: (group: Lists) => void }) {
  const [open, setOpen] = useState(false);
  const transfer = <Transfer lists={lists} add={add} />;
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, show] = useState('');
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

  async function run(action: 'pair' | 'revoke') {
    setBusy(true);
    show('');
    setCode('');
    setExpires(0);
    const issued = Date.now();
    try {
      const reply = await apiRequest<{ code: string }>('/roster/offline/' + action, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (action === 'pair') {
        if (!reply?.code) throw new Error('Empty code');
        setSeconds(600);
        setExpires(issued + 600000);
        setCode(reply.code);
      } else show('Устройства отключены. Загруженные правила доступны до конца срока проверки.');
    } catch {
      show('Не удалось подключиться. Проверьте интернет и доступ к WarpBuilder.');
    } finally {
      setBusy(false);
    }
  }
  if (standalone) return transfer;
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
            <div className="grid grid-cols-1 gap-3 pb-3 text-sm">
              <p className="text-fg-2">
                {android ? 'Установите APK для Android.' : 'Откройте билдер в браузере и добавьте его на главный экран.'} После загрузки
                правил можно играть без сети до 30 дней.
              </p>
              <details className="rounded-2xl border border-white/10 p-3">
                <summary className="cursor-pointer font-semibold text-accent">Код для приложения</summary>
                <div className="mt-3 grid min-w-0 gap-3">
                  <p>
                    При первом запуске или продлении доступа вставьте одноразовый код в WarpBuilder на своём устройстве. Для загрузки правил
                    нужен интернет.
                  </p>
                  <p>Код действует 10 минут. Новый код заменяет предыдущий. Никому его не передавайте.</p>
                  <Button disabled={busy} onClick={() => run('pair')}>
                    {code ? 'Заменить код' : 'Получить код на 10 минут'}
                  </Button>
                  {code && (
                    <>
                      <p>
                        Осталось{' '}
                        <strong className="tabular-nums text-accent">
                          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
                        </strong>
                      </p>
                      <input
                        aria-label="Одноразовый код"
                        className="w-full select-all rounded-xl bg-neutral-800 p-2 font-mono"
                        readOnly
                        value={code}
                        onFocus={(e) => e.target.select()}
                      />
                      <Button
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
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (confirm('Отключить все устройства WarpBuilder?')) void run('revoke');
                    }}
                  >
                    Отключить все устройства
                  </button>
                  {message && <p role="status">{message}</p>}
                </div>
              </details>
              {transfer}
              <Button onClick={() => openExternal(location.origin + '/offline/index.html')}>Открыть в браузере</Button>
            </div>
          </Sheet>,
          document.body,
        )}
    </>
  );
}
