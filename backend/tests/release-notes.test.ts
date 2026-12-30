import {test,expect} from 'bun:test';
import {mkdtemp, writeFile, mkdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {confirmedNote,message} from '../src/modules/notifications/release';

test('release copy is short, escaped and includes app and subscription',async()=>{
  const note=await Bun.file(new URL('../../release-note.json',import.meta.url)).json();
  expect(message(note,true).buttons[0]?.path).toBe('/');
  expect(message({...note,subscription:'Join'},true).buttons[1]?.url).toBe('https://boosty.to/wbg');
  expect(message({...note,text:'<demo>'},false).text).toContain('&lt;demo&gt;');
  expect(()=>message({...note,text:'x'.repeat(900)},true)).toThrow();
});

test('release requires current successful receipt and matching package',async()=>{
  const base=await mkdtemp(join(tmpdir(),'wh-release-'));
  const dir=join(base,'deploy-20261229-121212');
  const read=()=>confirmedNote(base,{client:base,backend:base,data:base});
  try {
    expect(await read()).toBeNull();
    await mkdir(dir);
    const commit='a'.repeat(40);
    await writeFile(join(base,'warphub-release.json'),JSON.stringify({commit,note:{id:'demo'}}));
    await writeFile(join(dir,'parts'),'data,client,backend');
    await writeFile(join(dir,'result'),'started');
    expect(await read()).toBeNull();
    await writeFile(join(dir,'result'),'rolled-back');
    expect(await read()).toBeNull();
    await writeFile(join(dir,'result'),'ok');
    await writeFile(join(dir,'commit'),'b'.repeat(40));
    expect(await read()).toBeNull();
    await writeFile(join(dir,'commit'),commit);
    expect((await read())?.id).toBe('demo');
    await writeFile(join(dir,'rollback-test.log'),'');
    expect(await read()).toBeNull();
  } finally {await rm(base,{recursive:true,force:true})}
});
