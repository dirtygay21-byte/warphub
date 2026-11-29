#!/usr/bin/env python3
"""Проверка: внесены ли в данные команды все правки из Update Log PDF GW (цитаты ‘…’).
usage: errata.py <team.json> <pdf-raw.txt>  -> JSON список не найденных фрагментов"""
import json, re, sys
sys.path.insert(0, __file__.rsplit('/', 1)[0])

team = json.load(open(sys.argv[1]))
raw = open(sys.argv[2]).read()

CONTR = [(r"\bit's\b", 'it is'), (r"\bthat's\b", 'that is'), (r"\bthey're\b", 'they are'), (r"\byou've\b", 'you have'),
         (r"\bcan't\b", 'cannot'), (r"\bwon't\b", 'will not'), (r"\b(\w+)n't\b", r'\1 not'), (r"\byou're\b", 'you are')]
def norm(s):
    s = s.replace('\r', ' ').replace('’', "'").replace('‘', "'").replace('“', '"').replace('”', '"')
    s = re.sub(r'\*\*|\|', ' ', s)
    s = re.sub(r'\b1d(3|6)\b', r'd\1', s, flags=re.I)
    s = s.lower()
    for a, b in CONTR: s = re.sub(a, b, s)
    s = re.sub(r"[^a-z0-9+\"/ ]", ' ', s)
    s = re.sub(r'\b(\d+)\s*"', r'\1"', s)
    return ' '.join(w for w in s.split() if w not in ('a', 'an', 'the'))

i = raw.find('UPDATE LOG')
log = raw[i:]
# конец лога — начало раздела оперативников/правил после лога
m = re.search(r'\n[A-Z][A-Z\-’\' ]+ OPERATIVES\n', log[200:])
if m: log = log[:200 + m.start()]

texts = []
def walk(o):
    if isinstance(o, dict):
        for k, v in o.items():
            if k in ('text', 'description', 'composition') and isinstance(v, str): texts.append(v)
            elif k == 'rules' and isinstance(v, str): texts.append(v)
            else: walk(v)
    elif isinstance(o, list):
        for v in o: walk(v)
walk(team)
hay = norm(' '.join(texts))

out = []
for q in re.finditer(r'‘([^‘]+?)’[\.\)]?\s*(?:\n|$)', log):
    body = q.group(1)
    ctx = log[max(0, q.start() - 300):q.start()]
    head = [l for l in ctx.split('\n') if re.match(r"^[A-Z0-9][A-Z0-9 ,&’'\.\-!\*]{5,}$", l.strip())]
    for frag in re.split(r'\[(?:…|\.\.\.)\]', body):
        f = norm(frag)
        if len(f.split()) < 5: continue
        if f not in hay:
            # допускаем мелкие расхождения: ищем по 6-словным кускам
            ws = f.split(); chunks = [' '.join(ws[j:j + 6]) for j in range(0, max(1, len(ws) - 5), 3)]
            found = sum(1 for c in chunks if c in hay) / len(chunks)
            if found < 0.8:
                out.append({'where': head[-1].strip() if head else '?', 'found': round(found, 2), 'text': ' '.join(frag.split())})
print(json.dumps({'team': team['id'], 'missing': out}, ensure_ascii=False, indent=1))
