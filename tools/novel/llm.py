# -*- coding: utf-8 -*-
"""One-shot, tool-less calls to the two subscriptions' command lines, each answering in JSON
of a given shape: `claude -p` (Claude Code) and `agy -p` (Antigravity, Gemini). A call has no
memory: what it needs is in its prompt, what it did is in its answer."""
import json
import os
import re
import shutil
import subprocess
import tempfile
import time

CLAUDE = shutil.which("claude") or os.path.expanduser("~/.local/bin/claude")
AGY = os.path.expanduser("~/.gemini/bin/agy")
# stop starting calls beyond these (what is done is kept; run again after the reset)
CLAUDE_MAX = {"five_hour": 0.90, "seven_day": 0.90}
GEMINI_MIN = {"5h": 8, "week": 5}                    # percent remaining
# agy cuts a longer prompt short without a word: seen 2026-12-10, somewhere between 152k and 180k
# characters (every call above it was billed the same 58k input tokens)
GEMINI_PROMPT_MAX = 160_000


class Refused(Exception):
    """The model's safeguards declined the text."""


class OutOfQuota(Exception):
    """A window is (nearly) used up."""


class Failed(Exception):
    pass


def _empty_dir():
    """An empty folder to run in: neither CLI has any file to look at."""
    d = os.path.join(tempfile.gettempdir(), "novel-llm-empty")
    os.makedirs(d, exist_ok=True)
    return d


# ---------------------------------------------------------------- Claude Code
CLAUDE_WINDOWS = {}          # the latest utilisation heard: {"five_hour": {"utilization", "resetsAt"}}


def claude_guard():
    for name, top in CLAUDE_MAX.items():
        w = CLAUDE_WINDOWS.get(name) or {}
        if w.get("utilization", 0) >= top and time.time() < (w.get("resetsAt") or 0):
            raise OutOfQuota("Claude Code 的 %s 额度已用 %d%%，%s 重置" % (
                name, 100 * w["utilization"], time.strftime("%m-%d %H:%M", time.localtime(w["resetsAt"]))))


def claude(system, prompt, schema, model="claude-sonnet-5-5", effort="high", timeout=1500):
    claude_guard()
    t = time.time()
    try:
        r = subprocess.run(
            [CLAUDE, "-p", "--model", model, "--effort", effort, "--system-prompt", system, "--tools", "",
             "--strict-mcp-config", "--setting-sources", "", "--no-session-persistence",
             "--output-format", "stream-json", "--verbose", "--json-schema", json.dumps(schema)],
            input=prompt.encode("utf-8"), capture_output=True, cwd=_empty_dir(), timeout=timeout)
    except subprocess.TimeoutExpired:
        raise Failed("claude: no answer in %ds" % timeout)
    res = None
    for line in r.stdout.decode("utf-8", "replace").splitlines():
        try:
            e = json.loads(line)
        except ValueError:
            continue
        if e.get("type") == "result":
            res = e
        if e.get("type") == "rate_limit_event":
            CLAUDE_WINDOWS.update((e.get("rate_limit_info") or {}).get("unifiedWindows") or {})
    text = str((res or {}).get("result") or "") + r.stderr.decode("utf-8", "replace")[-600:]
    if not res or res.get("is_error") or res.get("structured_output") is None:
        if re.search(r"safeguard|usage polic|flagged|refus", text, re.I) or (res or {}).get("stop_reason") == "refusal":
            raise Refused(text[:200])
        if re.search(r"(usage|rate|session|weekly) limit|limit reached|hit your", text, re.I):
            raise OutOfQuota("Claude Code: " + text[:200])
        raise Failed("claude: " + (text[:300] or "no result"))
    u = res.get("usage") or {}
    meta = {"model": model, "effort": effort, "secs": round(time.time() - t),
            "in": sum(u.get(k, 0) for k in ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")),
            "out": u.get("output_tokens", 0), "usd": round(res.get("total_cost_usd") or 0, 4),
            "windows": {k: v.get("utilization") for k, v in CLAUDE_WINDOWS.items()}}
    return res["structured_output"], meta


# ---------------------------------------------------------------- Antigravity (Gemini)
def gemini_quota():
    """{"5h": percent left, "week": percent left, "5h_reset": ..., "week_reset": ...}"""
    out = subprocess.run([AGY, "usage"], capture_output=True, text=True, timeout=60).stdout
    q = {}
    for line in out.splitlines():
        f = line.split("\t")
        if len(f) >= 4 and f[0].startswith("Gemini"):
            k = "5h" if "Five Hour" in f[1] else "week"
            q[k], q[k + "_reset"] = float(f[2].rstrip("%")), f[3]
    return q


def gemini_guard():
    q = gemini_quota()
    for k, low in GEMINI_MIN.items():
        if q.get(k, 100) < low:
            raise OutOfQuota("Gemini 的 %s 额度只剩 %d%%，%s 重置" % (k, q[k], q.get(k + "_reset")))
    return q


def gemini(prompt, schema, model="gemini-4-neon-medium", timeout=1200):
    if len(prompt) > GEMINI_PROMPT_MAX:
        raise Failed("提示有 %d 字符，超过 agy 读得完的长度（%d）" % (len(prompt), GEMINI_PROMPT_MAX))
    gemini_guard()
    t = time.time()
    try:
        r = subprocess.run(
            [AGY, "-p", prompt, "--model", model, "--mode", "plan", "--sandbox", "--output-format", "json",
             "--json-schema", json.dumps(schema), "--print-timeout", "%ds" % timeout],
            capture_output=True, text=True, cwd=_empty_dir(), timeout=timeout + 60)
    except subprocess.TimeoutExpired:
        raise Failed("agy: no answer in %ds" % timeout)
    try:
        d = json.loads(r.stdout.strip())
    except ValueError:
        raise Failed("agy: exit %d: %s" % (r.returncode, (r.stdout + r.stderr)[:300]))
    out = d.get("structured_output")
    if not isinstance(out, dict):
        m = re.search(r"\{.*\}", d.get("response") or "", re.S)
        try:
            out = json.loads(m.group(0))
        except (AttributeError, ValueError):
            text = json.dumps(d, ensure_ascii=False)[:300]
            if re.search(r"quota|RESOURCE_EXHAUSTED|limit reached", text, re.I):
                raise OutOfQuota("agy: " + text)
            if re.search(r"safety|blocked|prohibited", text, re.I):
                raise Refused(text)
            raise Failed("agy: " + text)
    u = d.get("usage") or {}
    if u.get("input_tokens", 0) + u.get("cache_read_tokens", 0) < len(prompt) / 6:
        raise Failed("agy 只读了 %d tokens，提示有 %d 字符：像是被截断了" % (u.get("input_tokens", 0), len(prompt)))
    meta = {"model": model, "secs": round(time.time() - t), "in": u.get("input_tokens", 0),
            "out": u.get("output_tokens", 0), "thinking": u.get("thinking_tokens", 0)}
    return out, meta


# ---------------------------------------------------------------- schema helpers
def obj(**props):
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


def arr(item):
    return {"type": "array", "items": item}


STR = {"type": "string"}
