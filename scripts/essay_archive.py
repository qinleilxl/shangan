"""Verify the recent essay archive and fill gaps without guessing paper identities."""
import hashlib
import json
import re
import subprocess
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import quote

import supplement as s

MANIFEST = s.DATA / 'gwy-manifest.jsonl'
DIGEST = 'c94c0e95b689fe6180f67acc074b1cf789954e377243df08b4390234055c87eb'
CACHE = s.DATA / 'essay-cache'
BASE = f'https://raw.githubusercontent.com/ProfessorZhi/gwy-zhenti/{s.COMMIT}/'


def verified(file, digest):
    return file.is_file() and hashlib.sha256(file.read_bytes()).hexdigest() == digest


def fetch(path, file, digest):
    if verified(file, digest):
        return True
    temp = file.with_suffix('.partial')
    res = subprocess.run(['curl', '-fsSL', '--max-time', '35', '--max-filesize', '8000000',
                          '--retry', '2', BASE + quote(path), '-o', str(temp)], capture_output=True)
    if res.returncode or not verified(temp, digest):
        print('未取得或未通过校验', path)
        return False
    temp.replace(file)
    return True


def rows():
    if not verified(MANIFEST, DIGEST):
        return []
    return [r for r in map(json.loads, MANIFEST.read_text(encoding='utf8').splitlines())
            if r['subject'] == '申论' and r['area'] not in ('重庆', '公安招警和公检法')
            and 2022 <= int(r['year']) <= 2026]


def path_for(row):
    return CACHE / (row['sha256'] + '.md')


def download(row):
    return fetch(row['path'], path_for(row), row['sha256'])


def read_paper(row):
    path = path_for(row)
    if not verified(path, row['sha256']):
        raise ValueError('未下载')
    text = path.read_text(encoding='utf8')
    header = text.split('---', 2)[1].replace('"', '')
    if any(k not in header.splitlines() for k in ('地区: '+row['area'], '年份: '+row['year'], '科目: 申论')):
        raise ValueError('卷头不匹配')
    title = re.search(r'^# (.+)$', text, re.M)[1]
    source = re.search(r'^源试卷ID: "(\d+)"$', text, re.M)
    # Items without a Fenbi ID use a stable namespace derived from their pinned file path.
    pid = source[1] if source else 'gwy-' + hashlib.sha256(row['path'].encode()).hexdigest()[:12]
    raw, questions = text.split('## 给定材料\n', 1)[1].split('## 题目\n', 1)
    blocks = s.sections(s.MATERIAL, raw.strip())
    if any(len(block) < 100 or re.search(r'!\[|<img|材料缺失|<details>|材料暂缺', block) for block in blocks):
        raise ValueError('材料不完整')
    questions = re.sub(r'<!-- R5 question anchor [0-9]+ -->', '', questions)
    questions = re.sub(r'^\s*作答要求\s*\n', '', questions)
    questions = re.split(r'^#{2,3} (?:参考答案|答案与解析|参考作答)', questions, flags=re.M)[0]
    prompts = []
    for item in s.sections(s.QUESTION, questions.strip()):
        stem = re.split(r'<details>|<a id=', item)[0].strip()
        stem = re.sub(r'^关联材料：[^\n]*', '', stem, flags=re.M)
        if len(stem)<15 or re.search(r'!\[|<img|^#|<summary|参考答案|暂无题目|缺失题目|解析状态|未收录',stem,re.M):
            raise ValueError('题目不完整')
        if any(int(n) > len(blocks) for n in re.findall(r'(?:资料|材料)\s*(\d{1,2})(?!\d)',stem)):
            raise ValueError('材料编号越界')
        prompts.append(s.paragraphs(stem))
    if len(prompts) != row['declared_questions'] or row['missing_original_numbers'] or row['current_truncated_questions']:
        raise ValueError('原卷题号不全')
    refs = [('', '')] * len(prompts)
    # Only retrieve attributable answer blocks in the same original paper. Alternate
    # archives can contain cross-province or generated examples. Omit those entirely.
    if source and not re.search(r'GPT-|跨省同题|生成参考答案|转抄自', text):
        try:
            normalized = re.sub(r'!\[[^\]]*\]\([^)]+\)', '', text)
            _, (_, _, contents) = s.parse(normalized, row['year'], row['area'])
            if [q[0] for q in contents] == list(map(s.canonical,prompts)):
                refs = [(key, note) for _, key, note in contents]
        except (ValueError, IndexError, TypeError):
            pass
    return pid, title, blocks, prompts, refs


def title_key(title):
    # Confirmed changes in edition labels. IDs, region, year, all prompts and
    # full materials must still match before we use a second edition.
    title = title.removesuffix('（网友回忆版）')
    return re.sub(r'(?:定向、常规|常规、定向紧缺|定向、集中|普通、法检专项|定向)选调生考试',
                  '选调生考试',title)


def same_prompt(old, new, count):
    # Unknown material IDs can only be filled by an in-range ordinal. Match every
    # other character of the normalized prompt, including points and word limits.
    pieces = old.split('〔序号待核〕')
    pattern = '(?:' + '|'.join(str(i) for i in range(1, count+1)) + ')'
    return bool(re.fullmatch(pattern.join(re.escape(s.canonical(p)) for p in pieces), s.canonical(new)))


def add(db):
    stats = Counter()
    for row in rows():
        try:
            pid, title, blocks, prompts, refs = read_paper(row)
        except (ValueError, IndexError, TypeError) as err:
            stats[str(err)] += 1
            continue
        year = int(row['year'])
        region = {'深圳':'广东','新疆兵团':'新疆'}.get(row['area'],row['area'])
        body = ''.join(f'<p><strong>材料{n}</strong></p>{s.paragraphs(block)}' for n, block in enumerate(blocks,1))
        meta = db.execute('SELECT title,year,region,subject,count FROM papers WHERE id=?',(pid,)).fetchone()
        if meta:
            if title_key(meta[0]) != title_key(title) or tuple(meta[1:]) != (year,region,'申论',len(prompts)):
                stats['卷名或归属不同'] += 1
                continue
            old = db.execute('SELECT id,stem,material FROM questions WHERE paper=? ORDER BY num',(pid,)).fetchall()
            if not all(same_prompt(q[1],stem,len(blocks)) for q,stem in zip(old,prompts)):
                stats['题干不同'] += 1
                continue
            original, updated = s.grams([old[0][2]]), s.grams(blocks)
            if not original or len(original & updated)/max(len(original),len(updated)) < .91:
                stats['材料不同'] += 1
                continue
            for q, prompt, (answer, note) in zip(old,prompts,refs):
                db.execute("""UPDATE questions SET stem=?,material=?,answer=coalesce(nullif(?,''),answer),
                    analysis=coalesce(nullif(?,''),analysis) WHERE id=?""",(prompt,body,answer,note,q[0]))
            stats['对齐原有卷'] += 1
        else:
            if db.execute('SELECT 1 FROM papers WHERE title=?',(title,)).fetchone():
                stats['同名卷'] += 1
                continue
            # Source editions occasionally relabel the same regional paper.
            candidates = db.execute("""SELECT id FROM papers WHERE region=? AND year=? AND subject='申论'
                                  AND count=?""",(region,year,len(prompts))).fetchall()
            if any(all(same_prompt(q[0], stem, len(blocks)) for q,stem in zip(db.execute(
                    'SELECT stem FROM questions WHERE paper=? ORDER BY num', (c[0],)),prompts)) for c in candidates):
                stats['同题卷'] += 1
                continue
            db.execute('INSERT INTO papers VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                       (pid,title,region,year,'申论',len(prompts),150,len(prompts),row['area'],1,0))
            for i,(stem,(answer,note)) in enumerate(zip(prompts,refs),1):
                qid = -4_000_000_000_000 - int(hashlib.sha256(f'{pid}:{i}'.encode()).hexdigest()[:10],16)
                db.execute('INSERT INTO questions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                           (f'{pid}-essay-{i}',pid,i,'作答要求',stem,'[]',answer,note,body,'essay',qid,'',i,'paper-'+pid))
            stats['新增卷'] += 1
        stats['参考作答'] += sum(bool(a) for a,n in refs)
    print('全国申论比对结果', dict(stats))


if __name__ == '__main__':
    CACHE.mkdir(exist_ok=True)
    if not fetch('catalog/manifest.jsonl', MANIFEST, DIGEST):
        raise SystemExit('补充目录未通过校验，请重试。')
    candidates = rows()
    with ThreadPoolExecutor(max_workers=6) as pool:
        print(f'全国申论补充卷已校验 {sum(pool.map(download, candidates))}/{len(candidates)}')
