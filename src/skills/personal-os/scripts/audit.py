"""Local, read-only inventory of the active Personal OS assets. No network or writes."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import unicodedata
from collections import defaultdict

LIMIT = 50_000_000

def normal(s):
    return unicodedata.normalize("NFC", s).casefold()

def digest(p, expected):
    with os.fdopen(os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as f:
        def check():
            s = os.fstat(f.fileno())
            if not stat.S_ISREG(s.st_mode) or (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns) != expected:
                raise ValueError("文件在检查时发生变化")
        check()
        h = hashlib.sha256()
        for chunk in iter(lambda: f.read(1024 * 256), b""):
            h.update(chunk)
        check()
        return h.hexdigest()

def audit(vault, verify=False):
    base = vault / "全部资产"
    index = vault / "系统/资产索引.json"
    if any(p.is_symlink() for p in (vault, base, index.parent, index)) or not base.is_dir() or not index.is_file():
        raise ValueError("当前库或资产索引路径异常，停止检查")
    data = json.loads(index.read_text(encoding="utf-8"))
    folders, assets = data["folders"], data["assets"]
    physical, expected, issues, skipped = {}, defaultdict(list), [], []
    sizes = defaultdict(list)
    external = count = 0
    def failed(e):
        raise e
    for folder, dirs, files in os.walk(base, onerror=failed, followlinks=False):
        for name in dirs[:]:
            d = Path(folder) / name
            if name.startswith(".") or d.is_symlink():
                dirs.remove(name)
                skipped.append(str(d.relative_to(vault)))
        for name in files:
            p = Path(folder) / name
            rel = p.relative_to(vault).as_posix()
            s = p.lstat()
            if name.startswith(".") or not stat.S_ISREG(s.st_mode):
                skipped.append(rel)
                continue
            count += 1
            key = normal(rel)
            if key in physical:
                issues.append(["规范化路径冲突",rel,physical[key]])
            physical[key] = rel
            if s.st_size > LIMIT:
                skipped.append(rel)
            else:
                sizes[s.st_size].append((rel,(s.st_dev,s.st_ino,s.st_size,s.st_mtime_ns,s.st_ctime_ns)))
    for aid, a in assets.items():
        if a.get("external"):
            external += 1
        else:
            key = normal(a["path"])
            expected[key].append(aid)
            if key not in physical:
                issues.append(["未找到实体",aid])
            elif a.get("missing"):
                issues.append(["实体存在但索引标记缺失",aid])
        ids = a.get("folders",[])
        if len(ids)!=len(set(ids)):
            issues.append(["重复归属",aid])
        for fid in set(ids):
            if fid not in folders:
                issues.append(["失效归属",aid,fid])
    for k in physical.keys()-expected.keys():
        issues.append(["未登记",physical[k]])
    for ids in expected.values():
        if len(ids)>1:
            issues.append(["同路径多 ID",ids])
    siblings = defaultdict(list)
    for fid, f in folders.items():
        if not fid.startswith("f-"):
            continue
        siblings[(f.get("parent"),normal(f["name"].strip()))].append(fid)
        seen, cur = set(), fid
        while cur:
            if cur in seen or cur not in folders or not cur.startswith("f-"):
                issues.append(["专题层级异常",fid,cur])
                break
            seen.add(cur)
            cur = folders[cur].get("parent")
    for ids in siblings.values():
        if len(ids)>1:
            issues.append(["同级同名专题",ids])
    groups = defaultdict(list)
    for size, group in sizes.items():
        if len(group)<2:
            continue
        for rel, sig in group:
            key = digest(vault/rel,sig) if verify else size
            groups[key].append(rel)
    return {"索引资产":len(assets),"外部入口未读取":external,"实体数":count,
            "专题":sum(map(len,siblings.values())),"异常":issues,"未检查内容的隐藏项、链接或大文件":skipped,
            "同内容候选（SHA-256）" if verify else "同大小候选（未读取正文）":[v for v in groups.values() if len(v)>1]}

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--hash", action="store_true", help="仅对不超过 50 MB 且有同大小候选的文件计算 SHA-256")
    args = parser.parse_args()
    print(json.dumps(audit(Path(__file__).resolve().parents[4]/"Obsidian Vault",args.hash),ensure_ascii=False,indent=2))
