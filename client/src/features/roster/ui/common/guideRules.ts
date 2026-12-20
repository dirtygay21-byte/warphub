import type { TutorialGame } from '@/components/tutorial/content';
import type { Glossary } from '../../glossary';

export type Tip = { id:string; title:string; points:string[]; note?:string; terms:string; wound?:boolean; extra?:boolean };
const clean=(s:string)=>s.replace(/\[gloss:[^:\]]+:([^\]]+)\]/g,'$1').replace(/\*\*/g,'');
const norm=(s:string)=>s.toLowerCase().replace(/ё/g,'е').replace(/хит(?:ы|ти)?|hit(?:s|ty|ti|tyy)?\b/g,'hit').replace(/[^a-zа-я0-9+]+/g,' ').trim();
export function guideRules(game:TutorialGame, glossary?:Glossary){
  const cards:Tip[]=game.steps.map((s,i)=>({
    ...s,id:'topic-'+i,terms:s.en,wound:game.id==='40k' && (s.en==='Shooting Phase'||s.title==='Совершение атаки'),
  }));
  if(game.id==='40k'){
    // GW Core Rules 24.36. The local glossary remains available for more detailed lookups.
    cards.push({id:'sustained',title:'Sustained Hits X',terms:'критическое попадание дополнительные попадания сустейн хитс sustained hit',
      points:['Каждое критическое попадание этим оружием даёт ещё X попаданий по той же цели.',
        'При Sustained Hits 2 одно критическое попадание даёт три попадания. Для каждого отдельно бросьте на ранение.'],
      note:'Основные правила 40K · 24.36'});
    cards.push({id:'wound',title:'Сила и стойкость',terms:'strength toughness wound roll ballistic skill BS armor penetration AP броня атака урон',
      points:['Сначала проверьте попадание по BS или WS. Затем сравните силу оружия S со стойкостью цели T.'],wound:true});
  }
  if(game.id==='40k' && glossary){
    for(const [id,a] of Object.entries(glossary.abilities)){
      if(/sustained hits/i.test(a.name))continue;
      cards.push({id:'ability-'+id,title:a.name,terms:a.en?.text??'',points:[clean(a.text),...(a.example?[clean(a.example)]:[])],note:a.num??undefined,extra:true});
    }
    for(const [id,a] of Object.entries(glossary.terms))
      cards.push({id:'term-'+id,title:a.term,terms:a.textEn??'',points:[clean(a.text)],extra:true});
    for(const [id,lines] of Object.entries(glossary.weapon))
      cards.push({id:'weapon-'+id,title:id,terms:'',points:lines.map(clean),extra:true});
  }
  return cards;
}

function matches(card:Tip,q:string){
  const text=norm([card.title,card.terms,...card.points,card.note].join(' '));
  return q.split(' ').every(word=>text.includes(word));
}

export function searchRules(cards:Tip[],query:string,pins:string[]){
  const q=norm(query);
  const score=(c:Tip)=>Number(pins.includes(c.id))*4+(q && norm(c.title).includes(q)?2:0)+Number(!c.extra);
  return cards.filter(c=>q ? matches(c,q) :
    !c.extra || pins.includes(c.id)).sort((a,b)=>score(b)-score(a));
}
