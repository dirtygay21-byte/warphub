import { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { apiRequest } from '@/apiUtils/general';
import { Button } from './kit';
import { standalone } from '../device';

type Snapshot = { id: string; system: string; expiresAt: string };
const url = (id: string) => new URL(import.meta.env.VITE_BACKEND_API_URL + '/shared-rosters/' + id, location.origin).href;

export function ShareSnapshot({ system, text }: { system: string; text: string }) {
  const [active, setActive] = useState<Snapshot[]>([]);
  const [shown, setShown] = useState<Snapshot>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (standalone) return null;
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось обновить ссылку'); }
    finally { setBusy(false); }
  };
  return <section className="my-3 space-y-3 rounded-[18px] border border-white/10 bg-app-elevated p-3">
    <p className="text-sm text-fg-2">По ссылке 7 дней виден только текст экспорта ниже, включая названия. Изменения ростера не попадут в эту копию.</p>
    {!shown ? <Button className="min-h-11 w-full" disabled={busy} onClick={() => run(async () => {
      const row = await apiRequest<Snapshot>('/roster/shares', { method: 'POST', body: JSON.stringify({ system, content: text }) });
      setShown({ ...row, system });
    })}>Создать ссылку и QR</Button> :
    <div className="space-y-2 text-center">
      <QRCodeSVG value={url(shown.id)} size={188} marginSize={4} className="mx-auto max-w-full" />
      <a className="block break-all text-sm text-accent underline" target="_blank" rel="noreferrer" href={url(shown.id)}>{url(shown.id)}</a>
      <p className="text-sm text-fg-2">Снимок {shown.system.toUpperCase()} до {new Date(shown.expiresAt).toLocaleDateString('ru-RU')}</p>
      <Button disabled={busy} onClick={() => run(async () => {
        await apiRequest('/roster/shares/' + shown.id, { method: 'DELETE' });
        setActive(active.filter(x => x.id !== shown.id)); setShown(undefined);
      })}>Отозвать ссылку</Button>
    </div>}
    <Button className="min-h-11 w-full" variant="ghost" disabled={busy} onClick={() => run(async () => {
      const rows = await apiRequest<Snapshot[]>('/roster/shares');
      setActive(rows);
      if (!rows.length) setError('Действующих ссылок нет');
    })}>Мои ссылки</Button>
    {active.map(s => <button key={s.id} type="button" className="block min-h-11 w-full text-left text-sm text-fg-2" onClick={() => setShown(s)}>
      {s.system.toUpperCase()} · {s.id.slice(0, 6)} · до {new Date(s.expiresAt).toLocaleDateString('ru-RU')}
    </button>)}
    {error && <p role="status" className="text-sm text-warn">{error}</p>}
  </section>;
}
