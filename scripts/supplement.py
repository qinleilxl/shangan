"""Optional, pinned Chongqing essay texts. For personal study and research only."""
import hashlib
import html
import re
import subprocess
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote

DATA = Path(__file__).resolve().parents[1] / 'data'
CACHE = DATA / 'supplement'
COMMIT = '9ebfb7ca9ec8473391445bde3758945d8b3337a8'
FILES = {
    '2022/申论-一卷.md': '0a3028d456dc2ca883950d5e94bf6caa2ad064b1',
    '2022/申论-二卷.md': '358069260ef18421f60121f52b50e00cb34fd3db',
    '2022/申论-选调生.md': '5c4d9896a7207472482794d4578282fe3f127c89',
    '2023/申论-一卷.md': 'ad94e102ae8bb278b682e1e94dc84e69cd46b2ef',
    '2023/申论-三卷.md': '55515197073d105159c0567d8d67096765bb7dc8',
    '2023/申论-二卷.md': 'd7793f3afbfea63d9c44bd87fc9c2f961a792dc7',
    '2023/申论-选调生.md': '9512af5e1a813f619d0e27a10e5209467629b862',
    '2024/申论-一卷.md': 'bbf2be198de2fe222cb53562000877d038cea3bd',
    '2024/申论-三卷.md': 'b234c6347529636b4f79a68f5bd8de3b36e8e150',
    '2024/申论-二卷.md': 'e62e44b816177134207a5274996083d4f598b456',
    '2024/申论-选调生.md': 'fa08f1903c9fa8777de77751c1f302f8fd3aa051',
    '2025/申论-一卷.md': '079695a1398df256be5c4d77b6811334a47c4619',
    '2025/申论-三卷.md': '75ba538ec96614dd0f72e928837209b59702fc86',
    '2025/申论-二卷.md': '51728e8b36c1c1e9edbf48ef231acf927decd9dd',
    '2025/申论-选调生.md': '9dd41d40a6d362274332d03dff94417e62c8b7c0',
    '2026/申论-一卷.md': '6893394c6a9b5181ff6a0d475e9799d6aebfa74f',
    '2026/申论-三卷.md': 'b82a5f85e76b8b5c14eb40612431a4564163fd6a',
    '2026/申论-二卷.md': '57c3cff6fd66862e9c7ebd6880e3e082f97d87c0',
}
SOURCE = '粉笔题库，由 ProfessorZhi/gwy-zhenti 整理'
NOTICE = '仅供参考，非官方答案'
HEADING = '**参考答案（粉笔题库参考内容）**'
QUESTION = re.compile(r'^### 第 (\d+) 题\s*$', re.M)
MATERIAL = re.compile(r'^### 材料 (\d+)\s*$', re.M)


def checked(path):
    local = CACHE / path.replace('/', '-')
    if not local.is_file():
        return None
    raw = local.read_bytes()
    digest = hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest()
    return raw.decode('utf8') if FILES[path] == digest else None


def download(path):
    if checked(path):
        return True
    addr = f'https://raw.githubusercontent.com/ProfessorZhi/gwy-zhenti/{COMMIT}/' + quote('省考/重庆/' + path)
    target = CACHE / path.replace('/', '-')
    temp = target.with_suffix('.partial')
    try:
        subprocess.run(['curl', '-fsSL', '--max-time', '60', '--retry', '2', addr, '-o', str(temp)], check=True)
        raw = temp.read_bytes()
        if hashlib.sha1(f'blob {len(raw)}\0'.encode() + raw).hexdigest() != FILES[path]:
            raise ValueError('文件校验失败')
        temp.replace(target)
        return True
    except (OSError, subprocess.SubprocessError, ValueError) as exc:
        print('跳过可选申论补充卷', path, exc)
        return False


def canonical(text):
    # Compare the entire stem, including requirements, word limits and points.
    text = re.sub(r'关联材料：[^\n]*|作答要求：|要求：|<[^>]+>|\*\*', '', text)
    return ''.join(ch for ch in unicodedata.normalize('NFKC', html.unescape(text)) if ch.isalnum())


def paragraphs(text):
    def inline(raw):
        safe = html.escape(raw, quote=False)
        safe = safe.replace('&lt;ins&gt;', '<u>').replace('&lt;/ins&gt;', '</u>')
        return re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', safe)
    return ''.join('<p>' + inline(line.strip()) + '</p>' for line in text.splitlines() if line.strip())


def sections(pattern, body):
    parts = pattern.split(body)
    if parts[0].strip() or len(parts) == 1:
        raise ValueError('未识别分段')
    result = []
    for i in range(1, len(parts), 2):
        if int(parts[i]) != len(result) + 1:
            raise ValueError('编号不连续')
        result.append(parts[i+1].strip())
    return result


def parse(text, year, area='重庆'):
    pid = int(re.search(r'^源试卷ID: "(\d+)"$', text, re.M)[1])
    if any(field not in text.split('---', 2)[1] for field in (f'地区: "{area}"', '科目: "申论"', '年份: ' + year)):
        raise ValueError('题库地区、年份或科目不匹配')
    title = re.search(r'^# (.+)$', text, re.M)[1]
    materials, questions = text.split('## 给定材料\n', 1)[1].split('## 题目\n', 1)
    blocks = sections(MATERIAL, materials.strip())
    if any('![' in part or len(part) < 100 or '材料缺失' in part for part in blocks):
        raise ValueError('补充材料不完整')
    entries = []
    for n, item in enumerate(sections(QUESTION, questions.strip()), 1):
        prompt, detail = item.split('<details>', 1)
        if not detail.startswith(f'<summary>第 {n} 题 · 答案与解析</summary>') or detail.count(HEADING) != 1:
            raise ValueError('答案与题号不对应')
        response = detail.split(HEADING)[1].split('</details>')[0].strip()
        answer = re.split(r'\*\*解析(?:状态|[*][*])', response, 1)[0].strip()
        if len(answer) < 100 or '![' in answer or '暂无' in answer or '来源未提供' in answer:
            raise ValueError('参考答案缺失或不是独立文字')
        note = ''
        if '**解析**' in response:
            note = re.split(r'\*\*(?:考点|来源)\*\*', response.split('**解析**', 1)[1], 1)[0]
            # Images in the discussion are not fetched or printed as broken links.
            note = re.sub(r'!\[[^\]]*\]\([^)]*\)', '', note).strip()
        credit = f'<p><strong>参考作答</strong>　{NOTICE}。来源为{SOURCE}。</p>'
        entries.append((canonical(prompt), credit + paragraphs(answer), paragraphs(note)))
    return pid, (title, blocks, entries)


def load():
    result = {}
    for path in FILES:
        text = checked(path)
        if text is None:
            continue
        try:
            pid, paper = parse(text, path[:4])
            result[pid] = paper
        except (ValueError, IndexError, TypeError) as err:
            print('跳过结构异常的补充卷', path, err)
    return result


def grams(parts):
    text = ''.join(map(canonical, parts))
    return {text[i:i+6] for i in range(len(text)-5)}


def align(paper, questions, old_materials, refs, supplemental):
    """Reject the whole supplemental paper if even one question cannot be matched."""
    pid = paper['id']
    if pid not in supplemental or paper['subjectName'] != '公务员·申论':
        return None
    title, blocks, answers = supplemental[pid]
    if pid == 219674:  # Same source paper. Its 2022 title adds the word 集中 before 选调生.
        title = title.replace('集中选调生', '选调生')
    if paper['name'] != title or len(questions) != len(answers):
        return None
    for q, (prompt, _, _) in zip(questions, answers):
        stem = re.sub(r'\[materialid\](\d+)\[/materialid\]', lambda m: refs.get(m[1], '?'), q['content'])
        if canonical(stem) != prompt:
            print('跳过题干未对齐的补充卷', pid, q['questionId'])
            return None
    compare = [body for _, body in old_materials]
    retain_fourth = pid == 4716657 and len(blocks) == 3 and len(compare) == 4
    if retain_fourth:
        compare = compare[:3]
    old, new = grams(compare), grams(blocks)
    if not old or not new or len(old & new) / max(len(old), len(new)) < .94:
        print('跳过材料未对齐的补充卷', pid)
        return None
    body = ''.join(f'<p><strong>材料{i}</strong></p>{paragraphs(text)}' for i,text in enumerate(blocks, 1))
    if retain_fourth:
        body += ('<p><strong>材料4</strong></p><p>材料提醒　此段沿用原题库识别文本，来源末尾有截断。</p>'
                 + paragraphs(old_materials[-1][1]))
    return body, [(key, note) for _, key, note in answers]


if __name__ == '__main__':
    CACHE.mkdir(exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        total = sum(pool.map(download, FILES))
    print(f'重庆申论补充卷已校验 {total}/{len(FILES)}，缺少的卷沿用原题库。')
