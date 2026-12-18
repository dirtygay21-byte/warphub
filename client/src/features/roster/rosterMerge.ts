export type Stored = { id: string; name: string; updatedAt: number };
export type Versions = Record<string, string>;

// Derived summaries, object key order and clocks are not independent edits.
async function versionOf(row: Stored) {
  const json = JSON.stringify(row, (key, value) => {
    if (key === 'summary' || key === 'updatedAt') return undefined;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, value[k]]));
  });
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json));
  return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('');
}

export async function versionsOf(list: Stored[]): Promise<Versions> {
  return Object.fromEntries(await Promise.all(list.map(async (r) => [r.id, await versionOf(r)])));
}

export async function mergeRosters<T extends Stored>(
  local: T[], cloud: T[], base: Versions, deleted: Set<string>, saving = false,
) {
  const [ours, theirs] = await Promise.all([versionsOf(local), versionsOf(cloud)]);
  const rows = new Map(cloud.filter((r) => !deleted.has(r.id)).map((r) => [r.id, r]));
  for (const row of local) {
    const id = row.id;
    if (deleted.has(id)) continue;
    const remote = rows.get(id);
    if (!remote || ours[id] === theirs[id] || theirs[id] === base[id]) {
      if (!remote || ours[id] !== theirs[id] || row.updatedAt >= remote.updatedAt) rows.set(id, row);
      continue;
    }
    if (ours[id] === base[id]) continue;
    const remoteDraft = 'draft-' + theirs[id].slice(0, 32);
    // An interrupted save may already have published the remote recovery copy.
    const keepLocal = saving || rows.has(remoteDraft) || (!base[id] && row.updatedAt > remote.updatedAt);
    const other = keepLocal ? remote : row;
    if (keepLocal) rows.set(id, row);
    const draftId = 'draft-' + (keepLocal ? theirs : ours)[id].slice(0, 32);
    if (!rows.has(draftId) && !deleted.has(draftId)) {
      rows.set(draftId, { ...other, id: draftId, name: 'Черновик · ' + other.name.slice(0, 68) });
    }
  }
  return { list: [...rows.values()].sort((a, b) => b.updatedAt - a.updatedAt), ours, theirs };
}
