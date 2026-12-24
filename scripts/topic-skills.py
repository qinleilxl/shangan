"""Rebuild the portable practice index without modifying questions or the user's bank."""
import argparse
import html
import json
import re
import sqlite3
from collections import Counter, defaultdict
from pathlib import Path

from skills import charts, knowledge, politics, quantity, reasoning, verbal

ROOT = Path(__file__).resolve().parents[1]
WORKER = ROOT / "sites/shangan/worker"
RULES = {
    "政治理论": politics, "常识判断": knowledge, "言语理解与表达": verbal,
    "数量关系": quantity, "判断推理": reasoning, "资料分析": charts,
}


def text(raw):
    raw = re.sub(r"<img\b[^>]*>", "[图]", raw or "", flags=re.I)
    raw = re.sub(r"</p>|<br\s*/?>", "\n", raw, flags=re.I)
    return html.unescape(re.sub(r"<[^>]+>", "", raw)).replace("\xa0", " ").strip()


def classify(row):
    q = dict(row)
    for key in ("stem", "analysis", "material"):
        q[key] = text(q[key])
    q["options"] = [text(item) for item in json.loads(q["options"])]
    group, skill = RULES[q["topic"]].classify(q)
    if not group or not skill:
        raise ValueError(f'Empty classification: {q["id"]}')
    return q["topic"], group, skill


def build():
    db = sqlite3.connect((ROOT / "data/bank.db").as_uri() + "?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    duplicate = json.loads((WORKER / "topic-duplicates.json").read_text())
    buckets = defaultdict(list)
    for row in db.execute("""SELECT q.* FROM questions q JOIN papers p ON p.id=q.paper
            WHERE p.subject='行测' AND q.kind!='essay' ORDER BY q.paper,q.num"""):
        buckets[row["topic"], duplicate.get(row["id"], row["id"])].append(row)
    db.close()

    # The same question can occur under different source IDs, sometimes without
    # an explanation. Use the best available explanation once for all copies.
    counts = Counter()
    by_qid = defaultdict(dict)
    for rows in buckets.values():
        rep = max(rows, key=lambda r: (bool(r["analysis"]), len(r["subtopic"]), len(r["analysis"])))
        label = classify(rep)
        counts[label] += 1
        for r in rows:
            by_qid[r["qid"]][r["id"]] = label

    # Most source IDs are unique. Use the full paper-question key for recycled
    # IDs with different meanings. No question text, answers or user data ship here.
    members = defaultdict(list)
    for qid, questions in sorted(by_qid.items()):
        labels = set(questions.values())
        if len(labels) == 1:
            members[next(iter(labels))].append(qid)
        else:
            for key, label in sorted(questions.items()):
                members[label].append(key)
    for topic in RULES:
        sizes = [(group, skill, n) for (t, group, skill), n in counts.items() if t == topic]
        print(topic, sum(n for _, _, n in sizes), len(sizes), ' '.join(
            f'{s}:{n}' for g, s, n in sorted(sizes)))
        groups = {g for g, _, _ in sizes}
        skills = [s for _, s, _ in sizes]
        if len(skills) != len(set(skills)) or (topic != '数量关系' and groups.intersection(skills)):
            raise ValueError(f"Ambiguous filter names in {topic}: {Counter(skills)} / {groups.intersection(skills)}")
    return '[\n' + ',\n'.join(
        json.dumps([*label, members[label]], ensure_ascii=False, separators=(',', ':'))
        for label in sorted(members)) + '\n]\n'


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="compare with the full shipped catalogue")
    args = parser.parse_args()
    output = WORKER / "topic-skills.json"
    index = build()
    if args.check:
        if output.read_text() != index:
            raise SystemExit("Topic index differs from the local bank or rules")
    else:
        output.write_text(index)
