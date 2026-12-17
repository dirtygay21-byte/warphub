export type Catalog = { version: string; bytes: Uint8Array<ArrayBuffer>; files: Record<string, string> };
export async function decodeCatalog(bytes: Uint8Array<ArrayBuffer>): Promise<Catalog> {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const version = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const files: Record<string, string> = await new Response(stream).json();
  for (const k of [
    'index',
    'aos/index',
    'kt/index',
    'glossary',
    'missions',
    'battlefield',
    'dominatus',
    'aos/battlepack',
    'kt/game',
    'warcry/game',
  ]) {
    if (!files[k] || !JSON.parse(files[k])) throw new Error('Неполный справочник ' + k);
  }
  for (const prefix of ['', 'aos/', 'kt/']) {
    const index = JSON.parse(files[prefix + 'index']);
    const rows = prefix === 'kt/' ? index.teams : index.factions;
    if (!Array.isArray(rows) || !rows.length || rows.some((r) => !files[prefix + r.id])) throw new Error('Не все фракции загружены');
  }
  for (const text of Object.values(files)) if (!JSON.parse(text)) throw new Error('Ошибка в данных');
  return { version, bytes, files };
}

export async function loadCatalog(owner: string, token: string, current?: Catalog) {
  const response = await fetch((import.meta.env.VITE_BACKEND_API_URL || '/api') + '/warcry-offline/catalog', {
    method: 'POST',
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ owner, version: current?.version }),
  });
  if (response.status === 204 && current) return current;
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error('Загрузка не завершена');
  return decodeCatalog(new Uint8Array(await response.arrayBuffer()));
}
