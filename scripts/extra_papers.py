"""Fill three confirmed gaps in the 2022–2026 provincial exam bank, for personal study."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha1, sha256
from pathlib import Path
from urllib.parse import quote
import html
import json
import posixpath
import re
import subprocess

from supplement import COMMIT

DATA = Path(__file__).resolve().parent.parent / 'data'
CACHE = DATA / 'extra'
FIGURES = DATA / 'tarzan-img'
# Counts describe the numbered source positions. The 2025 Beijing source is a partial recall.
SOURCES = {
    '北京-2024': ('19635eca70351c8861e65d4677bf436672b6becd27c1535a65867cb0ca4f5a32', 135,
                '2024年北京市各级机关录用公务员考试《行测》题（第三方整理版）'),
    '北京-2025': ('b3777ba5fa3caa22854661985e803e8472a7ad2b87a9b1ff2513146a8fecc855', 93,
                '2025年北京市公务员录用考试《行测》题（考生回忆版·节选）'),
    '宁夏-2026': ('689abadef093821a1004b0efc170345e78210e725d4776191fee6a6ec44210e0', 120,
                '2026年宁夏公务员录用考试《行测》题（网友回忆版）'),
}
# Git blob IDs from the three image directories at COMMIT, in document order.
BLOBS = [
    'c7b42207e30c38ba7ec5001c596254165ab87b72',
    'd82dc28e3a8fb4d1ef9d48d2fdf208f83da8d6b6',
    '045001d0387aa3f28d5f78ff82dbe0c871202a68',
    '0e9c65600e61c49a20f235f1e2cb7221dc45cd0b',
    'b012b472da6d9899c880b3d8e2f50769fe7b6c45',
    '89bd548a2489215a7b5953910af1700990f4b483',
    'b0d63d2ec9818d4b8e780f5b1edc0a491da8d414',
    'b480155b576f7ef55aa3b442d51c68a16a402f03',
    '51ffa9537f4a897f7036821251fc3493aa7be875',
    '1ccdba73cf377b15a91be0028784bb068c939cde',
    '489703360c5c9b99145ef6783f81b075186b47ee',
    '7df42dc5ff4b57789db81f6bd9d85e4e1752c858',
    '150fd0de6dae83dfad91d739ad4158c9b011e5d3',
    '16855ce6a4e7a797350905ef7a75f5fb2a3c9afb',
    '5f480818e1a6ac4122e30e52263c8a8dc1426397',
    'cd7f651f205987b9d20075021a08fbd8936a701d',
    '5a424a2435482c532480c3c260b503a0fce3784e',
    '0778eddf59ccf47a3aee2a904f1dfe745953cb47',
    '17db8117596d72c0818b3e945076aaa693853207',
    '15ab36384e5794ab294b27cdd099ac88fd78de8c',
    'bb48e226714ffae5aee11ff1dfd292e30c877b04',
    'da73b9bf815df1b7f8dd6443b112bdb45359eca2',
    '0a46be5fda52353a7b3b233d7ad4d570e35cfa26',
    'e7b79929b10b22d14818bb9dff6aeafca736a7cc',
    '46d8009c2e3b6959ed1a76fc158511bf6de76d7d',
    '7a536efd306a81d0c03ad528305d68f55513c044',
    '92f46a89f63844ccc42ea437da19076b4d360e5a',
    'c40df14909965f3ced0ce9482730f3b0d154bc12',
    '638e7a916acff1936c8ff15e98b9b8c42b4fd1c4',
    'd465b533b40dc9045a66ff1e4d63ee8c30633aad',
    'ecb8b208954bd2d1deea5a4557fb9c97e019fbfd',
    'a1bca8baaec395a5639e15f2d8ccd264c42ab916',
    '124ff9a339b53ce28ab5f29588580e6fbf6a3e0c',
    'a7fc06d58c768d19a18212675a4fb52ec93ef574',
    '7a7c4eb7f36e22f4d9a6aff64369b0b3602ef1a1',
    '5abe986a5dce190d0bb8c6737c36f108de9de220',
    '7f415b3e44cfc3dd0cd3efbfaf5b5cf0af378598',
    'b98dfe940fa07505d98b5b0dd331f661dd3ee732',
    '97a7adc910d87bf7cf70045c63433ae6fa04b6d0',
    'b89821e2e63a756d6f03d82e1a4b71ee520faa4d',
    'a5aba9f7beb40dcd646da40b48111d056658eddd',
    '89868b4784687b1257ef80efc56ced5298f5d6cf',
    '346547c942d10e7bd38303dd7585afecefe1a3f6',
    'd6a55631e98cdd70a37a0a11d997d796d1c72fa8',
    'ebbc7f40795dd4f0e1c63502bbf87088992c219f',
    '1ec13fa9b0a437250a9a3fc969387644ca459d5b',
    '110ee44fe7ebbfb2bef5f19a48cc3323bfa8c3f3',
    '241943c2db84f0fb36ed9e9ca5e416d9c8d19865',
    'f9447c5daf290e44b9df9408872c2fbfbc703db4',
    'ab79bc1bbf98d92e1e399e6838b5a41a41520f26',
    '8879cb6b1f31d31e6b276e192433052a57e76e31',
    '7c31e6e5c72716b20714e3278eee077951060931',
    'cb2ee17b34d31e7f8ea21ade3402b113be77ebec',
    '3be7f9ebf78f40acdc7c5b7d94935e0cf6875aeb',
    'df3d37627b453ad46ad9521eec4a98be39a0d6aa',
    '8d999835125fa6e81f93bb09fa6d150aedc49429',
    '922ec603029dc922a9461a937fa826330279dd40',
    'ee3d2aebb5101d04423307121125601a3205bc21',
    '0eef1666baf9f4bd5d8ba4d9eaf6ef860a92bcd7',
    '979892d6062f3069f673a0b2c10764ea7854bffd',
    '1e7705db9c4408e59fdad8bf45402d2c957f8575',
    '69372c0fbbf4dc60dcaafdda20ce0f223ac026af',
    '6f0b60ba91465cff9cbccf189be7a9ef470fdebf',
    '6f0eabb654e93c357b58a03317f3ef84e2c477e1',
    '86011bbad91140aa53565e02a5c61da0446a146c',
    '3efd0ae7c306e73cb3a81fa11e224332e23e4431',
    '5d30bc181ab67656bd928a6a8002424b19568eaf',
    '1f5d16711cd194cfb0c778a359a204a4d964bd1f',
    'bdd7cc25c9e8ba8a732f47d032b0ba3b7456c1ce',
    '5d06ff63f941a6124fadde351acdde9f6b268511',
]
IMAGE = re.compile(r'(?:!\[[^\]\n]*\]\(([^)]+)\)|<img src="([^"]+)"\s*/>)')
ROOT = 'https://raw.githubusercontent.com/ProfessorZhi/gwy-zhenti/' + COMMIT + '/'


def get(path, target, good):
    if target.is_file() and good(target.read_bytes()):
        return True
    tmp = target.with_suffix('.partial')
    try:
        subprocess.run(['curl', '--retry', '2', '--max-time', '40', '-fsSL', '--max-filesize', '4194304',
                        ROOT + quote(path), '-o', str(tmp)], capture_output=True, check=True)
        if good(tmp.read_bytes()):
            tmp.replace(target)
            return True
    except (OSError, subprocess.SubprocessError):
        pass
    print('未下载或校验未通过', path, flush=True)
    return False


def source(name):
    area, year = name.split('-')
    return f'省考/{area}/{year}/行测-统考.md'


def raw_markdown(name):
    path = CACHE / (name + '.md')
    if path.is_file():
        data = path.read_bytes()
        if sha256(data).hexdigest() == SOURCES[name][0]:
            return data.decode('utf8')
    return ''


def paths(text, name):
    prefix = posixpath.dirname(source(name))
    for match in IMAGE.finditer(text):
        rel = match[1] or match[2]
        path = posixpath.normpath(posixpath.join(prefix,rel))
        if not path.startswith(('图片/', prefix + '/图片/')) or not path.endswith(('.png','.bmp')):
            raise ValueError('非预期的配图路径')
        yield path


def actual_image(data):
    if data.startswith(b'\x89PNG\r\n\x1a\n') and data.endswith(b'IEND\xaeB\x60\x82'):
        return '.png'
    if data.startswith(b'BM') and int.from_bytes(data[2:6], 'little') == len(data):
        return '.bmp'
    if data.startswith(b'\xff\xd8\xff') and data.endswith(b'\xff\xd9'):
        return '.jpg'
    return ''


def blob(data):
    return sha1(f'blob {len(data)}\0'.encode() + data).hexdigest()


def cache():
    CACHE.mkdir(parents=True, exist_ok=True)
    FIGURES.mkdir(parents=True, exist_ok=True)
    entries = {}
    # Avoid shifting a checksum onto a later paper when an earlier file is unavailable.
    for name, (start, count) in zip(SOURCES, [(0,18), (18,22), (40,30)]):
        if not get(source(name), CACHE / (name + '.md'), lambda b: sha256(b).hexdigest() == SOURCES[name][0]):
            continue
        refs = list(paths(raw_markdown(name), name))
        if len(refs) != count:
            raise ValueError('配图清单发生变化')
        entries.update(zip(refs, BLOBS[start:start+count]))
    def fetch(item):
        path, digest = item
        cached = CACHE / digest
        if not get(path, cached, lambda b: blob(b) == digest and actual_image(b)):
            return None
        data = cached.read_bytes()
        filename = 'extra-' + sha256(data).hexdigest() + actual_image(data)
        target = FIGURES / filename
        if not target.is_file() or blob(target.read_bytes()) != digest:
            target.write_bytes(data)
        return path, filename
    with ThreadPoolExecutor(max_workers=6) as pool:
        files = dict(filter(None, pool.map(fetch, entries.items())))
    (CACHE / 'assets.json').write_text(json.dumps(files,ensure_ascii=False,indent=2),encoding='utf8')
    print(f'补充行测卷的配图校验通过 {len(files)}/{len(entries)}')


# Topic boundaries and ranges of shared reading materials in the pinned editions.
TOPICS = ('政治理论', '常识判断', '言语理解与表达', '数量关系', '判断推理', '资料分析')
ENDS = {
    '北京-2024': (0, 30, 60, 80, 115, 135),
    '北京-2025': (0, 11, 31, 51, 93, 93),
    '宁夏-2026': (16, 33, 55, 68, 100, 120),
}
GROUPS = {
    '北京-2024': ((27, 30), (51, 55), (56, 60), (116, 120), (121, 125), (126, 130), (131, 135)),
    '北京-2025': ((10, 11), (22, 26), (27, 31), (56, 58), (79, 80)),
    '宁夏-2026': ((101, 105), (106, 110), (111, 115), (116, 120)),
}
UNVERIFIED = {1, 6, 7, 8, 9, 15, 23, 25, 26, 27, 28, 31, 67, 68, 69, 70, 71, 78}
HEADING = re.compile(r'^#{2,3} (?:第 (\d+) 题|材料 (\d+))[^\n]*$', re.M)
OPTION = re.compile(r'^(?:- )?(?:\*\*)?([A-D])(?:\*\*)?\.[ \t]*', re.M)
KEY = re.compile(r'\*\*参考答案[^\n]+\n+([A-D])(?=\s|$)')
CHECK = re.compile(r'(?:故正确答案为|正确答案[：:]|因此，选择)\s*([A-D])(?=选项|[。！\s]|$)')


class Incomplete(ValueError):
    """Quarantine only the affected slot, preserving its source ordinal."""


def verified_assets(name, text):
    index = CACHE / 'assets.json'
    files = json.loads(index.read_text(encoding='utf8')) if index.is_file() else {}
    start = {'北京-2024': 0, '北京-2025': 18, '宁夏-2026': 40}[name]
    result = {}
    for ref, expected in zip(paths(text, name), BLOBS[start:]):
        filename = files.get(ref, '')
        if not re.fullmatch(r'extra-[a-f0-9]{64}\.(png|jpg|bmp)', filename):
            continue
        target = FIGURES / filename
        if target.is_file():
            data = target.read_bytes()
            if blob(data) == expected and filename == 'extra-' + sha256(data).hexdigest() + actual_image(data):
                result[ref] = filename
    return result


def render(value, name, assets, pdf_table=False):
    """Escape text before generating a small allowlist of formatting and local images."""
    def plain(s):
        s = s.replace(r'\~', '~').replace('&nbsp;', '\u00a0')
        s = re.sub(r'\\frac\{([^}]+)\}\{([^}]+)\}', r'(\1)/(\2)', s)
        s = re.sub(r'\\sqrt\{([0-9]+)\}', r'√\1', s).replace('$', '')
        s = re.sub(r'（ {5,}）', '（________）', s)
        return html.escape(s, quote=False).replace('&lt;ins&gt;', '<u>').replace('&lt;/ins&gt;', '</u>')

    def inline(line):
        parts, offset = [], 0
        for match in IMAGE.finditer(line):
            parts.append(plain(line[offset:match.start()]))
            ref = next(paths(match[0], name))
            if ref not in assets:
                raise Incomplete('补充来源的配图缺失或校验未通过')
            parts.append(f'<img src="/tarzan-img/{assets[ref]}" alt="试题配图">')
            offset = match.end()
        parts.append(plain(line[offset:]))
        return ''.join(parts)

    rows, result = [], []
    def flush():
        if rows:
            result.append('<table><tbody>' + ''.join(rows) + '</tbody></table>')
            rows.clear()

    for raw in value.strip().splitlines():
        line = raw.strip()
        if line.startswith('|') and line.endswith('|'):
            cells = [c.strip() for c in line[1:-1].split('|')]
            if all(re.fullmatch(':?-+:?', c) for c in cells):
                continue
        elif pdf_table and re.search(r'\S {2,}\S', line):
            cells = re.split(r' {2,}', line)
            if len(cells) == 2 and cells[0].startswith('播种面积'):
                cells.insert(0, '')
        else:
            flush()
            if line:
                result.append(inline(line))
            continue
        rows.append('<tr>' + ''.join('<td>' + inline(c) + '</td>' for c in cells) + '</tr>')
    flush()
    return '<br>'.join(result)


def parse_question(name, num, body, assets):
    if name == '北京-2025' and num in UNVERIFIED:
        raise Incomplete('补充来源标注题干与参考答案对应关系待核')
    if name == '北京-2025' and num in {56, 57, 58}:
        raise Incomplete('补充来源缺少共用图形操作规则')
    if '来源缺题，题位保留' in body:
        raise Incomplete('补充来源仅保留题位')
    prompt, _, detail = body.partition('<details>')
    detail = detail.partition('</details>')[0]
    key = KEY.search(detail)
    if not key or not detail.startswith(f'<summary>第 {num} 题 '):
        raise Incomplete('补充来源参考答案缺失或题号不符')
    fields = OPTION.split(prompt)
    if ''.join(fields[1::2]) != 'ABCD':
        raise Incomplete('补充来源选项缺失')
    stem, *options = [render(s, name, assets) for s in fields[::2]]
    if not stem or not all(options):
        raise Incomplete('补充来源题面缺失')
    if options in (list('ABCD'), ['如图所示'] * 4, ['如上图所示'] * 4) or all(x.startswith('见图') for x in options):
        if '<img ' not in stem:
            raise Incomplete('补充来源缺少图形选项')
        options = ['见图 ' + letter for letter in 'ABCD']
    analysis = re.split(r'\*\*(?:考点|来源)\*\*', detail.partition('**解析**')[2])[0].strip()
    if set(CHECK.findall(analysis)) - {key[1]}:
        raise Incomplete('补充来源解析与参考答案冲突')
    # Huatu text lost embedded formulae and some explanation diagrams in this edition.
    # Retain the verified prompt and answer, with no misleading incomplete explanation.
    if name == '北京-2025' and (32 <= num <= 51 or re.search('如图|下图|见图|图示|箭头所示', analysis)):
        analysis = ''
    point = re.search(r'\*\*考点\*\*：([^\n]+)', detail)
    return stem, json.dumps(options, ensure_ascii=False), key[1], render(analysis, name, assets), point[1].strip() if point else ''


def add(out):
    """Import cached, pinned sources only. The caller owns the transaction and indexes."""
    for name, (_, count, title) in SOURCES.items():
        region, year = name.split('-')
        text = raw_markdown(name)
        if not text or out.execute("SELECT 1 FROM papers WHERE subject='行测' AND region=? AND year=?",
                                   (region, int(year))).fetchone():
            continue
        code = {'北京': 11, '宁夏': 64}[region]
        pid = f'gwy-{code}-{year}'
        assets = verified_assets(name, text)
        headings = list(HEADING.finditer(text))
        materials, questions = {}, {}
        for i, heading in enumerate(headings):
            end = headings[i+1].start() if i+1 < len(headings) else len(text)
            body = text[heading.end():end].strip()
            if heading[1]:
                questions[int(heading[1])] = body
            else:
                materials[int(heading[2])] = re.sub(r'，(?:根据要求)?完成\d+--\d+题', '', body)
        if (list(questions) != list(range(1, count+1)) or
                list(materials) != list(range(1, len(GROUPS[name])+1))):
            raise ValueError('补充卷题位或材料序号异常 ' + name)
        items = []
        for num, body in questions.items():
            qid = -(int(year) * 100000 + code * 1000 + num)
            topic = next(t for t, end in zip(TOPICS, ENDS[name]) if num <= end)
            mid = next((i for i, (first, last) in enumerate(GROUPS[name], 1) if first <= num <= last), None)
            try:
                stem, options, answer, analysis, point = parse_question(name, num, body, assets)
                material = render(materials[mid], name, assets, name == '北京-2024' and mid in (4, 7)) if mid else ''
                if (mid or topic == '资料分析') and not material:
                    raise Incomplete('补充来源共用材料缺失')
            except Incomplete as exc:
                out.execute('INSERT INTO excluded VALUES(?,?,?,?,?)', (pid, title, num, qid, str(exc)))
                continue
            items.append((f'{pid}-{num}', pid, len(items)+1, topic, stem, options, answer, analysis, material,
                          'single', qid, point, num, f'{pid}-m{mid}' if mid else None))
        if items:
            out.execute('INSERT INTO papers VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                        (pid, title, region, int(year), '行测', len(items), 120, count, region, 1, 0))
            out.executemany('INSERT INTO questions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', items)


if __name__ == '__main__':
    cache()
