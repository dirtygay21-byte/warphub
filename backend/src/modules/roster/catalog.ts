import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { createGzip } from 'node:zlib';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { rosterDataDir, rosterDataFile } from './data';

type System = '40k' | 'aos' | 'kt' | 'warcry';
type Payload = { version: string; bytes: Buffer };
let cache: { stamp: string; body: Promise<Payload> } | undefined;

// A data-only deploy replaces the entire directory without restarting the API.
async function stamp() {
  const dir = rosterDataDir();
  const s = await stat(dir);
  return [dir, s.dev, s.ino, s.ctimeMs].join(':');
}
async function* entries() {
  async function file(system: System, name: string) {
    const path = rosterDataFile(name, system);
    if (!path) throw new Error('Invalid catalog key');
    return readFile(path, 'utf8');
  }
  const part = (key: string, text: string) => JSON.stringify(key) + ':' + JSON.stringify(text);
  yield '{';
  for (const sys of ['40k', 'aos', 'kt'] as const) {
    const prefix = sys === '40k' ? '' : sys + '/';
    const raw = await file(sys, 'index');
    const index = JSON.parse(raw);
    yield (prefix ? ',' : '') + part(prefix + 'index', raw);
    for (const { id } of sys === 'kt' ? index.teams : index.factions) {
      yield ',' + part(prefix + id, await file(sys, id));
      if (sys === '40k') {
        try {
          yield ',' + part('ru-' + id, await file(sys, 'ru-' + id));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
      }
    }
  }
  for (const key of ['glossary', 'battlefield', 'missions', 'dominatus']) yield ',' + part(key, await file('40k', key));
  yield ',' + part('aos/battlepack', await file('aos', 'battlepack'));
  yield ',' + part('kt/game', await file('kt', 'game'));
  // The backwards-compatible Warcry sync already includes its index and factions.
  yield ',' + part('warcry/game', await file('warcry', 'game')) + '}';
}
async function packageData(before: string) {
  const chunks: Buffer[] = [];
  await pipeline(Readable.from(entries()), createGzip({ level: 4 }), async (stream) => {
    for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  });
  if ((await stamp()) !== before) throw new Error('Catalog changed while packaging');
  const bytes = Buffer.concat(chunks);
  return { bytes, version: createHash('sha256').update(bytes).digest('hex') };
}
export async function builderCatalog() {
  const key = await stamp();
  if (cache?.stamp === key) return cache.body;
  const body = packageData(key);
  cache = { stamp: key, body };
  try {
    return await body;
  } catch (error) {
    if (cache?.body === body) cache = undefined;
    throw error;
  }
}
