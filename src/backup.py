#!/usr/bin/env python3
"""Personal OS local version store. No network or deletion operations on user data."""
import argparse, datetime, fcntl, hashlib, json, os, re, stat, sys, tempfile, time, uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STORE = ROOT / '本地快照'
SOURCES = ('Obsidian Vault', '开发源码', 'AGENTS.md', '使用说明.md', 'AI 整理需求与验收.md')
SKIP = {'Obsidian Vault/.obsidian/workspace.json','Obsidian Vault/.obsidian/workspace-mobile.json'}
CHUNK = 1024 * 1024
SHA = re.compile('[0-9a-f]{64}')
VERSION = re.compile(r'\d{8}-\d{6}-\d{6}-(daily|manual)-[0-9a-f]{64}')

class Busy(Exception):
    pass

def folder(path):
    path.mkdir(mode=0o700, exist_ok=True)
    if not stat.S_ISDIR(path.lstat().st_mode):
        raise ValueError(f'非独立目录 {path}')
    return path

def encode(data):
    return json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(',',':')).encode()

def write(path, data):
    with path.open('xb') as out:
        out.write(data)
        out.flush()
        os.fsync(out.fileno())

def inventory():
    files, dirs = {}, []
    def visit(p):
        rel = p.relative_to(ROOT).as_posix()
        if rel in SKIP or p.name == '.DS_Store':
            return
        s = p.lstat()
        if stat.S_ISDIR(s.st_mode):
            dirs.append(rel)
            for child in sorted(p.iterdir()):
                if rel.startswith('开发源码') and child.name in ('node_modules','.git','__pycache__'):
                    continue
                visit(child)
        elif stat.S_ISREG(s.st_mode):
            files[rel] = (s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns,s.st_mode)
        else:
            raise ValueError(f'遇到符号链接或非常规文件，未跟随 {p}')
    for name in SOURCES:
        p = ROOT / name
        if p.exists() or name in SOURCES[:2]:
            visit(p)
    return dirs,files

def reader(p):
    fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise ValueError(f'非常规文件 {p}')
    return os.fdopen(fd,'rb')

def stream(path, out=None):
    digest = hashlib.sha256()
    with reader(path) as f:
        for b in iter(lambda: f.read(CHUNK), b''):
            digest.update(b)
            if out:
                out.write(b)
    if out:
        out.flush()
        os.fsync(out.fileno())
    return digest.hexdigest()

def object_path(key):
    if not SHA.fullmatch(key):
        raise ValueError('错误的内容散列')
    return folder(folder(STORE/'objects') / key[:2]) / key

def versions():
    return sorted([p.stem for p in folder(STORE/'manifests').glob('*.json')
                   if VERSION.fullmatch(p.stem)], reverse=True)

def read_manifest(version):
    if not VERSION.fullmatch(version):
        raise ValueError('无效快照编号')
    with reader(folder(STORE/'manifests') / (version+'.json')) as f:
        raw = f.read()
    if hashlib.sha256(raw).hexdigest() != version[-64:]:
        raise ValueError('清单与版本号不一致')
    m = json.loads(raw)
    if m['format'] != 1:
        raise ValueError('需匹配版本的恢复工具')
    for key in list(m['files']) + m['dirs']:
        if key.split('/')[0] not in SOURCES or any(k in ('','.','..') for k in key.split('/')):
            raise ValueError('不安全的恢复路径')
    return m

def summary(version,m):
    return dict(id=version,files=len(m['files']),bytes=sum(x['size'] for x in m['files'].values()))

def snapshot(daily):
    now = datetime.datetime.now()
    stamp = now.strftime('%Y%m%d-%H%M%S-%f')
    ids = versions()
    if daily:
        for v in ids:
            if v.startswith(stamp[:8]) and '-daily-' in v:
                return dict(summary(v,read_manifest(v)),skipped=True)
    # Reuse a previous digest only if all identity, length and time fields agree.
    old = {}
    if ids:
        try:
            old = read_manifest(ids[0])['files']
        except (ValueError,KeyError):
            pass
    dirs, initial = inventory()
    records = {}
    with tempfile.TemporaryDirectory(dir=STORE) as td:
        for rel,sig in initial.items():
            path = ROOT / rel
            prev = old.get(rel,{})
            if prev.get('sig') == list(sig):
                obj = object_path(prev['sha256'])
                if obj.exists() and stat.S_ISREG(obj.lstat().st_mode) and obj.stat().st_size == sig[2] and obj.stat().st_ctime_ns == prev.get("stored_ctime"):
                    records[rel] = prev
                    continue
            tmp = Path(td) / 'chunk'
            with tmp.open('xb') as out:
                key = stream(path,out)
            obj = object_path(key)
            if obj.exists():
                if stream(obj) != key:
                    raise ValueError(f'对象损坏 {key}，需要独立备份')
            else:
                if stream(tmp) != key:
                    raise IOError(f'写入校验失败 {rel}')
                tmp.chmod(0o400)
                os.link(tmp,obj)
            tmp.unlink()
            records[rel] = dict(sha256=key,size=sig[2],sig=list(sig),stored_ctime=obj.stat().st_ctime_ns)
        if inventory() != (dirs,initial):
            raise Busy('备份期间有文件更改，请稍后重试')
        m = dict(format=1,created=now.astimezone().isoformat(),dirs=dirs,files=records)
        raw = encode(m)
        v = stamp + ('-daily-' if daily else '-manual-') + hashlib.sha256(raw).hexdigest()
        temp = Path(td) / 'manifest'
        write(temp,raw)
        os.link(temp,folder(STORE/'manifests') / (v+'.json'))
        return summary(v,read_manifest(v))

def restore(version, verify=False):
    m = read_manifest(version)
    result = summary(version,m)
    if not verify:
        base = folder(ROOT / '恢复副本')
        dest = base / (version + '-' + uuid.uuid4().hex[:8])
        dest.mkdir(mode=0o700)
        marker = dest / '恢复尚未完成'
        write(marker,b'')
        for rel in m['dirs']:
            (dest / rel).mkdir(mode=0o700)
    for rel,info in m['files'].items():
        key = info['sha256']
        obj = object_path(key)
        if obj.lstat().st_size != info['size']:
            raise IOError('大小校验失败 '+rel)
        if verify:
            actual = stream(obj)
        else:
            path = dest / rel
            with path.open('xb') as out:
                actual = stream(obj,out)
            if stream(path) != key:
                raise IOError('恢复文件校验失败 '+rel)
            os.chmod(path,info['sig'][5] & 0o777)
            os.utime(path,ns=(info['sig'][3],info['sig'][3]))
        if actual != key:
            raise IOError('散列校验失败 '+rel)
    if not verify:
        marker.unlink()
        result['destination'] = str(dest)
    result['verified'] = True
    return result

def run(args):
    cmd = args.command
    if cmd in ('snapshot','daily'):
        for attempt in range(3):
            try:
                return snapshot(cmd=='daily')
            except (Busy,FileNotFoundError):
                if attempt == 2:
                    raise
                time.sleep(0.4*(attempt+1))
    if cmd == 'list':
        return versions()
    version = args.version
    if version=='latest':
        ids = versions()
        if not ids:
            raise ValueError('尚无快照')
        version = ids[0]
    if cmd=='modelscope-plan':
        # Offline handoff contract. No filenames, token access, SDK or transport.
        m = read_manifest(version)
        objects = {r['sha256']:r['size'] for r in m['files'].values()}
        return dict(provider='ModelScope',status='offline-plan-only',network=False,
                    uploaded=False,manifest=version+'.json',objects=objects,
                    required=['private-repository','quota-and-terms','owner-consent',
                              'keychain','client-side-encryption','restore-drill'])
    return restore(version,cmd=='verify')

def main():
    os.umask(0o077)
    os.nice(8)
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command',required=True)
    for c in ('snapshot','daily','list'):
        sub.add_parser(c)
    for c in ('restore','verify','modelscope-plan'):
        sub.add_parser(c).add_argument('version',nargs='?',default='latest')
    args = parser.parse_args()
    folder(STORE)
    with os.fdopen(os.open(STORE/'.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600),'r+') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        result = run(args)
    print(encode(result).decode())

if __name__=='__main__':
    try:
        main()
    except Exception as e:
        print('快照操作失败：'+str(e),file=sys.stderr)
        sys.exit(1)
