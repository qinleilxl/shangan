"""Build a local, read-only study bank from ERRRC/kaogong-shuati and xingcezhenti."""
import hashlib
import html
import json
import os
import re
import sqlite3
import string
import unicodedata
from collections import Counter, defaultdict
from functools import lru_cache
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

from audit import audit, stated_answers
import supplement
import essay_archive
import extra_papers
import xingce_2027
import shenlun_2027

DATA = Path(__file__).resolve().parents[1] / 'data'
FORMULAS = DATA / 'xingce' / '90-图片' / '公式图'
FIGURES = DATA / 'tarzan-img'
EXTRA_FIGURES = DATA / 'xingce' / '90-图片' / '题目图'
REGIONS = ('北京 天津 河北 山西 内蒙古 辽宁 吉林 黑龙江 上海 江苏 浙江 安徽 福建 江西 山东 '
           '河南 湖北 湖南 广东 广西 海南 重庆 四川 贵州 云南 西藏 陕西 甘肃 青海 宁夏 新疆').split()
REGION = re.compile('|'.join(REGIONS))
TOPICS = ('政治理论', '常识判断', '言语理解与表达', '数量关系', '判断推理', '资料分析')
SOURCE_NAMES = {'公务员·行测': '行测', '公务员·申论': '申论', '事业编·职测': '职测', '事业编·综应': '综应'}
DURATION = {'行测': 120, '职测': 90, '申论': 150, '综应': 120}
# PDF text contains Kangxi radicals, which otherwise break Chinese searching and fonts.
RADICALS = {c: unicodedata.normalize('NFKC', chr(c)) for c in range(0x2E80, 0x2FE0)}
RADICALS.update(str.maketrans('⻓⻔⻅⻢⻩⻛⻋⻚⻥⻝⻘⻦⻰⻮⻳⻤⻨⻉⻙⻜⻆⻬⻧⻠⺠⻄⺟⻣⻁', '长门见马黄风车页鱼食青鸟龙齿龟鬼麦贝韦飞角齐卤饣民西母骨虎'))
BAD_MATERIAL = re.compile(r'^(?:（?材料[一二三四五六七八九\d]*）?)?[（(【\[]?(?:暂无|缺失|材料缺失|资料缺失|此处缺失|略|不详|缺|缺图|图片缺失|材料暂缺)[。)）】\]]?$')
IMG = re.compile(r'^/api/tarzan/images/([\w.-]+\.(?:png|jpe?g|webp|gif|jfif|bmp))$', re.I)
FORMULA = re.compile(r'^latex=([-_a-zA-Z0-9%=+.]+)$')
SAFE_TAGS = {'p', 'b', 'u', 'strong', 'em', 'i', 'sub', 'sup', 'table', 'thead', 'tbody', 'tr', 'th', 'td'}
ANSWER_CLUE = re.compile(r'(?:故(?:本题)?正确答案(?:为|是)|【(?:参考|正确)?答案】[：:]?)\s*([A-F](?:[、,，和及与 ]?[A-F]){0,5})')
UNAVAILABLE = re.compile(r'^(?:本题(?:已)?(?:缺失|暂缺|缺|略去)|(?:因.+)?题目缺失|题干缺失|暂缺|缺失|略|缺)[。！.!]?$')
MATERIAL_REF = re.compile(r'\[materialid\](\d+)\[/materialid\]', re.I)
# In these papers the source PDF extraction merged adjacent materials. Split only
# at checked text boundaries, keeping all source text and its original order.
SPLIT_AT = {
    (4338143, '材料2'): '近年来，S县乘着新时代改革东风',
    (7869280, '材料3'): '原价50元的蛋糕特价10元3份',
    (201727, '材料3'): '采摘、装篓、运送……新民镇',
}
# Material IDs are opaque, not ordinal numbers. Checked by comparing the topics,
# quotations, places and tasks in each recent Chongqing essay with its materials.
CQ_REFS = {
    7142732: [1,2,3,4], 5942124: [1,2,3,4], 7142731: [1,2,3,4],
    6429593: [1,2], 5010788: [1,2,3,4], 4019011: [1,2,3,4], 4716657: [1,2,3],
    6429595: [1,3,4], 4338143: [1,2,3,4], 7869280: [1,2,3,4], 7394157: [1,2,3,4],
    6429589: [1,4,2], 216844: [1,2,3,4], 222767: [1,2,3,4], 6444033: [1,2,3,4],
    219674: [2,3,4], 201727: [1,2,3,4], 181959: [1,2,3,5],
}
# Some mixed sections are misclassified as material-based only because the
# prompt mentions a year or a percentage. These are standalone questions.
STANDALONE = {
    '数量关系': {43117, 412123, 2343374, 2343453, 3698405},
    '判断推理': {2262039, 2261989, 2451034, 2451044, 2451039, 2750622, 2750653},
    '常识判断': {2271285, 2271286, 2271287, 2343358, 2343379, 2343395, 2343422, 2343426, 2343466, 2343475},
    '言语理解与表达': {2271350},
}
SCHEMA = '''
PRAGMA foreign_keys=ON;
CREATE TABLE papers(
 id TEXT PRIMARY KEY, title TEXT NOT NULL, region TEXT NOT NULL,
 year INTEGER NOT NULL, subject TEXT NOT NULL, count INTEGER NOT NULL,
 minutes INTEGER NOT NULL, originalCount INTEGER NOT NULL, category TEXT NOT NULL,
 timingEstimated INTEGER NOT NULL, shared INTEGER NOT NULL
);
CREATE TABLE questions(
 id TEXT PRIMARY KEY, paper TEXT NOT NULL REFERENCES papers(id),
 num INTEGER NOT NULL, topic TEXT NOT NULL, stem TEXT NOT NULL, options TEXT NOT NULL,
 answer TEXT NOT NULL, analysis TEXT NOT NULL, material TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('single','multi','essay')), qid INTEGER NOT NULL,
 subtopic TEXT NOT NULL, originalNum INTEGER NOT NULL, materialId TEXT, UNIQUE(paper,num)
);
CREATE TABLE excluded(paper TEXT, title TEXT, originalNum INTEGER, qid INTEGER, reason TEXT NOT NULL);
'''


def connect(name):
    db = sqlite3.connect((DATA / name).as_uri() + '?immutable=1&mode=ro', uri=True)
    db.row_factory = sqlite3.Row
    if db.execute('PRAGMA quick_check').fetchone()[0] != 'ok':
        raise RuntimeError(f'{name} 未通过 SQLite 完整性检查')
    return db


def location(p):
    cat, title = p['category'], p['name']
    shared = '/' in title and len(set(REGION.findall(title))) > 1
    if cat == '国考':
        return '国考', False
    if '重庆' in title or cat == '重庆':
        return '重庆', shared
    if cat in ('深圳市考', '广州市考', '深圳', '广州'):
        return '广东', False
    if cat == '新疆兵团':
        return '新疆', False
    if shared or '全国事业单位联考' in title or cat.startswith('联考'):
        return '联考', True
    if cat in REGIONS:
        return cat, False
    province = REGION.search(title)
    return (province.group() if province else '联考'), shared


@lru_cache(maxsize=None)
def image_source(url):
    url = re.sub(r'^(?:(?:http:)?//)', 'https://', url)
    parsed = urlsplit(url)
    figure = IMG.fullmatch(parsed.path)
    if figure:
        name = figure[1]
        if (FIGURES / name).is_file() or (EXTRA_FIGURES / name).is_file():
            return '/tarzan-img/' + name, False
    formula = FORMULA.fullmatch(parsed.query)
    if parsed.path.endswith('/formulas') and formula:
        key = hashlib.sha1(formula[1].encode()).hexdigest()[:16]
        name = f'formula-{key}.png'
        if (FORMULAS / name).is_file():
            return '/formula/' + name, True
        if parsed.netloc in ('fb.fenbike.cn', 'fb.fbstatic.cn'):
            return url, True
    if parsed.scheme == 'https' and parsed.netloc in ('fb.fenbike.cn', 'fb.fbstatic.cn') and figure:
        return url, False
    raise ValueError('无法还原配图')


class Markup(HTMLParser):
    """Keep meaningful typographic markup, never original arbitrary attributes."""
    def __init__(self):
        super().__init__()
        self.parts = []
        self.spans = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'img':
            src, formula = image_source(attrs.get('src') or '')
            alt = '公式' if formula else '试题配图'
            self.parts.append(f'<img src="{html.escape(src)}" alt="{alt}">')
        elif tag == 'br' or tag in SAFE_TAGS:
            self.parts.append(f'<{tag}>')
        elif tag == 'span':
            self.spans.append('underline' in (attrs.get('style') or ''))
            if self.spans[-1]:
                self.parts.append('<u>')

    def handle_endtag(self, tag):
        if tag in SAFE_TAGS:
            self.parts.append(f'</{tag}>')
        elif tag == 'span' and self.spans and self.spans.pop():
            self.parts.append('</u>')

    def handle_data(self, data):
        self.parts.append(html.escape(data, quote=False))


def markup(value):
    value = (value or '').strip()
    if '<' not in value:
        return html.escape(html.unescape(value), quote=False).replace('\n', '<br>')
    parser = Markup()
    parser.feed(value)
    parser.close()
    return ''.join(parser.parts).strip()


def visible(value):
    return html.unescape(re.sub(r'<(?!img\b)[^>]*>', '', value)).strip()


def paper_materials(db):
    groups = defaultdict(list)
    missing = set()
    for row in db.execute('SELECT * FROM materials ORDER BY paperId,idx'):
        pid = row['paperId']
        body = (row['text'] or '').translate(RADICALS).strip()
        if not body or BAD_MATERIAL.fullmatch(body) or '（缺失）' in body or '材料缺失' in body:
            missing.add(pid)
        heading = row['title']
        anchor = SPLIT_AT.get((pid, heading))
        if anchor:
            if body.count(anchor) != 1:
                raise ValueError(f'材料切分位置发生变化 {pid}')
            before, after = body.split(anchor)
            groups[pid].append((heading, before))
            heading = '材料' + str(int(heading[2:])+1)
            body = anchor + after
        groups[pid].append((heading, body))
    return {pid: parts for pid, parts in groups.items() if pid not in missing}


def prepare_essay(pid, questions, parts):
    if not parts:
        return '', {}
    blocks = []
    for heading, body in parts:
        text = ''.join('<p>' + html.escape(part) + '</p>' for part in body.splitlines() if part.strip())
        blocks.append(f'<p><strong>{html.escape(heading)}</strong></p>{text}')
    ids = list(dict.fromkeys(key for q in questions for key in MATERIAL_REF.findall(q['content'])))
    refs = {}
    if pid in CQ_REFS:
        ordinals = CQ_REFS[pid]
        if len(ids) != len(ordinals) or max(ordinals) > len(parts):
            raise ValueError(f'重庆材料引用发生变化 {pid}')
        refs = dict(zip(ids, map(str, ordinals)))
    elif len(ids) == len(parts) == 1 and parts[0][0] == '材料1':
        refs = {ids[0]: '1'}
    else:
        # Only bind an opaque citation to an explicit section when an exact,
        # distinctive quotation appears in that section and nowhere else.
        for q in questions:
            keys = set(MATERIAL_REF.findall(q['content']))
            if len(keys) != 1:
                continue
            quotes = re.findall(r'“([^”\n]{7,80})”', MATERIAL_REF.sub('', q['content']))
            matches = {title for title, text in parts if any(quote in text for quote in quotes)}
            if len(matches) == 1:
                refs[next(iter(keys))] = matches.pop().removeprefix('材料')
    suspect = any(not re.search(r'[。？！…；、：)）”’】」』》!.?]$', body.strip()) for _,body in parts)
    if suspect or len(ids) > len(parts):
        blocks.insert(0, '<p><strong>材料提醒</strong>　来源文本可能有截断或合并，作答时请结合全卷核对。</p>')
    return ''.join(blocks), refs


def choices(q):
    options = json.loads(q['options'] or '[]')
    if not options and q['type'] in (3, 5):
        options = ['正确', '错误']
    # The original data sometimes pads four-option questions with an empty fifth slot.
    if len(options) == 5 and options[-1] == '':
        options.pop()
    if not 2 <= len(options) <= 26 or not all(isinstance(opt, str) for opt in options):
        raise ValueError('选项格式异常')
    options = [markup(option) for option in options]
    # “缺失” is itself a legitimate word choice in these vocabulary questions.
    vocabulary = q['questionId'] in (14915, 2616062)
    if any(not visible(o) or (not vocabulary and UNAVAILABLE.fullmatch(visible(o))) or
           '题目缺失在所难免' in o or '正确答案默认' in o for o in options):
        raise ValueError('选项缺失')
    raw = (q['answer'] or '').strip()
    if re.fullmatch(r'\d+(?:\s*,\s*\d+)*', raw):
        indices = list(map(int, raw.split(',')))
    elif raw.startswith('['):
        indices = list(map(int, json.loads(raw)))
    elif not raw and q['answerIndex'] is not None and q['answerIndex'] >= 0:
        indices = [q['answerIndex']]
    else:
        raise ValueError('缺少可判分答案')
    if not indices or len(indices) != len(set(indices)) or min(indices) < 0 or max(indices) >= len(options):
        raise ValueError('答案超出选项范围')
    if q['answerIndex'] is not None and q['answerIndex'] >= 0 and indices != [q['answerIndex']]:
        raise ValueError('答案索引冲突')
    answer = ''.join(string.ascii_uppercase[i] for i in sorted(indices))
    # Type 3 permits one or more answers. Do not reveal which by changing the control.
    kind = 'multi' if len(indices) > 1 or (q['type'] in (2, 3) and len(options) > 2) else 'single'
    return options, answer, kind


def topic_for(q, key, index, subject):
    topic, sub = index.get(key, ('', ''))
    chapter = q['chapter'] or ''
    if subject == '综应':
        return sub or '综合应用能力', ''
    if subject == '申论':
        return topic or '作答要求', sub
    for name, ids in STANDALONE.items():
        if q['questionId'] in ids:
            return name, ''
    # Use the actual paper section for papers, and the finer index for mixed sections.
    if chapter in TOPICS:
        return chapter, sub if topic == chapter else ''
    if topic in TOPICS:
        return topic, sub
    for pattern, label in [('政治', '政治理论'), ('资料', '资料分析'), ('言语|阅读', '言语理解与表达'),
                           ('推理|定义判断|逻辑判断', '判断推理'), ('数|运算', '数量关系'),
                           ('常识|基础知识|科学|综合分析能力', '常识判断')]:
        if re.search(pattern, chapter):
            return label, ''
    raise ValueError('题型无法归类')


def build():
    source, idx, mats = map(connect, ['tiku.db', 'tiku-index.db', 'materials.db'])
    categories = {(r['subject'], r['question_id']): (r['category'], r['sub'])
                  for r in idx.execute('SELECT * FROM question_categories')}
    groups = {(r['subject'], r['question_id']): r['material_id']
              for r in idx.execute('SELECT * FROM q_material_map WHERE material_id IS NOT NULL')}
    material = {(r['subject'], r['material_id']): r['content'] for r in idx.execute('SELECT * FROM q_materials')}
    essay_text = paper_materials(mats)
    additional = supplement.load()
    temp = DATA / f'bank.{os.getpid()}.db'
    out = sqlite3.connect(temp)
    out.executescript(SCHEMA)
    excluded = Counter()
    for p in source.execute('SELECT * FROM papers ORDER BY id'):
        pid, title, full = p['id'], p['name'], p['subjectName']
        year = int(re.search(r'20\d{2}', title)[0])
        subject = SOURCE_NAMES[full]
        essay = subject in ('申论', '综应')
        region, shared = location(p)
        estimated = not p['time'] or p['time'] < 1200
        minutes = DURATION[subject] if estimated else round(p['time'] / 60)
        items = []
        rows = source.execute('SELECT * FROM questions WHERE paperId=? ORDER BY id', (pid,)).fetchall()
        essay_body, refs = prepare_essay(pid, rows, essay_text.get(pid)) if essay else ('', {})
        extra = supplement.align(p, rows, essay_text.get(pid, []), refs, additional)
        if extra:
            essay_body = extra[0]
        for original, q in enumerate(rows, 1):
            qid = q['questionId']
            key = (full, qid)
            try:
                stem = MATERIAL_REF.sub(lambda m: refs.get(m[1], '〔序号待核〕'), markup(q['contentHtml'] or q['content']))
                plain = visible(stem)
                if not plain or UNAVAILABLE.fullmatch(plain) or '全力搜集' in plain or '题目缺失，全力' in plain:
                    raise ValueError('题干缺失')
                if ANSWER_CLUE.search(plain):
                    raise ValueError('题干含答案提示')
                topic, sub = topic_for(q, key, categories, subject)
                if essay:
                    if q['type'] < 20:
                        options, answer, kind = choices(q)
                    else:
                        options, answer, kind = [], markup(q['answer']), 'essay'
                    body = essay_body
                    group_id = f'paper-{pid}'
                    if not body:
                        raise ValueError('主观题材料缺失或不完整')
                else:
                    options, answer, kind = choices(q)
                    mid = groups.get(key)
                    body = markup(material.get((full, mid)))
                    group_id = f'{subject}-{mid}' if body else None
                    if (q['material'] or topic == '资料分析') and not visible(body):
                        raise ValueError('材料题缺少材料')
                analysis = markup(q['analysisHtml'] or q['analysis'])
                if extra and kind == 'essay':
                    answer, explanation = extra[1][original-1]
                    analysis = explanation or analysis
                if kind != 'essay' and (stated := stated_answers(analysis)) and answer not in stated:
                    analysis = ('<p><strong>答案存疑</strong>　来源答案与解析中的结论不一致。'
                                '本题按来源答案判分，请结合原题核对。</p>') + analysis
                items.append((f'{pid}-{qid}', str(pid), len(items)+1, topic, stem,
                              json.dumps(options, ensure_ascii=False, separators=(',', ':')),
                              answer, analysis, body, kind, qid, sub, original, group_id))
            except ValueError as exc:
                out.execute('INSERT INTO excluded VALUES(?,?,?,?,?)', (str(pid), title, original, qid, str(exc)))
                excluded[str(exc)] += 1
        if not items:
            continue
        out.execute('INSERT INTO papers VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                    (str(pid), title, region, year, subject, len(items), minutes,
                     p['questionCount'], p['category'], int(estimated), int(shared)))
        out.executemany('INSERT INTO questions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', items)
    essay_archive.add(out)
    extra_papers.add(out)
    xingce_2027.add(out)
    shenlun_2027.add(out)
    out.executescript('''
        CREATE INDEX papers_filter ON papers(subject,region,year);
        CREATE INDEX questions_topic ON questions(topic,subtopic,paper);
        CREATE INDEX questions_source ON questions(qid);
        CREATE INDEX questions_group ON questions(materialId);
        ANALYZE;
    ''')
    out.close()
    print('隔离原因', dict(excluded))
    report = audit(temp)
    temp.replace(DATA / 'bank.db')
    (DATA / 'coverage.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


if __name__ == '__main__':
    build()
