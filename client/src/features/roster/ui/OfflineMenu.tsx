import { useState } from 'react';
import { apiRequest } from '@/apiUtils/general';
import { openExternal } from '../telegram';
import { standalone } from '../device';
import { Button, Sheet } from './kit';
import { Transfer, type Lists } from './Transfer';

const apkUrl = import.meta.env.VITE_ANDROID_APK_URL as string | undefined;

export function OfflineMenu({ lists, add }: { lists: Lists; add: (group: Lists) => void }) {
  const [open, setOpen] = useState(false);
  const transfer = <Transfer lists={lists} add={add} />;
  if (standalone) return transfer;
  return (
    <>
      <Button className="mb-3 w-full" onClick={() => setOpen(true)}>
        Открыть WarpBuilder офлайн
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="WarpBuilder офлайн">
        <div className="grid min-w-0 gap-3 pb-3 text-sm">
          <DeviceAccess />
          {transfer}
          {apkUrl?.startsWith('https://') && (
            <Button variant="primary" className="w-full" onClick={() => openExternal(apkUrl)}>
              Скачать APK для Android
            </Button>
          )}
          <Button onClick={() => openExternal(location.origin + '/offline/index.html')}>Открыть в браузере</Button>
          <p>На iPhone откройте страницу в Safari и добавьте её на экран «Домой».</p>
        </div>
      </Sheet>
    </>
  );
}

function DeviceAccess() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, show] = useState('');
  async function run(action: 'pair' | 'revoke') {
    setBusy(true);
    show('');
    setCode('');
    try {
      const reply = await apiRequest<{ code: string }>('/roster/offline/' + action, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (action === 'pair') setCode(reply.code);
      else show('Устройства отключены. Загруженные правила доступны до конца срока проверки.');
    } catch {
      show('Не удалось подключиться. Проверьте интернет и доступ к WarpBuilder.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="rounded-2xl border border-white/10 p-3">
      <summary className="cursor-pointer font-semibold text-accent">Код для приложения</summary>
      <div className="mt-3 grid min-w-0 gap-3">
        <p>
          При первом запуске или продлении доступа вставьте одноразовый код в WarpBuilder на своём устройстве. Для загрузки правил нужен
          интернет.
        </p>
        <p>Код действует 10 минут. Новый код заменяет предыдущий. Никому его не передавайте.</p>
        <Button disabled={busy} onClick={() => run('pair')}>
          Получить код на 10 минут
        </Button>
        {code && (
          <>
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
  );
}
