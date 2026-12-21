"""Optional, offline-only import of the reviewed personal 2027 行测 snapshot."""
import hashlib
import html
import json
from pathlib import Path
import re

DATA = Path(__file__).resolve().parents[1] / 'data'
CACHE = DATA / 'xingce-2027'
SNAPSHOT = 'b0309babee42cd73644de51f786c9d4d88c1bcd701bf0d3a89084d5294b500e2'
REVIEW = '621bd4ae4877f5a5d5ff6e6dc5deb603b136b08d833e25b42d96d76452a12131'
# Stable IDs use the source paper and original number, never the compacted ordinal.
PAPERS = {
    'fs': ('国考', '副省级', 135, set(), 10693, 91847921),
    'ds': ('国考', '地市级', 130, set(), 10694, 91847923),
    'zf': ('国考', '行政执法', 130, {84}, 10687, 91847924),
    'za': ('浙江', 'A卷', 120, {41, 88, 100, 102}, 10714, None),
    'zb': ('浙江', 'B卷', 115, {41, 83, 95, 97}, 10713, None),
    'zc': ('浙江', 'C卷', 110, {41, 78, 90, 92}, 10707, None),
}
PREFIX = 'xc27-'
IMAGE = re.compile(r'§([0-9a-f]{16})§')


def sources(pid):
    region, _, _, _, article, ref = PAPERS[pid.removeprefix(PREFIX)]
    if region == '国考':
        extra = ['夜雨聆风学习网', f'https://www.yeyulingfeng.com/wendang/{ref}.html',
                 '非官方参考答案，含按题面核对的跨卷同题。详见 2027 行测逐题核对表。']
    else:
        extra = ['上岸君学长（新浪）', 'https://www.sina.cn/news/detail/5373241382410437.html',
                 '浙江 A 卷参考答案，B/C 同题按内容对应，末题据材料计算。']
    return ['爱真题', f'https://www.aipta.com/article/{article}.html', *extra]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def install_image(name, expected):
    raw = (CACHE / 'raw' / (name + '.png')).read_bytes()
    if digest(raw) != expected:
        raise ValueError('2027 题图校验失败 ' + name)
    if raw.startswith(b'\x89PNG\r\n\x1a\n'):
        ext = 'png'
    elif raw[:4] == b'RIFF' and raw[8:12] == b'WEBP':
        ext = 'webp'
    else:
        raise ValueError('未知题图格式 ' + name)
    path = DATA / 'tarzan-img' / f'xc27-{expected}.{ext}'
    if not path.exists():
        path.write_bytes(raw)
    if digest(path.read_bytes()) != expected:
        raise ValueError('本机已存在损坏的配图 ' + path.name)
    return f'<img src="/tarzan-img/{path.name}" alt="试题配图">'


def add(out):
    path = CACHE / 'edition.json'
    if not path.exists():
        return
    data = path.read_bytes()
    if digest(data) != SNAPSHOT:
        raise ValueError('2027 行测快照已变化，须重新核对题面与答案')
    snapshot = json.loads(data)
    if [p['code'] for p in snapshot['papers']] != list(PAPERS):
        raise ValueError('2027 行测卷清单异常')
    images = {}
    shared = {}

    def render(text):
        def image(m):
            name = m[1]
            if name not in images:
                images[name] = install_image(name, snapshot['assets'][name])
            return images[name]
        value = IMAGE.sub(image, html.escape(text, quote=False)).replace('\n', '<br>')
        if '§' in value:
            raise ValueError('2027 行测图片标记异常')
        return value

    for paper in snapshot['papers']:
        code = paper['code']
        region, label, count, skipped, article, _ = PAPERS[code]
        pid = PREFIX + code
        exam = '国家' if region == '国考' else '浙江省'
        title = f'2027年{exam}公务员录用考试《行测》题（{label}，考生回忆版）'
        if [q['num'] for q in paper['questions']] != list(range(1, count + 1)):
            raise ValueError('2027 行测原题序异常 ' + pid)
        rows = []
        for q in paper['questions']:
            n = q['num']
            qid = -(202700000 + (article - 10600) * 1000 + n)
            if bool(q['reason']) != (n in skipped):
                raise ValueError('2027 行测隔离清单不匹配 ' + pid)
            if q['reason']:
                out.execute('INSERT INTO excluded VALUES(?,?,?,?,?)', (pid, title, n, qid, q['reason']))
                continue
            stem, body = render(q['stem']), render(q['material'])
            opts = tuple(render(s) for s in q['options'])
            key = q['answer']
            if not stem or not all(opts) or len(opts) != 4 or len(set(opts)) != 4 or not re.fullmatch('[A-D]', key):
                raise ValueError(f'2027 题面异常 {pid} 第 {n} 题')
            # Only literally identical questions (including figures and order) share a practice ID.
            qid, previous = shared.setdefault((stem, opts, body), (qid, key))
            if previous != key:
                raise ValueError(f'2027 同题异答 {pid} 第 {n} 题')
            mid = pid + '-' + digest(body.encode())[:16] if body else None
            rows.append((f'{pid}-{n}', pid, len(rows)+1, q['topic'], stem,
                         json.dumps(opts, ensure_ascii=False, separators=(',', ':')), key,
                         render(q['analysis']), body, 'single', qid, q['subtopic'], n, mid))
        out.execute('INSERT INTO papers VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                    (pid, title, region, 2027, '行测', len(rows), 120, count, region, 0, 0))
        out.executemany('INSERT INTO questions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', rows)
    print(f'2027 行测已核对 {len(PAPERS)} 套，按完整题面去重 {len(shared)} 题，本地配图 {len(images)} 张')
