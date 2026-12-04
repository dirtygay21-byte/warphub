#!/usr/bin/env node
// Еженедельная проверка источников данных ростера (аудит 04.12.2026, C1). Только чтение: ничего не скачивает в репозиторий
// и не меняет данные. Сравнивает версию источника с той, что записана в данных приложения, и пишет отчёт (Markdown).
// Источник недоступен — «не удалось проверить», это не ошибка запуска.
//   node scripts/source-watch.mjs [--out report.md] [--json state.json]
// GITHUB_TOKEN (необязательно) — для API GitHub без жёсткого лимита.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const readJson = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const UA = 'Mozilla/5.0 (WarpHub source watch)';

async function get(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

async function githubLatest(repo, path) {
  const headers = { Accept: 'application/vnd.github+json' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const list = JSON.parse(await get(`https://api.github.com/repos/${repo}/commits?per_page=1&path=${encodeURIComponent(path)}`, headers));
  const c = list[0];
  if (!c) throw new Error(`${repo}: нет коммитов для ${path}`);
  return { sha: c.sha, date: (c.commit.committer?.date ?? c.commit.author?.date ?? '').slice(0, 10) };
}

/** Каждая проверка возвращает { ours, latest, changed } или бросает ошибку (→ «не удалось проверить»). */
const CHECKS = [
  {
    name: 'Kill Team — ktdash-v4-public',
    how: '`node scripts/import-ktdash.mjs` (см. README)',
    async run(ctx) {
      const src = readJson('backend/roster-data/kt/index.json').source;
      ctx.ours = `${src.commit} (${src.date})`;
      const latest = await githubLatest('vjosset/ktdash-v4-public', src.file);
      return { ours: `${src.commit} (${src.date})`, latest: `${latest.sha.slice(0, 7)} (${latest.date})`, changed: !latest.sha.startsWith(src.commit) };
    },
  },
  {
    name: 'Warcry — krisling049/warcry_data',
    how: '`node scripts/import-warcry.mjs` (см. README)',
    async run(ctx) {
      const src = readJson('backend/roster-data/warcry/index.json').source;
      ctx.ours = `${src.commit} (${src.date})`;
      const latest = await githubLatest('krisling049/warcry_data', src.folder.replace(/\/$/, ''));
      return { ours: `${src.commit} (${src.date})`, latest: `${latest.sha.slice(0, 7)} (${latest.date})`, changed: !latest.sha.startsWith(src.commit) };
    },
  },
  {
    name: 'AoS — выгрузка Wahapedia (Last_update)',
    how: 'ветка `data/aos-refresh-*` → workflow «AoS data refresh»',
    async run(ctx) {
      const ours = (ctx.ours = readJson('backend/roster-data/aos/index.json').lastUpdate);
      const csv = (await get('https://wahapedia.ru/aos4/Last_update.csv')).replace(/^﻿/, '');
      const latest = csv.split(/\r?\n/).map((l) => l.replace(/\|$/, '').trim()).filter(Boolean).at(-1);
      if (!latest || !/^\d{4}-\d{2}-\d{2}/.test(latest)) throw new Error('не разобран Last_update.csv');
      return { ours, latest, changed: latest !== ours };
    },
  },
  {
    name: '40K — wh-rules.ru (версия данных)',
    how: 'снимок в браузере (`scripts/whrules-extract.js`), затем `whrules-compare.mjs` и `whrules-ru.mjs --apply`',
    async run(ctx) {
      // снимок, по которому сейчас сверены данные приложения
      const ours = (ctx.ours = String(readJson('tools/roster-data/40k/freshness-report.json').snapshot.dataVersion));
      const base = 'https://wh-rules.ru';
      const html = await get(`${base}/ru/patches`);
      const scripts = [...html.matchAll(/(?:src|href)="(\/assets\/[A-Za-z0-9._-]+\.js)"/g)].map((m) => m[1]);
      let pv = html.match(/PatchesView-[A-Za-z0-9_-]+\.js/)?.[0];
      for (const s of scripts) {
        if (pv) break;
        pv = (await get(base + s)).match(/PatchesView-[A-Za-z0-9_-]+\.js/)?.[0];
      }
      if (!pv) throw new Error('не найден модуль истории обновлений');
      const mod = await get(`${base}/assets/${pv}`);
      const versions = [...mod.matchAll(/\.\/(\d+)-[A-Za-z0-9_-]+\.js/g)].map((m) => Number(m[1]));
      if (!versions.length) throw new Error('в истории обновлений нет версий');
      const latest = String(Math.max(...versions));
      return { ours, latest, changed: Number(latest) > Number(ours) };
    },
  },
  {
    name: '40K — Warmind (сверка цифр)',
    how: 'новый снимок `40k/warmind-11e.json`, затем `bun scripts/warmind-compare.mjs`',
    async run(ctx) {
      const src = readJson('tools/roster-data/40k/warmind-11e.json').source;
      const ours = src.bundle.match(/data-11e-[0-9a-f]+\.js/)?.[0];
      ctx.ours = ours ?? src.bundle;
      const html = await get('https://warmind.online/app/');
      let latest = html.match(/data-11e-[0-9a-f]+\.js/)?.[0];
      if (!latest) {
        const entry = html.match(/entry-[0-9a-f]+\.js/)?.[0];
        if (entry) latest = (await get(`https://warmind.online/app/${entry}`)).match(/data-11e-[0-9a-f]+\.js/)?.[0];
      }
      if (!latest) throw new Error('не найден файл данных Warmind');
      return { ours: ours ?? src.bundle, latest, changed: latest !== ours };
    },
  },
];

const results = [];
for (const c of CHECKS) {
  const ctx = {};
  try {
    results.push({ name: c.name, how: c.how, ...(await c.run(ctx)) });
  } catch (e) {
    const cause = e?.cause?.code ? ` (${e.cause.code})` : '';
    results.push({ name: c.name, how: c.how, ours: ctx.ours, error: (String(e?.message ?? e) + cause).slice(0, 200) });
  }
}

const icon = (r) => (r.error ? '⚠️ не удалось проверить' : r.changed ? '🆕 есть новее' : '✅ актуально');
const changed = results.filter((r) => r.changed);
const lines = [
  `Проверка источников данных ростера: ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
  '',
  '| Источник | В приложении | У источника | Итог |',
  '|---|---|---|---|',
  ...results.map((r) => `| ${r.name} | ${r.ours ?? '—'} | ${r.error ? r.error.replace(/\|/g, '/') : r.latest} | ${icon(r)} |`),
  '',
  changed.length
    ? ['**Что обновить** (по правилам CLAUDE.md: источник и версию записать, конфликты не решать молча):', ...changed.map((r) => `- ${r.name}: ${r.how}`)].join('\n')
    : 'Новых версий нет.',
  '',
  '_Выгрузка Wahapedia 40K приостановлена решением владельца 23.10.2026 и не проверяется. Отчёт строит `tools/roster-data/scripts/source-watch.mjs` (workflow «Roster data source watch»); данные приложения он не меняет._',
];
const md = lines.join('\n');
// отпечаток «что нового»: комментарий в задаче — только когда он меняется
const state = { changedKey: changed.map((r) => `${r.name}=${r.latest}`).join(';'), changed: changed.length, failed: results.filter((r) => r.error).length };
if (arg('--out')) writeFileSync(arg('--out'), md + '\n');
else console.log(md);
if (arg('--json')) writeFileSync(arg('--json'), JSON.stringify(state));
