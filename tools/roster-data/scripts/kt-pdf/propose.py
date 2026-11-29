#!/usr/bin/env python3
"""Предложения правок: для каждого не найденного фрагмента GW — лучшее место в текстах команды и замена.
usage: propose.py <errata-all.json> <team ids...>  -> proposals.json"""
import json, re, sys
from difflib import SequenceMatcher

CONTR = [(r"^it's$", ['it', 'is']), (r"^that's$", ['that', 'is']), (r"^they're$", ['they', 'are']), (r"^you've$", ['you', 'have']),
         (r"^can't$", ['cannot']), (r"^won't$", ['will', 'not']), (r"^you're$", ['you', 'are'])]
def ntok(t):
    t = t.lower().replace('’', "'").replace('‘', "'").replace('”', '"').replace('“', '"')
    for a, b in CONTR:
        if re.match(a, t): return b
    m = re.match(r"^(\w+)n't$", t)
    if m: return [m.group(1), 'not']
    t = re.sub(r"^1d(3|6)$", r'd\1', t)
    t = re.sub(r"[^a-z0-9+\"/]", '', t)
    return [t] if t and t not in ('a', 'an', 'the') else []

def tokens(s):
    out = []
    for m in re.finditer(r"[A-Za-z0-9+\"'’/]+", s):
        for w in ntok(m.group(0)): out.append((w, m.start(), m.end()))
    return out

errata = json.load(open(sys.argv[1]))
props = []
for tid in sys.argv[2:]:
    team = json.load(open(f'backend/roster-data/kt/t/{tid}.json'))
    rules = []
    for o in team['operatives']:
        for a in o.get('abilities') or []: rules.append(({'operative': o['name'], 'ability': a['name']}, a))
    for p in team.get('ploys') or []: rules.append(({'ploy': p['name']}, p))
    for e in team.get('equipment') or []: rules.append(({'equipment': e['name']}, e))
    done = set()
    for miss in errata.get(tid, []):
        gw = ' '.join(miss['text'].replace('\x07', '').split()).lstrip(':•- ').strip()
        letters = [c for c in gw if c.isalpha()]
        if letters and sum(c.isupper() for c in letters) / len(letters) > 0.7: continue  # художественный текст
        g = [w for w, _, _ in tokens(gw)]
        best = (0, None)
        for tgt, r in rules:
            t = r.get('text') or ''
            if (r.get('name'), t) in done: pass
            tk = tokens(t)
            if not tk: continue
            sm = SequenceMatcher(None, [w for w, _, _ in tk], g, autojunk=False)
            bl = [b for b in sm.get_matching_blocks() if b.size]
            if not bl: continue
            score = sum(b.size for b in bl) / len(g)
            if score > best[0]:
                a0, a1 = bl[0].a, bl[-1].a + bl[-1].size - 1
                best = (score, (tgt, r, tk[a0][1], tk[a1][2]))
        p = {'team': tid, 'where': miss['where'], 'gw': gw, 'score': round(best[0], 2)}
        if best[1]:
            tgt, r, s0, s1 = best[1]
            old = r['text'][s0:s1]
            rep = gw
            nxt = r['text'][s1:s1 + 1]
            if rep.endswith('.') and nxt == '.': rep = rep[:-1]
            p.update(target=tgt, old=old, replace=rep)
        props.append(p)
json.dump(props, open('proposals.json', 'w'), ensure_ascii=False, indent=1)
for i, p in enumerate(props):
    print(f"#{i} {p['team']} {p['score']} {p.get('target')} | {p['where'][:40]}\n  O: {p.get('old', '')[-300:]!r}\n  N: {p['gw'][-300:]!r}")
