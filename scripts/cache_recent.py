"""Complete missing 2022-26 formulas and figures from the original image URLs before import."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha1
from pathlib import Path
import re
import sqlite3
import subprocess

DATA = Path(__file__).resolve().parent.parent / 'data'
DEST = DATA / 'xingce' / '90-图片' / '公式图'
FIGURES = DATA / 'tarzan-img'
IMAGES = re.compile(r'//fb\.(?:fbstatic|fenbike)\.cn/api/tarzan/images/([a-fA-F0-9]+\.(?:png|jpe?g|gif|webp|bmp|jfif))(?:\?width=\d{1,4})?')
PATTERN = re.compile(r'//fb\.(?:fbstatic|fenbike)\.cn/api/planet/accessories/formulas\?latex=([-_a-zA-Z0-9%=+.]+)')


def attempt(path, url):
    tmp = path.with_suffix('.partial')
    proc = subprocess.run(['curl', '--compressed', '-fsS', '--max-time', '12', '--max-filesize', '1048576', '--retry', '1', url, '-o', str(tmp)], capture_output=True)
    if proc.returncode or not tmp.exists():
        return False
    raw = tmp.read_bytes()
    png = raw.startswith(b'\x89PNG\r\n\x1a\n') and raw.endswith(b'IEND\xaeB\x60\x82')
    image = raw.startswith((b'\xff\xd8\xff', b'GIF8', b'BM')) or (raw.startswith(b'RIFF') and raw[8:12] == b'WEBP')
    if not (png or (path.parent == FIGURES and image)):
        return False
    tmp.replace(path)
    return True


def retrieve(pair):
    path, url = pair
    if attempt(path, url):
        return True
    # Some source images are only served as ordinary browser formats at display widths.
    if path.parent == FIGURES:
        base = url.partition('?')[0]
        for width in (700, 1400, 560):
            sized = f'{base}?width={width}'
            if sized != url and attempt(path, sized):
                return True
    path.with_suffix('.partial').unlink(missing_ok=True)
    return False


def cache():
    urls = {}
    def collect(row):
        for text in row:
            for match in IMAGES.finditer(text or ''):
                name = match[1]
                if not (FIGURES / name).is_file() and not (DEST.parent / '题目图' / name).is_file():
                    urls.setdefault(FIGURES / name, 'https:' + match[0])
            for match in PATTERN.finditer(text or ''):
                token = match[1]
                name = 'formula-' + sha1(token.encode()).hexdigest()[:16] + '.png'
                if not (DEST / name).is_file():
                    urls.setdefault(DEST / name,'https:' + match[0])
    source = sqlite3.connect((DATA / 'tiku.db').as_uri()+'?immutable=1',uri=True)
    for row in source.execute('''SELECT q.contentHtml,q.options,q.analysisHtml,q.analysis
            FROM questions q JOIN papers p ON p.id=q.paperId
            WHERE substr(p.name,1,4) BETWEEN '2022' AND '2026' '''):
        collect(row)
    source.execute('ATTACH DATABASE ? AS idx', ((DATA / 'tiku-index.db').as_uri()+'?immutable=1',))
    for row in source.execute("""SELECT DISTINCT m.content
            FROM questions q JOIN papers p ON p.id=q.paperId
            JOIN idx.q_material_map mm ON mm.question_id=q.questionId AND mm.subject=p.subjectName
            JOIN idx.q_materials m ON m.subject=mm.subject AND m.material_id=mm.material_id
            WHERE substr(p.name,1,4) BETWEEN '2022' AND '2026'"""):
        collect(row)
    source.close()
    if len(urls)>600:
        raise RuntimeError('近期缺少的图片数异常，请先检查历史图片资源包是否已解开')
    with ThreadPoolExecutor(max_workers=4) as pool:
        ok = sum(pool.map(retrieve, urls.items()))
    print(f'本地补齐近期配图 {ok}/{len(urls)} 张，无法读取的图片保留来源链接。')


if __name__ == '__main__':
    cache()
