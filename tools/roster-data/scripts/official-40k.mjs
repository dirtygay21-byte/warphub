import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

const validValue = (field, value) => ['cost', 'dp'].includes(field)
  ? Number.isSafeInteger(value) && value >= 0
  : typeof value === 'string' && value.trim().length > 0;

export function applyOfficial40kUpdates(files, config, snapshotDir) {
  if (!config || config.enabled === false) return;
  if (!config.snapshot || basename(config.snapshot) !== config.snapshot) {
    throw new Error('officialUpdates: ожидается имя файла снимка');
  }
  const bytes = readFileSync(join(snapshotDir, config.snapshot));
  const fingerprint = createHash('sha256').update(bytes).digest('hex');
  if (fingerprint !== config.fingerprint) throw new Error('officialUpdates: неверный SHA-256');
  const { source, items } = JSON.parse(bytes);
  if (!source?.site || !source.mfm || !source.date || !Array.isArray(items) || !items.length) {
    throw new Error('officialUpdates: нет источника или правок');
  }

  const pending = [];
  const seen = new Set();
  for (const { army, path, anchors, previous, value, ref } of items) {
    const fail = () => new Error(`officialUpdates: ${army} /${path?.join('/')} · ${ref}`);
    if (!Object.hasOwn(files, `${army}.json`) || !ref?.startsWith(source.site) ||
        !Array.isArray(path) || path.length < 2 || !['cost', 'dp', 'text', 'range', 'A', 'skill', 'S', 'AP', 'D'].includes(path.at(-1)) ||
        !validValue(path.at(-1), previous) || !validValue(path.at(-1), value)) throw fail();
    const key = JSON.stringify([army, path]);
    if (seen.has(key)) throw fail();
    seen.add(key);
    let target = files[`${army}.json`];
    for (const [step, field] of path.slice(0, -1).entries()) {
      if (!target || !Object.hasOwn(target, field)) throw fail();
      target = target[field];
      if (typeof field === 'number') {
        const expected = Object.entries(anchors?.[step] ?? {});
        if (!expected.length || expected.some(([name, expectedValue]) => target?.[name] !== expectedValue)) throw fail();
      }
    }
    const field = path.at(-1);
    if (!target || !Object.hasOwn(target, field)) throw fail();
    if (target[field] === value) continue;
    if (target[field] !== previous) throw fail();
    pending.push({ target, field, value });
  }
  for (const { target, field, value } of pending) target[field] = value;
  return { source: { ...source, fingerprint, snapshot: config.snapshot }, changed: pending.length };
}
