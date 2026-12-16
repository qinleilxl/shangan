"""Run offline consistency checks on a local study bank and count its real coverage."""
import json
import re
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path
import supplement
import essay_archive

DATA = Path(__file__).resolve().parents[1] / 'data'
PICTURE = re.compile(r'<img src="([^"]+)"')
FINAL_ANSWER = re.compile(r'故(?:本题)?正确答案(?:为|是)[：:\s]*([A-F](?:[、,，和及与 ]?[A-F]){0,5})(?=[。.!！\s<]|$)')
PAIR = re.compile(r'<sub>qid (\d+)[^\n]*</sub>.*?\*\*答案\*\*：([A-Z]+)', re.S)
TITLE = re.compile(r'^试卷: "(.+)"$', re.M)
PLACEHOLDER = re.compile(r'\[object Object\]|\[materialid\]|\x00|【(?:参考|正确)?答案】\s*[A-F]|故正确答案为[A-F]')
TAGS = re.compile(r'</?[a-zA-Z][^>]*>')
TOPICS = {'政治理论', '常识判断', '言语理解与表达', '数量关系', '判断推理', '资料分析'}


def expect(ok, reason):
    if not ok:
        raise ValueError(reason)


def stated_answers(analysis):
    return {''.join(sorted(re.findall('[A-F]', key))) for key in FINAL_ANSWER.findall(TAGS.sub('', analysis))}


def compare_recent(answers):
    """Count occurrences by title AND qid: shared exams must not collapse to one paper."""
    count = matched = 0
    titles = set()
    missing = []
    for md in sorted((DATA / 'xingce').glob('0*/*.md')):
        body = md.read_text(encoding='utf8')
        title = TITLE.search(body)
        if not title:
            continue
        title = title.group(1)
        titles.add(title)
        for qid, key in PAIR.findall(body):
            count += 1
            actual = answers.get((title, int(qid)))
            if actual is None:
                missing.append([title, int(qid)])
            else:
                expect(actual == key, f'{title} 题号 {qid} 与 xingcezhenti 的答案不一致')
                matched += 1
    expect(len(titles) == 72 and count == matched == 8418,
           f'近期参考卷没有全部通过核对，共 {len(titles)} 卷、{matched}/{count} 个题次')
    return {'papers': len(titles), 'records': count, 'matched': matched, 'missing': missing}


def audit(path):
    db = sqlite3.connect(path.as_uri() + '?immutable=1&mode=ro', uri=True)
    db.row_factory = sqlite3.Row
    expect(db.execute('PRAGMA quick_check').fetchone()[0] == 'ok', 'SQLite 完整性检查失败')
    expect(not db.execute('PRAGMA foreign_key_check').fetchone(), '题目找不到相应试卷')
    papers = {row['id']: row for row in db.execute('SELECT * FROM papers')}
    expect(bool(papers), '题库为空')
    invalid = db.execute('''SELECT p.id FROM papers p LEFT JOIN questions q ON q.paper=p.id
        GROUP BY p.id HAVING min(q.num)<>1 OR max(q.num)<>p.count OR count(q.id)<>p.count
        OR p.minutes<=0 OR p.count<1 OR p.year<2000''').fetchall()
    expect(not invalid, '试卷数量、题号或时间错误 ' + str([r[0] for r in invalid]))
    local = set()
    remote = defaultdict(set)
    unsupported = []
    signals = Counter()
    supplemental = supplement.load()
    supplement_papers = set()
    national_essays = {}
    for row in essay_archive.rows():
        try:
            pid, title, blocks, prompts, refs = essay_archive.read_paper(row)
        except (ValueError, IndexError, TypeError):
            continue
        national_essays[pid] = (title, prompts, refs)
    recent = {}
    topics = Counter()
    conflicts = []
    for q in db.execute('SELECT * FROM questions'):
        qid, paper, answer = q['id'], papers[q['paper']], q['answer']
        options = json.loads(q['options'])
        essay = q['kind'] == 'essay'
        expect(paper['subject'] == '综应' or (paper['subject'] == '申论') == essay, '跨科目题型不符 ' + qid)
        expect(q['stem'] and not PLACEHOLDER.search(q['stem'] + q['options'] + q['material']), '占位文本或答案泄露 ' + qid)
        if '序号待核' in q['stem']:
            signals['unresolvedMaterialOrdinals'] += 1
            expect(not (paper['region'] == '重庆' and paper['subject'] == '申论' and paper['year'] >= 2022),
                   '近期重庆申论仍有材料序号待核 ' + qid)
        if '材料提醒' in q['material']:
            signals['materialWarnings'] += 1
        if essay:
            expect(q['material'] and not options, '主观题材料或选项错误 ' + qid)
            if supplement.SOURCE in answer and paper['region'] != '重庆':
                title, prompts, refs = national_essays[q['paper']]
                n = q['originalNum']-1
                expect(essay_archive.title_key(paper['title']) == essay_archive.title_key(title)
                       and q['stem'] == prompts[n] and answer == refs[n][0]
                       and supplement.NOTICE in answer and '![' not in answer and '**' not in answer,
                       '全国申论补充答案未对齐 ' + qid)
                signals['additionalEssayReferences'] += 1
            elif supplement.SOURCE in answer:
                expect(paper['region'] == '重庆' and paper['subject'] == '申论' and
                       2022 <= paper['year'] <= 2026 and supplement.NOTICE in answer,
                       '补充答案的试卷归属或来源提示有误 ' + qid)
                source = supplemental.get(int(q['paper']))
                if source:
                    prompt, reference, note = source[2][q['originalNum']-1]
                    expect(supplement.canonical(q['stem']) == prompt and answer == reference and
                           (not note or note == q['analysis']), '补充作答未对齐 ' + qid)
                expect('![' not in answer and '**' not in answer and '解析状态' not in answer,
                       '补充答案含有未转换的标记 ' + qid)
                supplement_papers.add(q['paper'])
                signals['cqEssayReferences'] += 1
                if q['analysis']:
                    signals['cqEssayExplanations'] += 1
        else:
            expect(q['topic'] in TOPICS or paper['subject'] == '综应', '未归入行测模块 ' + qid)
            expect(len(options) >= 2 and all(options) and answer and answer == ''.join(sorted(set(answer)))
                   and all('A' <= key < chr(65+len(options)) for key in answer), '选项或答案异常 ' + qid)
            expect(q['kind'] == 'multi' or len(answer) == 1, '单选题含多个正确选项 ' + qid)
            if q['topic'] == '资料分析':
                expect(q['material'], '资料分析题无材料 ' + qid)
            if paper['subject'] == '行测':
                topics[q['topic']] += 1
                if paper['year'] >= 2025:
                    recent[paper['title'], q['qid']] = answer
            found = stated_answers(q['analysis'])
            if found:
                if answer not in found:
                    expect('答案存疑' in q['analysis'], '未标明的答案冲突 ' + qid)
                    conflicts.append([qid, answer, sorted(found)])
                else:
                    signals['analysisMatches'] += 1
        if q['analysis']:
            signals['essayWithAnalysis' if essay else 'objectiveWithAnalysis'] += 1
        signals[q['kind']] += 1
        for key, value in [('stem', q['stem']), ('material', q['material']), ('options', ''.join(options)),
                           ('analysis', q['analysis'] + (answer if essay else ''))]:
            for url in PICTURE.findall(value):
                if url.startswith('/tarzan-img/'):
                    main = DATA / url.lstrip('/')
                    local.add(main if main.is_file() else DATA / 'xingce' / '90-图片' / '题目图' / main.name)
                elif url.startswith('/formula/'):
                    local.add(DATA / 'xingce' / '90-图片' / '公式图' / url.split('/')[-1])
                elif url.startswith(('https://fb.fenbike.cn/', 'https://fb.fbstatic.cn/')):
                    remote['formula' if 'formulas?' in url else 'figure'].add(url)
                    signals['remoteReferences'] += 1
                    if paper['region'] == '重庆' and key != 'analysis':
                        signals['cqRemotePromptReferences'] += 1
                    if paper['year'] >= 2022:
                        signals['lastFiveYearsRemoteReferences'] += 1
                    if paper['subject'] == '行测' and paper['year'] >= 2025:
                        signals['recentRemoteReferences'] += 1
                else:
                    unsupported.append(url)
    signals.setdefault('lastFiveYearsRemoteReferences', 0)
    signals['cqEssayPapers'] = len(supplement_papers)
    expect(not unsupported, f'非法图片地址 {unsupported[:3]}')
    expect(not signals['recentRemoteReferences'], '近期行测仍有外链图片')
    stale = [p.name for p in local if not p.is_file() or p.stat().st_size == 0]
    expect(not stale, f'本机配图缺失 {stale[:3]}，共 {len(stale)} 张')
    summary = {}
    for label, clause in [('national', '1=1'), ('chongqing', "region='重庆'"),
                          ('recent', 'year >= 2022'), ('recentChongqing', "year >= 2022 AND region='重庆'")]:
        summary[label] = [dict(row) for row in db.execute(f'''
            SELECT subject, count(*) AS papers, sum(count) AS questions, min(year) AS firstYear,
            max(year) AS lastYear, sum(shared) AS shared, sum(count<>originalCount) AS partial
            FROM papers WHERE {clause} GROUP BY subject ORDER BY subject''')]
    exclusions = [dict(row) for row in db.execute('SELECT reason,count(*) AS questions,count(distinct paper) AS papers FROM excluded GROUP BY reason')]
    result = {
        'papers': len(papers), 'questions': sum(p['count'] for p in papers.values()),
        'distinctQids': db.execute('SELECT count(DISTINCT qid) FROM questions').fetchone()[0],
        'regions': [r[0] for r in db.execute('SELECT DISTINCT region FROM papers ORDER BY region')],
        'topics': dict(topics), **summary, 'metrics': dict(signals),
        'localImages': len(local), 'remoteImages': {k:len(v) for k,v in remote.items()},
        'excluded': exclusions, 'analysisConflicts': conflicts, 'crossCheck': compare_recent(recent),
        'byYear': [dict(row) for row in db.execute('''SELECT region,year,subject,count(*) AS papers,
            sum(count) AS questions, sum(shared) AS shared FROM papers
            GROUP BY region,year,subject ORDER BY region,year DESC,subject''')]
    }
    db.close()
    print(json.dumps({k: v if k not in ('crossCheck', 'analysisConflicts') else
                      ({**v, 'missing': len(v['missing'])} if k == 'crossCheck' else len(v))
                      for k, v in result.items() if k != 'byYear'}, ensure_ascii=False, indent=2))
    return result


if __name__ == '__main__':
    audit(DATA / 'bank.db')
