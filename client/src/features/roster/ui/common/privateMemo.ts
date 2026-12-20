export type Memo = { pins: string[]; note: string };
type Local = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export function readMemo(key: string, storage: Local): Memo {
  if (key)
    try {
      const value = JSON.parse(storage().getItem(key) || 'null');
      if (Array.isArray(value?.pins) && typeof value.note === 'string')
        return { pins: value.pins.filter((x: unknown) => typeof x === 'string'), note: value.note.slice(0, 240) };
    } catch {
      /* optional local storage */
    }
  return { pins: [], note: '' };
}
export function writeMemo(key: string, value: Memo, storage: Local) {
  if (!key) return false;
  try {
    if (!value.pins.length && !value.note) storage().removeItem(key);
    else storage().setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
