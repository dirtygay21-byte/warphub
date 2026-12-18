import { useState } from 'react';
import { decodeRoster, encodeRoster } from '../engine/roster';
import { decodeAosRoster, encodeAosRoster } from '../aos/roster';
import { decodeKtRoster, encodeKtRoster } from '../kt/roster';
import { decodeWarcryRoster, encodeWarcryRoster } from '../warcry/roster';
import { Button } from './kit';
import { standalone } from '../device';

export type Lists = {
  rosters: ReturnType<typeof decodeRoster>[];
  aosRosters: ReturnType<typeof decodeAosRoster>[];
  ktRosters: ReturnType<typeof decodeKtRoster>[];
  wcRosters: ReturnType<typeof decodeWarcryRoster>[];
};
export function Transfer({ lists, add }: { lists: Lists; add: (group: Lists) => void }) {
  const [text, setText] = useState('');
  const [output, show] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const count = Object.values(lists).reduce((n, list) => n + list.length, 0);
  async function copy() {
    const codes = [
      ...lists.rosters.map(encodeRoster),
      ...lists.aosRosters.map(encodeAosRoster),
      ...lists.ktRosters.map(encodeKtRoster),
      ...lists.wcRosters.map(encodeWarcryRoster),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(codes);
      setMessage('Коды скопированы. Вставьте их на втором устройстве или в другом приложении.');
    } catch {
      show(codes);
      setMessage('Выделите и скопируйте коды вручную.');
    }
  }
  async function paste() {
    setBusy(true);
    try {
      const codes = Array.from(new Set(text.trim().split(/\s+/)));
      if (text.length > 4000000 || codes.length > 300) throw new Error();
      const group: Lists = { rosters: [], aosRosters: [], ktRosters: [], wcRosters: [] };
      const seen = new Set(
        Object.values(lists)
          .flat()
          .map((r) => r.id),
      );
      let added = 0;
      for (const code of codes) {
        const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
        const id = 'copy-' + Array.from(new Uint8Array(hash).slice(0, 16), (n) => n.toString(16).padStart(2, '0')).join('');
        if (seen.has(id)) continue;
        if (code.startsWith('WH1.')) group.rosters.push({ ...decodeRoster(code), id });
        else if (code.startsWith('AOS1.')) group.aosRosters.push({ ...decodeAosRoster(code), id });
        else if (code.startsWith('KT1.')) group.ktRosters.push({ ...decodeKtRoster(code), id });
        else if (code.startsWith('WC1.')) group.wcRosters.push({ ...decodeWarcryRoster(code), id });
        else throw new Error();
        added++;
      }
      if (added) add(group);
      setText('');
      setMessage(added ? 'Добавлено копий · ' + added : 'Эти копии уже есть.');
    } catch {
      setMessage('Списки не добавлены. Проверьте коды и вставьте до 300 списков за раз.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="my-3 rounded-2xl border border-white/10 p-3 text-sm">
      <summary className="cursor-pointer font-semibold text-accent">Перенести ростеры · {count}</summary>
      <div className="mt-3 grid gap-3">
        <p>
          {standalone
            ? 'В Telegram откройте WarpBuilder → «Открыть WarpBuilder офлайн» → «Перенести ростеры». Скопируйте списки и вставьте их здесь.'
            : 'Чтобы перенести списки, скопируйте их здесь и вставьте в разделе «Перенести ростеры» в офлайн-приложении.'}{' '}
          В обратную сторону перенос работает так же. Копии сохраняются отдельно от оригиналов. Фото и журналы игр остаются на устройстве.
        </p>
        <Button disabled={!count} onClick={copy}>
          Скопировать все ростеры
        </Button>
        {output && (
          <textarea
            aria-label="Коды для переноса"
            readOnly
            onFocus={(e) => e.target.select()}
            value={output}
            className="rounded-xl bg-neutral-800 p-2"
          />
        )}
        <textarea
          aria-label="Коды ростеров"
          placeholder="Вставьте коды ростеров"
          className="min-h-20 w-full rounded-xl bg-neutral-800 p-2 text-base"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <Button disabled={busy || !text.trim()} onClick={paste}>
          Добавить копии
        </Button>
        {message && <p role="status">{message}</p>}
      </div>
    </details>
  );
}
