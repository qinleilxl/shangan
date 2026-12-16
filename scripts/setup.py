"""Fetch the pinned, personal-use datasets. Never publish data/."""
from pathlib import Path
import hashlib
import shutil
import subprocess
import tarfile
import sys
import time
import gzip

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
DATA.mkdir(exist_ok=True)
SOURCE = '12cf8e73be8fd18f615782e7a5748b0ca7f39ce2'
XINGCE = '3016728e6f8e07e335904b849435f2f116893e48'
EARLIER = 'e5b6000d88016d7cc84043ecb3e05f01fdf6fd31'
FILES = [["materials.db",27873280,"26eff71f987986c6327ef4199d1cbd7593089f13"],["tiku-index.db",15790080,"37deba994f4a7049f9d1c252406ea2eda297400b"],["tiku.db.part-00",94371840,"8f39b3688dff5d02c862834811e524c8a8b771f5"],["tiku.db.part-01",94371840,"230bfd3fc4d6766684ed7df5a1019f16deea7f3c"],["tiku.db.part-02",94371840,"afb64e88364ad94a835ce48496c2670d4ada6098"],["tiku.db.part-03",35622912,"c8609df7dc9f850cbc54e46b59b07f656839ee76"]]
EXPECTED_MD5 = 'efaa2274fc6aa9c385bc30842556b215'


def check(path, size, sha):
    if not path.is_file() or path.stat().st_size != size:
        return False
    h = hashlib.sha1(f'blob {size}\0'.encode())
    with path.open('rb') as src:
        for b in iter(lambda: src.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest() == sha


def assemble():
    for name, size, sha in FILES:
        if not check(DATA / name, size, sha):
            raise ValueError(f'文件不完整或校验失败 {name}')
    h = hashlib.md5()
    db = DATA / 'tiku.tmp'
    with db.open('wb') as out:
        for path in sorted(DATA.glob('tiku.db.part-0[0-3]')):
            with path.open('rb') as src:
                for b in iter(lambda: src.read(1 << 20), b''):
                    out.write(b)
                    h.update(b)
    if h.hexdigest() != EXPECTED_MD5:
        raise ValueError('题库分卷合并校验失败')
    db.replace(DATA / 'tiku.db')
    print('题库分卷、索引、材料及合并 MD5 校验通过', flush=True)


def extract(path, repo):
    dest = DATA / ('xingce' if repo in ('xingcezhenti','xingceshuati') else '')
    db_files = {x[0]: x for x in FILES}
    images = 0
    # Only individual files are written. Never execute or extract upstream scripts.
    with tarfile.open(path, 'r|gz') as tf:
        for m in tf:
            parts = Path(m.name).parts[1:]
            if not m.isfile() or not parts or '..' in parts:
                continue
            rel = '/'.join(parts)
            if repo == 'xingceshuati':
                # The archived 2016-2026 image set supplements, never replaces, the latest files.
                if rel == 'README.md':
                    rel = 'earlier-README.md'
                elif len(parts)==4 and parts[0:2]==('真题数据', '90-图片') and parts[2] in ('公式图','题目图'):
                    rel = '/'.join(parts[1:])
                    if (dest / rel).exists():
                        continue
                else:
                    continue
            if repo == 'kaogong-shuati':
                if rel.startswith('public/tarzan-img/'):
                    rel = rel[7:]
                elif rel in db_files:
                    if check(dest / rel, *db_files[rel][1:]):
                        continue
                elif rel in ('README.md', 'LICENSE'):
                    rel = 'original-' + rel
                else:
                    continue
            if Path(rel).suffix.lower() in ('.jpg', '.jpeg', '.png', '.webp', '.gif'):
                images += 1
            out = dest / rel
            out.parent.mkdir(parents=True, exist_ok=True)
            with tf.extractfile(m) as src, out.with_suffix(out.suffix+'.tmp').open('wb') as f:
                shutil.copyfileobj(src, f)
            out.with_suffix(out.suffix+'.tmp').replace(out)
    print(f'{repo} 解包完成，图片 {images} 张', flush=True)


def get_archive(repo, sha, name):
    path = DATA / name
    owner = 'czywork' if repo == 'xingceshuati' else 'ERRRC'
    url = f'https://codeload.github.com/{owner}/{repo}/tar.gz/{sha}'
    for attempt in range(4):
        if not path.exists():
            download = path.with_suffix('.partial')
            subprocess.run(['curl', '-fLsS', '--retry', '3', '--retry-all-errors',
                            '--max-time', '1800', url, '-o', str(download)], check=True)
            download.replace(path)
        try:
            with gzip.open(path) as gz:
                while gz.read(1 << 20):
                    pass
            extract(path, repo)
            return
        except (EOFError, tarfile.TarError, gzip.BadGzipFile):
            path.replace(path.with_suffix('.incomplete'))
            time.sleep(2)
    raise SystemExit(f'下载不完整，请稍后重试 {repo}')


if __name__ == '__main__':
    if '--assemble' not in sys.argv:
        get_archive('kaogong-shuati', SOURCE, 'source.tar.gz')
        get_archive('xingcezhenti', XINGCE, 'xingce.tar.gz')
        if '--minimal' not in sys.argv:
            get_archive('xingceshuati', EARLIER, 'earlier.tar.gz')
    assemble()
