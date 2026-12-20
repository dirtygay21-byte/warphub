import { readFileSync } from 'node:fs';
import { guidePlayer } from '../../../client/src/features/roster/ui/common/guidePlayers';
import type { OnlineGame } from '../../../client/src/features/roster/online';
import type { Glossary } from '../../../client/src/features/roster/glossary';
import { expect,test } from 'bun:test';
import { tutorialOf } from '../../../client/src/components/tutorial/content';
import { guideRules,searchRules } from '../../../client/src/features/roster/ui/common/guideRules';
import { woundTarget } from '../../../client/src/features/roster/wound';

const g=JSON.parse(readFileSync(new URL('../../../backend/roster-data/glossary.json',import.meta.url),'utf8')) as Glossary;
const game=tutorialOf('40k')!;
const cards=guideRules(game,g);
test('glossary entries exist only during search or while pinned, including the actual glossary example',()=>{
  const id='ability-SUSTAINED HITS';
  expect(guideRules(game).some(c=>/sustained/i.test(c.title))).toBe(false);
  expect(searchRules(cards,'',[]).some(c=>c.extra)).toBe(false);
  for (const q of ['hits','sustained hitty','SUSTAINED HITS','sustain hits','24.36','дополнительному количеству']) {
    expect(searchRules(cards,q,[]).some(c=>c.id===id)).toBe(true);
  }
  expect(searchRules(cards,'sustain hits',['ability-LETHAL HITS'])[0]?.id).toBe(id);
  expect(searchRules(cards,'',[id])[0]?.id).toBe(id);
  expect(searchRules(cards,'',[]).some(c=>c.id===id)).toBe(false);
  expect(searchRules(cards,'Shooting Phase',[])[0]?.aid).toBe('wound');
  expect([2,3,4,5,8].map(s=>woundTarget(s,4))).toEqual([6,5,4,3,2]);
});

test('each glossary entry is searchable and can be pinned independently',()=>{
  const extras=cards.filter(c=>c.extra);
  expect(extras).toHaveLength(Object.keys(g.abilities).length+Object.keys(g.terms).length+Object.keys(g.weapon).length);
  for(const entry of extras){
    expect(searchRules(cards,entry.title,[]).some(c=>c.id===entry.id)).toBe(true);
    expect(searchRules(cards,'',[entry.id])[0]?.id).toBe(entry.id);
  }
  const kt=guideRules(tutorialOf('kt')!,undefined,[{name:'Piercing',code:'Prc',text:'Fewer defence dice'}]);
  expect(searchRules(kt,'prc',[])[0]?.title).toBe('Piercing');
  expect(searchRules(kt,'',[]).some(c=>c.title==='Piercing')).toBe(false);
});

test('both seats and a master can preview game snapshots, including after switching sides',()=>{
  const local=[{id:'collision',name:'private',encode:()=>'private'}];
  const player={rosterId:'collision',roster:{name:'selected',code:'selected-code'}};
  const room={seat:'p2',playerSeat:'p1',players:{p1:{name:'one'},p2:{name:'two'}},master:{me:true}} as OnlineGame;
  for(const system of ['40k','aos','kt','warcry']){
    for(const seat of ['p1','p2'] as const){
      const guest={...room,playerSeat:null};
      expect(guidePlayer(system,seat,player,local,guest).preview()).toBe('selected-code');
      expect(guidePlayer(system,seat,{rosterId:'collision'},local,guest).ready).toBe(false);
    }
    expect(guidePlayer(system,'p1',player,local,room).player).toBe('Мой ростер');
    expect(guidePlayer(system,'p2',{rosterId:'collision'},local,room).ready).toBe(false);
    expect(guidePlayer(system,'p2',{rosterId:'collision'},local,null).ready).toBe(true);
    const legacy={...room,lineups:{p2:{system,code:'old',name:'old'}}};
    expect(guidePlayer(system,'p2',player,[],legacy).preview()).toBe('selected-code');
    expect(guidePlayer(system,'p2',{},[],legacy).preview()).toBe('old');
  }
});

test('each guide pins by topic and keeps the original unpinned ordering',()=>{
  for (const system of ['40k','aos','kt','warcry'] as const) {
    const cards=guideRules(tutorialOf(system)!);
    const id=cards[1]!.id;
    expect(searchRules(cards,'',[id])[0]?.id).toBe(id);
    expect(searchRules(cards,'',[])[0]?.id).toBe(cards[0]!.id);
    expect(searchRules(cards,'_____zzz',[])).toHaveLength(0);
    expect(cards.some(x=>x.aid===({aos:'save',warcry:'attack',kt:'block','40k':'wound'}[system]))).toBe(true);
  }
});
