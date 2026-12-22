"""Smoke-test native import, storage and WKWebView routing in a disposable simulator app."""
import gzip
import json
import os
import plistlib
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

root = Path(__file__).resolve().parents[2]
src = root / 'iPad/Shangan'
bank = root / 'data/offline/Shangan.bank'
if len(sys.argv) not in (2, 3):
    sys.exit('Usage: python3 iPad/tools/test-bank.py <booted iPad simulator UDID> [previous.bank]')
previous = Path(sys.argv[2]) if len(sys.argv) == 3 else bank
device = str(uuid.UUID(sys.argv[1])).upper()
bundle = 'com.qinleilxl.shangan.bankcheck.x' + uuid.uuid4().hex
os.environ.setdefault('DEVELOPER_DIR', '/Applications/Xcode.app/Contents/Developer')


def sim(action, *args):
    return subprocess.check_output(['xcrun', 'simctl', action, device, *args], text=True).strip()


def catalogue(path):
    with path.open('rb') as f:
        header = json.loads(f.readline(16384))
        offset, size, _ = header['directory']['bank/index.gz']
        f.seek(offset)
        return header['revision'], json.loads(gzip.decompress(f.read(size)))


def stats(path):
    version, meta = catalogue(path)
    return dict(revision=version, count=meta['size'], papers=len(meta['papers']))


def fixture():
    # Keep the same question ID but change its text so a stale local source cannot pass.
    _, meta = catalogue(previous)
    for paper, fields in meta['blocks']:
        for i in range(0, len(fields), 6):
            if fields[i] != '47-515':
                continue
            p = meta['papers'][paper]
            q = dict(id=fields[i], paper=p['id'], title=p['title'], num=1, originalNum=1,
                     topic=meta['dict'][fields[i+2]], kind=meta['dict'][fields[i+3]],
                     stem='Online fixture', options=['A', 'B', 'C', 'D'], answer='C')
            cat = dict(version=1, papers=[p], frames=[[0, 0, 1]], blocks=[[0, fields[i:i+6]]],
                       dict=meta['dict'], size=1, searches=0)
            return json.dumps(dict(catalogue=cat, question=q))
    raise ValueError('Missing reference question')


with tempfile.TemporaryDirectory(prefix='shangan-bank-test-') as tmp:
    app = Path(tmp) / 'BankCheck.app'
    app.mkdir()
    (app / 'Info.plist').write_bytes(plistlib.dumps(dict(
        CFBundleIdentifier=bundle, CFBundleName='BankCheck', CFBundleExecutable='BankCheck',
        CFBundleVersion='1', CFBundleShortVersionString='1.0', CFBundlePackageType='APPL',
        MinimumOSVersion='16.0', UIDeviceFamily=[2], UILaunchScreen={})))
    shutil.copyfile(src / 'Resources/Offline.txt', app / 'Offline.txt')
    sources = sorted(src.glob('*.swift'))
    subprocess.run(['xcrun', '--sdk', 'iphonesimulator', 'swiftc', '-parse-as-library',
                    '-swift-version', '5', '-target', os.uname().machine + '-apple-ios16.0-simulator',
                    '-D', 'SNAPSHOT', *sources, root / 'iPad/Tests/BankModes.swift',
                    '-o', app / 'BankCheck'], check=True)
    subprocess.run(['codesign', '-s', '-', app], check=True)
    sim('install', app)
    try:
        docs = Path(sim('get_app_container', bundle, 'data')) / 'Documents'
        docs.mkdir(exist_ok=True)
        (docs / 'fixture.json').write_text(fixture())
        editions = [stats(previous), stats(bank)]
        if previous != bank:
            assert editions[0]['revision'] != editions[1]['revision']
        print('iPad fixture', editions, flush=True)
        (docs / 'editions.json').write_text(json.dumps(editions))
        shutil.copyfile(previous, docs / 'Shangan.bank')
        shutil.copyfile(bank, docs / 'Current.bank')
        result = docs / 'result.txt'
        for phase in ('import, mock cloud isolation, rollback, 403, upgrade, same-file reimport',
                      'cold restart, answers, marks, stars and separate original and retry ink'):
            sim('launch', bundle)
            for _ in range(150):
                time.sleep(1)
                if result.exists():
                    if result.read_text() != 'PASS':
                        sys.exit(result.read_text())
                    print('PASS iPad', phase, flush=True)
                    sim('terminate', bundle)
                    result.unlink()
                    break
            else:
                sys.exit('No simulator result within 150 seconds')
    finally:
        sim('uninstall', bundle)
