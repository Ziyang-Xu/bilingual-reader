#!/usr/bin/env python3
"""Sync ?v=<ver> cache-busting query strings across web/ and run fast static checks.

Usage:
  python3 tools/dev/bump.py           # bump all ?v= tokens to current timestamp + check
  python3 tools/dev/bump.py --check   # syntax & import check only (no edits)
  python3 tools/dev/bump.py --ver N   # set all ?v= tokens to explicit integer N
"""
import argparse
import glob
import os
import py_compile
import re
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
WEB = os.path.join(ROOT, "web")

VER_RE = re.compile(r'(\.(?:js|css|svg|png|jpg)\?v=)\d+')
IMPORT_RE = re.compile(r"""(?:from\s+|import\s*\(\s*)['"](\./[^'"?]+)(?:\?[^'"]*)?['"]""")
SCRIPT_RE = re.compile(r"""<(?:script[^>]+src|link[^>]+href)=['"]([^'"?]+)(?:\?[^'"]*)?['"]""")


def web_files():
    out = [os.path.join(WEB, "index.html")]
    out += sorted(glob.glob(os.path.join(WEB, "*.js")))
    out += sorted(glob.glob(os.path.join(WEB, "*.css")))
    return [f for f in out if os.path.isfile(f)]


def bump(ver):
    changed = []
    for path in web_files():
        src = open(path, encoding="utf-8").read()
        dst = VER_RE.sub(lambda m: m.group(1) + str(ver), src)
        if dst != src:
            with open(path, "w", encoding="utf-8") as f:
                f.write(dst)
            changed.append(os.path.relpath(path, ROOT))
    return changed


def check_syntax():
    errs = []
    # 1. JS syntax check via node --check
    js_files = sorted(glob.glob(os.path.join(WEB, "*.js"))) + sorted(
        glob.glob(os.path.join(ROOT, "tools", "**", "*.mjs"), recursive=True)
    )
    for f in js_files:
        r = subprocess.run(["node", "--check", f], capture_output=True, text=True)
        if r.returncode != 0:
            errs.append(f"JS syntax error in {os.path.relpath(f, ROOT)}:\n{r.stderr.strip()}")

    # 2. Relative ES import / HTML asset existence check
    for f in sorted(glob.glob(os.path.join(WEB, "*.js"))):
        txt = open(f, encoding="utf-8").read()
        for m in IMPORT_RE.finditer(txt):
            rel = m.group(1)
            target = os.path.normpath(os.path.join(os.path.dirname(f), rel))
            if not os.path.exists(target):
                errs.append(f"Missing JS import in {os.path.relpath(f, ROOT)}: {rel}")
    html_path = os.path.join(WEB, "index.html")
    html = open(html_path, encoding="utf-8").read()
    for m in SCRIPT_RE.finditer(html):
        rel = m.group(1)
        if rel.startswith(("http://", "https://", "#", "data:")):
            continue
        target = os.path.normpath(os.path.join(WEB, rel))
        if not os.path.exists(target):
            errs.append(f"Missing HTML asset in web/index.html: {rel}")

    # 3. Python syntax check
    py_files = [
        os.path.join(ROOT, f)
        for f in ("serve.py", "build.py", "faces.py", "flights.py", "native.py")
        if os.path.exists(os.path.join(ROOT, f))
    ]
    py_files += sorted(glob.glob(os.path.join(ROOT, "tools", "**", "*.py"), recursive=True))
    py_files += sorted(glob.glob(os.path.join(ROOT, "app", "*.py")))
    for f in py_files:
        try:
            py_compile.compile(f, doraise=True)
        except py_compile.PyCompileError as e:
            errs.append(f"Python syntax error in {os.path.relpath(f, ROOT)}: {e}")

    return errs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="syntax & import check only")
    ap.add_argument("--ver", type=int, help="explicit version integer")
    args = ap.parse_args()

    if not args.check:
        ver = args.ver or int(time.time())
        changed = bump(ver)
        print(f"bumped ?v={ver} in {len(changed)} file(s)" + (f": {', '.join(changed)}" if changed else ""))

    errs = check_syntax()
    if errs:
        print("\n".join(errs), file=sys.stderr)
        sys.exit(1)
    print("static checks OK")


if __name__ == "__main__":
    main()
