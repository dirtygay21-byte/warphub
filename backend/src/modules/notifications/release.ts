import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { db } from '../../db';
import { broadcastsTable, notificationMarksTable } from '../../db/schema';
import { BROADCAST_KIND } from './catalog';
import { allRecipients, announce, getPrefs } from './hub';
import { escapeHtml, type MessageButton } from './service';

type Note = { id: string; title: string; text: string; subscription?: string };
const root = '/var/www/warphub.ru';
const locations = {
  backend: root+'/server-new/src', client: root+'/client/dist', data: root+'/server-new/roster-data',
};
const read = async (path: string) => (await readFile(path,'utf8')).trim();

// Read only the receipt metadata produced by warphub-deploy after all health checks.
export async function confirmedNote(backups: string, dirs: typeof locations): Promise<Note | null> {
  const latest = (await readdir(backups)).filter(x=>/^deploy-\d{8}-\d{6}$/.test(x)).sort().pop();
  if (!latest) return null;
  const dir = join(backups, latest);
  const files = await readdir(dir);
  if (!files.includes('result') || files.some(x=>x.startsWith('rollback-')) || await read(join(dir,'result')) !== 'ok') return null;
  const commit = await read(join(dir,'commit'));
  if (!/^[a-f0-9]{40}$/.test(commit)) return null;
  const parts = (await read(join(dir,'parts'))).split(',');
  const part = (['backend','client','data'] as const).find(k=>parts.includes(k));
  if (!part) return null;
  const packet = JSON.parse(await read(join(dirs[part],'warphub-release.json')));
  if (packet.commit !== commit) return null;
  return packet.note;
}

export function message(note: Note, promos: boolean) {
  if (!note || !/^[a-z0-9-]{3,70}$/.test(note.id) || !note.title.trim() || note.title.length>75 || !note.text.trim())
    throw new Error('Invalid release note');
  const buttons: MessageButton[] = [{text:'Открыть WarpHub',path:'/'}];
  let text = '<b>'+escapeHtml(note.title.trim())+'</b>\n\n'+escapeHtml(note.text.trim());
  if (promos && note.subscription?.trim()) {
    text += '\n\n'+escapeHtml(note.subscription.trim());
    buttons.push({text:'Подписаться на Boosty',url:'https://boosty.to/wbg'});
  }
  if (text.length > (note.subscription ? 850 : 550)) throw new Error('Release note too long');
  return {text,buttons};
}

export async function queueRelease(note: Note) {
  const full = message(note,true);
  const basic = message(note,false);
  const key = 'release:'+note.id;
  const [existing] = await db.select().from(notificationMarksTable).where(eq(notificationMarksTable.key,key)).limit(1);
  if (existing) return 0;
  const people = await allRecipients();
  const prefs = await getPrefs(people.map(p=>p.userId!));
  const wantsPromo = (p: typeof people[number]) => !!note.subscription && prefs.get(p.userId!)?.promos !== false;
  return db.transaction(async tx=>{
    const claimed = await tx.insert(notificationMarksTable).values({key}).onConflictDoNothing().returning();
    if (!claimed.length) return 0;
    let total = 0;
    for (const promo of [true,false]) {
      const group = people.filter(p=>wantsPromo(p)===promo);
      if (!group.length) continue;
      const {text,buttons} = promo ? full : basic;
      const [row] = await tx.insert(broadcastsTable).values({
        title:'Релиз · '+note.title+(note.subscription && !promo ? ' · без рекламы' : ''),
        text,buttons,audience:{kind:'all'},schedule:{type:'now'},status:'done',runs:1,lastRunAt:new Date()
      }).returning();
      const count = await announce(BROADCAST_KIND,group,text,{buttons,broadcastId:row!.id,category:'news',enqueue:tx});
      await tx.update(broadcastsTable).set({lastRecipients:count}).where(eq(broadcastsTable.id,row!.id));
      total += count;
    }
    return total;
  });
}

let handled = '';
export async function checkRelease() {
  if (process.cwd() !== root+'/server-new' || process.env.TELEGRAM_NOTIFICATIONS?.toLowerCase()==='off') return;
  const note = await confirmedNote('/root/warphub-backup',locations);
  if (!note || note.id===handled) return;
  const count = await queueRelease(note);
  handled = note.id;
  console.info('[release]',handled,'queued',count);
}
