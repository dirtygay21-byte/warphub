import type { TutorialGame } from '@/components/tutorial/content';
import type { Glossary } from '../../glossary';

export type Tip = { id:string; title:string; points:string[]; note?:string; terms:string; aid?:'wound'|'save'|'block'|'attack'; extra?:boolean };
const clean=(s:string)=>s.replace(/\[gloss:[^:\]]+:([^\]]+)\]/g,'$1').replace(/\*\*/g,'');
const norm=(s:string)=>s.toLowerCase().replace(/ё/g,'е').replace(/хит(?:ы|ти)?|hit(?:s|ty|ti|tyy)?\b/g,'hit').replace(/[^a-zа-я0-9+]+/g,' ').trim();
const aids: Partial<Record<TutorialGame['id'],Record<string, NonNullable<Tip['aid']>>>> = {
  '40k': {'Shooting Phase':'wound','Making Attacks':'wound'},
  aos: {'Attack Sequence':'save','Shooting Phase':'save'},
  kt: {Shoot:'block'},
  warcry: {Attack:'attack'},
};
const aidTerms = {
  wound:'strength toughness AP сила стойкость ранение',
  save:'rend save пробивание спасбросок to hit to wound попадание ранение',
  block:'block normal critical success save защита обычный критический успех блок',
  attack:'strength toughness сила стойкость damage критическое попадание',
};
export type ReferenceRule={id?:string;name:string;text:string;code?:string;cost?:string};
export function guideRules(game:TutorialGame, glossary?:Glossary, reference:ReferenceRule[]=[]){
  const cards:Tip[]=game.steps.map((s,i)=>{
    const aid=aids[game.id]?.[s.en];
    return {...s,id:'topic-'+i,terms:aid ? s.en+' '+aidTerms[aid] : s.en,aid};
  });
  if(game.id==='40k'){
    cards.push({id:'wound',title:'Сила и стойкость',terms:'strength toughness wound roll ballistic skill BS armor penetration AP броня атака урон',
      points:['Сначала проверьте попадание по BS или WS. Затем сравните силу оружия S со стойкостью цели T.'],aid:'wound'});
  }
  if(game.id==='40k' && glossary){
    for(const [id,a] of Object.entries(glossary.abilities)){
      cards.push({id:'ability-'+id,title:a.name,terms:[id,a.en?.text,a.en?.example].join(' '),points:[clean(a.text),...(a.example?[clean(a.example)]:[])],note:a.num??undefined,extra:true});
    }
    for(const [id,a] of Object.entries(glossary.terms))
      cards.push({id:'term-'+id,title:a.term,terms:[id,a.textEn].join(' '),points:[clean(a.text)],extra:true});
    for(const [id,lines] of Object.entries(glossary.weapon))
      cards.push({id:'weapon-'+id,title:id,terms:glossary.weaponEn?.[id]?.join(' ')??'',points:lines.map(clean),extra:true});
  }
  for(const entry of reference){
    cards.push({id:'rule-'+(entry.id||entry.code||entry.name),title:entry.name,terms:entry.code??'',
      points:[clean(entry.text)],note:entry.cost,extra:true});
  }
  return cards;
}

function rank(card:Tip, words:string[], q:string){
  const title=norm(card.title);
  if(title===q)return 5;
  if(title.startsWith(q))return 4;
  if(title.includes(q))return 3;
  if(words.every(w=>title.includes(w)))return 2;
  const text=norm([card.title,card.terms,...card.points,card.note].join(' '));
  return words.every(w=>text.includes(w)) ? 1 : 0;
}

export function searchRules(cards:Tip[],query:string,pins:string[]){
  const q=norm(query);
  const pinned=new Set(pins);
  if(!q)return cards.filter(c=>!c.extra || pinned.has(c.id))
    .sort((a,b)=>Number(pinned.has(b.id))-Number(pinned.has(a.id)));
  const words=q.split(' ');
  return cards.map(card=>({card,rank:rank(card,words,q)}))
    .filter(x=>x.rank>0)
    .sort((a,b)=>b.rank-a.rank || Number(pinned.has(b.card.id))-Number(pinned.has(a.card.id)))
    .map(x=>x.card);
}
