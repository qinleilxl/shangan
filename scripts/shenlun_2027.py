"""Offline import of the reviewed 2027 essay papers. Never put prompt-only rows in exams."""
import hashlib
import html
import json
from pathlib import Path
import re

CACHE = Path(__file__).resolve().parents[1] / 'data' / 'shenlun-2027'
PREFIX = 'sl27-'
PAPERS = {
    'gd2': ('申论二（乡镇）', 7, (4, 6, 0), (20, 30, 50), 3),
    'gdzf': ('行政执法卷', 3, (1, 2, 3), (15, 20, 30), 1),
    'gdga': ('公安卷', 3, (1, 2, 3), (20, 20, 20), 1),
}
DIGESTS = {
    'edition.json': '38161eafbe6e0ec5ab2ac4779ca2b611631ddce104b2f20b3f81e957caf9a900',
    'review.csv': 'b606c4acaf4a1d44f9d486ece7ad61e5e0ce87dd5075ace3fd0901a2083765e2',
    'prompts.md': 'a4ae493becad568e1ef8211c4feb36d625939265b06cd2eeac0edd3117a35d54',
}


def checked(name):
    raw = (CACHE / name).read_bytes()
    if hashlib.sha256(raw).hexdigest() != DIGESTS[name]:
        raise ValueError('申论数据变动，请复核来源和题目 ' + name)
    return raw


def sources(pid):
    k = pid.removeprefix(PREFIX)
    paper = json.loads(checked('edition.json'))[k]
    count = PAPERS[k][-1]
    note = '3 题均附同卷参考作答' if count == 3 else '仅第 1 题附同卷参考作答，收录公开页面的主观题部分'
    return [paper['source'], paper['url'], paper['source'], paper['url'], note + '。审题提示由本项目整理。']


def paragraphs(lines):
    return ''.join('<p>' + html.escape(s, quote=False) + '</p>' for s in lines)


def add(db):
    if not (CACHE / 'edition.json').is_file():
        return
    items = json.loads(checked('edition.json'))
    if set(items) != set(PAPERS):
        raise ValueError('2027 申论卷清单与核对表不同')
    for k, paper in items.items():
        label, count, links, scores, refs = PAPERS[k]
        pid = PREFIX + k
        title = f'2027年广东省公务员录用考试《申论》题（{label}，主观题回忆版）'
        materials = paper['materials']
        questions = paper['questions']
        if paper['title'] != label or len(questions) != 3 or len(materials) != count:
            raise ValueError('申论卷名、材料或题数错误 ' + pid)
        if any(not block or sum(map(len, block)) < 300 for block in materials):
            raise ValueError('申论材料不完整 ' + pid)
        body = ''.join(f'<p><strong>材料{i}</strong></p>' + paragraphs(block)
                       for i, block in enumerate(materials, 1))
        db.execute('INSERT INTO papers VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                   (pid, title, '广东', 2027, '申论', 3, 150, 3, '广东', 0, 0))
        for n, q in enumerate(questions, 1):
            numbers = list(map(int, re.findall(r'材料(\d+)', q['stem'])))
            if (numbers != ([links[n-1]] if links[n-1] else []) or
                    f'（{scores[n-1]}分）' not in q['stem'] or '字' not in q['requirement'] or
                    bool(q['ref']) != (n <= refs)):
                raise ValueError(f'申论题目、分值或对应材料有误 {pid} {n}')
            stem = paragraphs([q['stem'], q['requirement']])
            ref = paragraphs(['非官方参考作答 · ' + paper['source'], *q['ref']]) if q['ref'] else ''
            note = paragraphs(['审题提示 · 上岸手记', q['tip']])
            qid = -int(hashlib.sha256(f'{pid}:{n}'.encode()).hexdigest()[:12], 16)
            db.execute('INSERT INTO questions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                       (f'{pid}-{n}', pid, n, '作答要求', stem, '[]', ref, note, body,
                        'essay', qid, '', n, 'paper-' + pid))
    print('2027 申论已收录 3 套主观题、9 题次、13 则材料，题干缺材料的 24 题另列。')
