"""Export a read-only source index for the exact question archive. Never open study.db."""
import csv
import gzip
import hashlib
import json
import re
import sqlite3
from pathlib import Path
from urllib.parse import quote

import essay_archive
import extra_papers
import supplement

root = Path(__file__).resolve().parents[1]
data = root / 'data'
output = data / 'offline'
with (output / 'Shangan.bank').open('rb') as f:
    header = json.loads(f.readline(16384))
    offset, size, digest = header['directory']['bank/index.gz']
    f.seek(offset)
    raw = f.read(size)
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError('题库索引校验失败')
    catalogue = json.loads(gzip.decompress(raw))
credit = header['attribution']
if credit != json.loads((root / 'scripts/bank-credits.json').read_text(encoding='utf8')):
    raise ValueError('题库的来源信息与当前构建不一致')
sources = credit['sources']
base, recent, earlier, extra = sources
for source, commit in zip(sources, ['SOURCE', 'XINGCE', 'EARLIER', 'COMMIT']):
    config = 'supplement.py' if commit == 'COMMIT' else 'setup.py'
    settings = (root / 'scripts' / config).read_text(encoding='utf8')
    match = re.search('^' + commit + r" = '([a-f0-9]{40})'", settings, re.M)
    if not match or not source['url'].endswith('/tree/' + match[1]):
        raise ValueError('请同步更新来源版本 ' + source['name'])


def db(name):
    return sqlite3.connect((data / name).as_uri() + '?mode=ro&immutable=1', uri=True)


def source_info(path, text):
    # Copy only the public source field, never an entire upstream document.
    if not text.startswith('---'):
        raise ValueError('缺少原始文档或来源信息 ' + path)
    meta = text.split('---', 2)[1]
    value = re.search(r'^来源: (.+)$', meta, re.M)
    label = json.loads(value[1]) if value else ''
    if isinstance(label, list):
        label = ' | '.join(label)
    return extra['url'].replace('/tree/', '/blob/') + '/' + quote(path), label


original = db('tiku.db')
ids = {str(pid) for pid, in original.execute('SELECT id FROM papers')}
original.close()
bank = db('bank.db')
current = {str(pid): count for pid, count in bank.execute('SELECT id,count FROM papers')}
if len(current) != len(catalogue['papers']) or current != {p['id']: p['count'] for p in catalogue['papers']}:
    raise ValueError('本机数据库与导出文件的试卷清单不匹配')
supplementary = {}
for row in essay_archive.rows():
    try:
        pid, title, blocks, prompts, refs = essay_archive.read_paper(row)
    except (ValueError, IndexError, TypeError):
        continue
    # Only mark a contribution if both the final material and the prompts actually match.
    actual = bank.execute('SELECT stem,material FROM questions WHERE paper=? ORDER BY num', (pid,)).fetchall()
    material = ''.join(f'<p><strong>材料{i}</strong></p>{supplement.paragraphs(b)}' for i,b in enumerate(blocks,1))
    if actual == [(prompt, material) for prompt in prompts]:
        supplementary[pid] = source_info(row['path'], essay_archive.path_for(row).read_text(encoding='utf8'))
for path in supplement.FILES:
    text = supplement.checked(path)
    if not text:
        continue
    pid, _ = supplement.parse(text, path[:4])
    if bank.execute("SELECT 1 FROM questions WHERE paper=? AND answer LIKE '%ProfessorZhi/gwy-zhenti%' LIMIT 1", (pid,)).fetchone():
        supplementary[str(pid)] = source_info('省考/重庆/' + path, text)
for name, (_, _, title) in extra_papers.SOURCES.items():
    row = bank.execute('SELECT id FROM papers WHERE title=?', (title,)).fetchone()
    if row:
        supplementary[row[0]] = source_info(extra_papers.source(name), extra_papers.raw_markdown(name))

rows = []
for paper in catalogue['papers']:
    pid = paper['id']
    more = supplementary.get(pid)
    if pid not in ids and not more:
        raise ValueError('缺少试卷来源 ' + pid)
    src = base if pid in ids else extra
    row = [pid, paper['year'], paper['region'], paper['subject'], paper['title'], paper['count'],
           src['name'], src['url'] if pid in ids else more[0],
           extra['name'] if more and pid in ids else '', more[0] if more and pid in ids else '',
           more[1] if more else '']
    if any(str(field).lstrip().startswith(('=', '+', '-', '@')) for field in row):
        raise ValueError('请检查来源字段 ' + pid)
    rows.append(row)
if sum(row[5] for row in rows) != catalogue['size']:
    raise ValueError('题库题次合计不符')
bank.close()
with (output / credit['paperIndex']).open('w', encoding='utf-8-sig', newline='') as out:
    writer = csv.writer(out)
    writer.writerow(['题库卷号', '年份', '地区', '科目', '试卷名称', '收录题次', '基础整理项目',
                     '基础来源链接', '补充整理项目', '补充材料或参考作答链接', '补充项目原卷标注的来源'])
    writer.writerows(rows)
parts = ['上岸手记 · 题库来源与使用说明', '题库版本 ' + header['revision'], credit['copyright'],
         '本项目负责整理可导入文件、编排索引、校验和适配离线阅读。下列项目和原始来源方保留各自权利。']
for item in sources:
    parts.append(item['name']+'\n'+item['contribution']+'\n'+item['url'])
parts.extend([credit['images'], '逐卷对照请查阅 Shangan-Papers.csv。索引记录基础试卷与能够按卷核对的补充资料。共用题图、本地化公式和交叉核验按项目列出。某卷缺少独立链接时，保留所在仓库的固定版本与题库卷号。',
              'ProfessorZhi/gwy-zhenti 的来源说明\n'+extra['url'].replace('/tree/','/blob/')+'/docs/SOURCES.md',
              'ERRRC/kaogong-shuati 数据来源说明（上游 README 原文）\n'+next(line for line in (data/'original-README.md').read_text(encoding='utf8').splitlines() if '版权与合规' in line),
              'ERRRC/kaogong-shuati 软件许可（适用于该项目代码）\n'+(data/'original-LICENSE').read_text(encoding='utf8'),
              'ERRRC/xingcezhenti 使用条款（上游 LICENSE 原文）\n'+(data/'xingce/LICENSE').read_text(encoding='utf8'),
              '上岸手记 · 题库使用指南\n'+credit['guide']])
(output / credit['notices']).write_text('\n\n'.join(parts)+'\n', encoding='utf8')
print('来源索引已核对', len(rows), '套', catalogue['size'], '题次。关联补充项目文档', len(supplementary.keys() & current.keys()), '套。')
