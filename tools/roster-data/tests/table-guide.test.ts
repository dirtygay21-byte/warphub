import { expect,test } from 'bun:test';
import { tutorialOf } from '../../../client/src/components/tutorial/content';
import { guideRules,searchRules } from '../../../client/src/features/roster/ui/common/guideRules';
import { woundTarget } from '../../../client/src/features/roster/wound';

test('Sustained Hits can be found with the shorthand players use',()=>{
  const cards=guideRules(tutorialOf('40k')!);
  for (const q of ['hits','sustained hitty','SUSTAINED HITS','дополнительные попадания']) {
    expect(searchRules(cards,q,[])[0]?.id).toBe('sustained');
  }
  expect(searchRules(cards,'Shooting Phase',[])[0]?.wound).toBe(true);
  expect([2,3,4,5,8].map(s=>woundTarget(s,4))).toEqual([6,5,4,3,2]);
});

test('each guide pins by topic and keeps the original unpinned ordering',()=>{
  for (const system of ['40k','aos','kt','warcry'] as const) {
    const cards=guideRules(tutorialOf(system)!);
    const id=cards[1]!.id;
    expect(searchRules(cards,'',[id])[0]?.id).toBe(id);
    expect(searchRules(cards,'',[])[0]?.id).toBe(cards[0]!.id);
    expect(searchRules(cards,'_____zzz',[])).toHaveLength(0);
    if(system!=='40k')expect(cards.some(x=>x.wound)).toBe(false);
  }
});
