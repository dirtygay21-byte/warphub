#!/usr/bin/env python3
"""Сверка команды Kill Team (данные WarpHub/ktdash) с PDF правил GW.
usage: compare.py <team.json> <pdf-layout.txt> <pdf-raw.txt> <weaponRules.json>  -> JSON отчёт в stdout"""
import json, re, sys
from difflib import SequenceMatcher

team = json.load(open(sys.argv[1]))
lay = open(sys.argv[2]).read()
raw = open(sys.argv[3]).read()
WR = {re.sub(r'[_\s]', '', r['code']).lower(): re.sub(r'\s*_\s*', ' ', r['name']).strip() for r in json.load(open(sys.argv[4]))}

CONTR = [(r"\bit's\b", 'it is'), (r"\bthat's\b", 'that is'), (r"\bthey're\b", 'they are'), (r"\byou've\b", 'you have'),
         (r"\bcan't\b", 'cannot'), (r"\bwon't\b", 'will not'), (r"\b(\w+)n't\b", r'\1 not'), (r"\byou're\b", 'you are'), (r"\bit'll\b", 'it will')]
def norm(s):
    s = s.replace('\r', ' ').replace('’', "'").replace('‘', "'").replace('“', '"').replace('”', '"').replace('″', '"')
    s = re.sub(r'\*\*|__|\|:?-+:?|\|', ' ', s)
    s = re.sub(r'\b1d(3|6)\b', r'd\1', s, flags=re.I)
    s = re.sub(r'[•▪●]', ' ', s)
    s = re.sub(r'(?m)^\s*-\s+', ' ', s)
    s = s.lower()
    s = re.sub(r"[^a-z0-9+\"'/ ]", ' ', s)
    for a, b in CONTR: s = re.sub(a, b, s)
    s = re.sub(r"'", '', s)
    s = re.sub(r'\b(\d+)\s*"', r'\1"', s)
    return [w for w in s.split() if w not in ('a', 'an', 'the', 'one', '1')]

# ---- PDF raw text: убрать колонтитулы (строки "TEAM , KEYWORD ... 25")
rawn = norm(raw)

def best_window(words, name):
    """лучшее совпадение текста правила в PDF: окно той же длины, якорь — первые слова или название"""
    n = len(words)
    if n == 0: return 1.0, None
    best = (0.0, None)
    anchors = set()
    k = min(4, n)
    first = words[:k]
    for i in range(len(rawn) - k + 1):
        if rawn[i:i + k] == first: anchors.add(i)
    nm = norm(name)
    if nm:
        for i in range(len(rawn) - len(nm) + 1):
            if rawn[i:i + len(nm)] == nm: anchors.add(i + len(nm))
    for a in anchors:
        for start in (a - 3, a):
            if start < 0: continue
            win = rawn[start:start + int(n * 1.3) + 8]
            sm = SequenceMatcher(None, words, win, autojunk=False)
            bl = [b for b in sm.get_matching_blocks() if b.size]
            if not bl: continue
            cov = sum(b.size for b in bl) / n
            if cov > best[0]: best = (cov, (start, win[bl[0].b:bl[-1].b + bl[-1].size]))
    return best

def diffs(a, b):
    out = []
    sm = SequenceMatcher(None, a, b, autojunk=False)
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op != 'equal':
            out.append(f"{op}: «{' '.join(a[i1:i2])}» → «{' '.join(b[j1:j2])}»")
    return out[:12]

report = {'team': team['id'], 'rules': [], 'stats': [], 'weapons': [], 'missingOps': []}
seen = set()
def rule(kind, owner, name, text):
    if not text or (name, text) in seen: return
    seen.add((name, text))
    w = norm(text)
    r, hit = best_window(w, name)
    d = diffs(w, hit[1]) if hit else ['нет в PDF']
    inner = sum(1 for x in d if not x.startswith('delete')) if hit else 99
    num = any(re.search(r'\d', x) for x in d)
    if r < 0.97 or inner > 1 or num:
        report['rules'].append({'kind': kind, 'owner': owner, 'name': name, 'cov': round(r, 3), 'diff': d})

for o in team['operatives']:
    for a in o.get('abilities') or []: rule('ability', o['name'], a['name'], a.get('text', ''))
for p in team.get('ploys') or []: rule(p.get('type', 'ploy'), '', p['name'], p.get('text', ''))
for e in team.get('equipment') or []: rule('equipment', '', e['name'], e.get('text', ''))

# ---- характеристики и оружие из layout-текста
import unicodedata
def strip(x): return ''.join(c for c in unicodedata.normalize('NFKD', x) if not unicodedata.combining(c))
ALIAS = {'Yeagir Theyn': 'Yaegir Theyn', 'Yeaegir Riflekyn': 'Yaegir Riflekyn', 'MV76 Marker Drone': 'MV75 Marker Drone'}
cards = {}
lines = lay.split('\n')
for i, l in enumerate(lines):
    if re.search(r'APL\s+MOVE\s+SAVE\s+WOUNDS', l):
        j = i + 1
        while j < len(lines) and not lines[j].strip(): j += 1
        nm = lines[j].strip()
        k = j + 1
        while k < len(lines) and not re.search(r'\d', lines[k]): k += 1
        st = re.findall(r'\d+"?\s*\+?', lines[k])
        st = [re.sub(r'\s', '', x) for x in st]
        weps = []
        m = k + 1
        while m < len(lines) and 'NAME' not in lines[m] and m < k + 8: m += 1
        m += 1
        while m < len(lines) and lines[m].strip():
            wm = re.match(r'\s*(.+?)\s{2,}(\d+)\s+(\d\+)\s+(\d+/\d+)\s*(.*)$', lines[m])
            if wm: weps.append([x.strip() for x in wm.groups()])
            elif weps and re.match(r'^\s{20,}\S', lines[m]): weps[-1][4] += ' ' + lines[m].strip()
            m += 1
        key = strip(nm.lower().replace('’', "'").replace('\u2011', '-'))
        if key in cards: cards[key]['weapons'] += weps
        else: cards[key] = {'name': nm, 'stats': st, 'weapons': weps}

def wnorm(x):
    x = x.lower().replace('’', "'").replace('”', '"').replace('″', '"')
    x = re.sub(r'\b(only|and)\b', ' ', x); x = x.replace('repos ', 'reposition ').replace('repos)', 'reposition)')
    x = re.sub(r'[^a-z0-9+"]', ' ', x)
    x = re.sub(r'(\d)\s*"', r'\1"', x)
    return ' '.join(x.split())
def expand(rules):
    out = []
    for part in [x.strip() for x in rules.split(',') if x.strip()]:
        m = re.match(r'([A-Za-z*]+)\s*(.*)$', part)
        if not m: out.append(wnorm(part)); continue
        nm = WR.get(m.group(1).lower(), m.group(1))
        out.append(wnorm(nm + ' ' + m.group(2)))
    return sorted(out)

for o in team['operatives']:
    on = strip(ALIAS.get(o['name'], o['name']).lower().replace('’', "'"))
    c = cards.get(on) or next((v for k, v in cards.items() if k.endswith(' ' + on) or on.endswith(' ' + k)), None) or next((v for k, v in cards.items() if set(on.replace('-', ' ').split()) <= set(k.replace('-', ' ').split())), None)
    if not c:
        report['missingOps'].append(o['name']); continue
    s = o['stats']
    mine = [str(s['apl']), str(s['move']), str(s['save']), str(s['wounds'])]
    if [x.replace('"', '').replace('+', '') for x in mine] != [x.replace('"', '').replace('+', '') for x in c['stats'][:4]]:
        report['stats'].append({'op': o['name'], 'data': mine, 'pdf': c['stats'][:4]})
    pdfw = {}
    for nm, atk, hit, dmg, wr in c['weapons']:
        pdfw[wnorm(nm)] = (atk, hit, dmg, sorted(wnorm(x) for x in wr.split(',') if x.strip() and x.strip() != '-'))
    for w in o['weapons']:
        for p in w['profiles']:
            key = wnorm(w['name'] + (f" ({p['name']})" if p['name'] else ''))
            alt = key
            pw = pdfw.get(key) or pdfw.get(alt) or next((v for k, v in pdfw.items() if k.startswith(wnorm(w['name'])) and (not p['name'] or p['name'].lower() in k)), None)
            if not pw:
                report['weapons'].append({'op': o['name'], 'weapon': key, 'issue': 'нет в PDF', 'pdf': list(pdfw)}); continue
            mineR = expand(p['rules'] or '')
            if (p['atk'], p['hit'], p['dmg']) != pw[:3] or mineR != pw[3]:
                report['weapons'].append({'op': o['name'], 'weapon': key, 'data': [p['atk'], p['hit'], p['dmg'], mineR], 'pdf': [*pw[:3], pw[3]]})
print(json.dumps(report, ensure_ascii=False, indent=1))
