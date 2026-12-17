import { useState } from 'react';
import { apiRequest } from '@/apiUtils/general';
import { openExternal, tg } from '../../telegram';
import { sanitizeWarcryRoster, type WarcryRoster } from '../../warcry/roster';
import { Button } from '../kit';

// Set in the Mini App build only once the signed download is published.
const apkUrl = import.meta.env.VITE_ANDROID_APK_URL as string | undefined;
const android =
  !!apkUrl &&
  /^https:\/\//.test(apkUrl) &&
  (/Android/i.test(navigator.userAgent) || /^android/.test((tg as { platform?: string } | undefined)?.platform ?? ''));

type Copy = { version: string; roster: WarcryRoster };

export function OfflineBridge({ rosters, onCreate }: { rosters: WarcryRoster[]; onCreate: (item: WarcryRoster) => void }) {
  const [selected, select] = useState('');
  const [code, setCode] = useState('');
  const [copies, setCopies] = useState<Copy[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, show] = useState('');
  async function run(action: 'pair' | 'copies' | 'revoke') {
    setBusy(true);
    show('');
    try {
      if (action === 'copies') {
        const rows = await apiRequest<Copy[]>('/roster/offline/copies', { cache: 'no-store' });
        setCopies(rows);
        if (!rows.length) show('На сервере пока нет копий.');
        return;
      }
      setCode('');
      const item = rosters.find((x) => x.id === selected);
      const roster = item && { ...item };
      if (roster) delete roster.summary;
      const reply = await apiRequest<{ code: string }>('/roster/offline/' + action, {
        method: 'POST',
        body: JSON.stringify(action === 'pair' ? { roster } : {}),
      });
      if (action === 'pair') setCode(reply.code);
      else show('Ключи отключены. Без сети ранее загруженные правила доступны до конца срока проверки.');
    } catch {
      show('Не удалось подключиться. Проверьте интернет и доступ к WarpBuilder.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {android && (
        <Button variant="primary" className="w-full" onClick={() => openExternal(apkUrl!)}>
          Открыть WarpBuilder офлайн · Скачать APK
        </Button>
      )}
      <details className="my-3 rounded-2xl border border-white/10 p-3 text-sm">
        <summary className="cursor-pointer font-semibold text-accent">{android ? 'Код для приложения' : 'WarpBuilder без сети'}</summary>
        <div className="mt-3 grid min-w-0 gap-3">
          <p>
            {android
              ? 'Установите APK. Получите код ниже, скопируйте его в приложение и придумайте пароль. Для первой загрузки правил нужен интернет.'
              : 'Все четыре системы доступны с одного значка. Добавьте WarpBuilder на главный экран через Safari или Chrome. Введите код в приложении, открытом по значку.'}
          </p>
          <Button onClick={() => openExternal(location.origin + '/offline/index.html')}>Открыть WarpBuilder в браузере</Button>
          <p>
            Для 40K, AoS и Kill Team используйте «Перенести ростеры» на главной. При выдаче кода выбранная варбанда Warcry копируется на
            сервер. Привязанное устройство получит все ваши офлайн-копии Warcry. Не передавайте код другим людям.
          </p>
          <select
            className="w-full rounded-xl bg-neutral-800 p-3"
            aria-label="Копия для устройства"
            value={selected}
            onChange={(e) => {
              select(e.target.value);
              setCode('');
            }}
          >
            <option value="">Без новой копии Warcry</option>
            {rosters.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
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
                  const clean = sanitizeWarcryRoster({ ...roster, id, name: roster.name.slice(0, 66) + ' · ' + version.slice(0, 6) });
                  if (clean) onCreate(clean);
                }}
              >
                {exists ? 'Добавлено' : 'Добавить копию'} · {roster.name} · {version.slice(0, 6)}
              </Button>
            );
          })}
          <button
            disabled={busy}
            onClick={() => {
              if (confirm('Отключить все устройства WarpBuilder?')) void run('revoke');
            }}
          >
            Отключить устройства
          </button>
          {message && <p role="status">{message}</p>}
        </div>
      </details>
    </>
  );
}
