#!/usr/bin/env python3
"""
Claude Code -> Antigravity Concurrent Task Bridge (Master-Worker Push Orchestrator)

Enables Claude Code (Tech Lead) to dispatch scoped performance / testing / analysis tasks
to Antigravity (`agy` CLI) in the background (`Bash(..., run_in_background: true)`) while
Claude continues visual / 3D / UX work concurrently on the main workspace:

  - Zero polling: script exits on completion, triggering Claude Code's native push wakeup
    (`<task-notification>`), or optionally wakes a detached Claude session (`--wake-claude`).
  - Zero workspace clobber: `--mode sandbox` builds a sub-100ms macOS APFS CoW clone of the
    live workspace (including uncommitted edits!), runs Antigravity in complete isolation,
    validates changed paths against the forbidden visual blacklist + allowed whitelist, and
    emits a clean minimal diff (`agent-bus/results/<task_id>.patch`) for Claude to inspect
    and apply with `git apply`.
  - Warm cache reuse: persists per-slot `conversation_id` in `agent-bus/worker-state.json`
    so `--resume-worker` reuses Antigravity's prompt cache via `agy -r <id>`.

Usage:
  python3 tools/agent-bridge/dispatch_agy.py quota
  python3 tools/agent-bridge/dispatch_agy.py status
  python3 tools/agent-bridge/dispatch_agy.py run --task-id perf-001 --mode readonly --goal "..."
  python3 tools/agent-bridge/dispatch_agy.py run --task-id perf-002 --mode sandbox \\
      --allowed-paths "serve.py,web/glb.js" --accept-cmd "bash tools/dev/verify.sh" --goal "..."
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
AGENT_BUS = REPO_ROOT / "agent-bus"
RESULTS_DIR = AGENT_BUS / "results"
INBOX_CLAUDE = AGENT_BUS / "inbox-claude"
STATE_FILE = AGENT_BUS / "worker-state.json"

DEFAULT_AGY_BIN = os.environ.get("AGY_BIN", os.path.expanduser("~/.gemini/bin/agy"))
DEFAULT_CLAUDE_BIN = os.environ.get("CLAUDE_BIN", os.path.expanduser("~/.local/bin/claude"))

# Hard-coded visual / 3D / UX off-limits paths (from agent-bus/ANTIGRAVITY_PROFILE.md).
# Antigravity may NEVER edit these unless Claude explicitly passes --allow-visual-perf <path>.
FORBIDDEN_VISUAL_PATHS: tuple[str, ...] = (
    "web/parrot.js",
    "web/watch.js",
    "web/chamber.js",
    "web/props.js",
    "web/worldmap.js",
    "web/notepaper.js",
    "web/magnifier.js",
    "web/style.css",
    "web/img/",
    "web/assets/models/",
    "tools/study_assets/build_",
    "tools/study_assets/prepare_",
)

# Files owned exclusively by the orchestrator / Claude master bus (worker must not edit directly)
BRIDGE_MANAGED_PREFIXES: tuple[str, ...] = (
    "agent-bus/",
    "CLAUDE.md",
    "AGENTS.md",
)

# Large read-only directories symlinked into the APFS sandbox (all gitignored)
SANDBOX_SYMLINK_DIRS: tuple[str, ...] = (
    ".venv-mlx",
    ".venv",
    "cache",
    "web/data",
    "web/assets",
)

SANDBOX_SKIP_TOP: set[str] = {
    ".git",
    ".claude",
    "__pycache__",
    ".DS_Store",
}

ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[a-zA-Z]|\r")


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def sanitize_task_id(raw: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "-", raw.strip()).strip("-")
    if not cleaned:
        raise ValueError("task_id must contain at least one alphanumeric character")
    return cleaned[:64]


def strip_ansi(text: str) -> str:
    return ANSI_RE.sub("", text)


def parse_csv_paths(raw: str | None) -> list[str]:
    if not raw:
        return []
    out: list[str] = []
    for part in raw.split(","):
        p = part.strip().lstrip("./")
        if p:
            out.append(p)
    return out


def path_matches_rule(rel_path: str, rule: str) -> bool:
    rp = rel_path.lstrip("./")
    rr = rule.lstrip("./")
    if rr.endswith("/"):
        return rp.startswith(rr)
    if rr.endswith("_"):
        return rp.startswith(rr)
    return rp == rr or rp.startswith(rr + "/")


def validate_changed_paths(
    changed_paths: list[str],
    mode: str,
    allowed_paths: list[str],
    allow_visual_perf: list[str],
) -> tuple[bool, list[str]]:
    """Enforce strict readonly / forbidden-visual / allowed-whitelist policy on all modified paths."""
    violations: list[str] = []
    for raw in changed_paths:
        p = raw.lstrip("./")
        if not p:
            continue
        if mode == "readonly":
            violations.append(f"readonly-violation:{p}")
            continue
        if any(path_matches_rule(p, b) for b in BRIDGE_MANAGED_PREFIXES):
            violations.append(f"bridge-managed:{p}")
            continue
        is_forbidden = any(path_matches_rule(p, f) for f in FORBIDDEN_VISUAL_PATHS)
        explicitly_allowed_visual = any(path_matches_rule(p, av) for av in allow_visual_perf)
        if is_forbidden and not explicitly_allowed_visual:
            violations.append(f"forbidden-visual:{p}")
            continue
        if allowed_paths:
            ok_allow = any(path_matches_rule(p, a) for a in allowed_paths) or explicitly_allowed_visual
            if not ok_allow:
                violations.append(f"outside-allowed-paths:{p}")
    return (len(violations) == 0, violations)


def load_worker_state(state_path: Path = STATE_FILE) -> dict[str, Any]:
    if not state_path.exists():
        return {"slots": {}, "recent_tasks": []}
    try:
        return json.loads(state_path.read_text(encoding="utf-8"))
    except Exception:
        return {"slots": {}, "recent_tasks": []}


def save_worker_state(state: dict[str, Any], state_path: Path = STATE_FILE) -> None:
    state_path.parent.mkdir(parents=True, exist_ok=True)
    # (one temp file per process: two dispatches at once otherwise raced on the same name and one of them died)
    tmp = state_path.with_suffix(f".json.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    os.replace(tmp, state_path)


def clone_entry(src: Path, dst: Path) -> None:
    """Fast macOS APFS CoW clone with portable shutil fallback."""
    if sys.platform == "darwin":
        res = subprocess.run(["cp", "-cR", str(src), str(dst)], capture_output=True, text=True)
        if res.returncode == 0:
            return
    if src.is_dir():
        shutil.copytree(src, dst, symlinks=True)
    else:
        shutil.copy2(src, dst)


def create_apfs_sandbox(repo_root: Path, task_id: str) -> Path:
    """
    Create an isolated copy-on-write snapshot of the live workspace (including uncommitted edits!)
    under /tmp/agy-sandbox-<task_id>, symlinking heavy gitignored dirs (`web/assets`, `web/data`,
    `cache`, `.venv-mlx`) so setup takes < 0.2s and 0 extra disk, and initialize a temporary git
    baseline for exact diff extraction.
    """
    sandbox = Path(tempfile.gettempdir()) / f"agy-sandbox-{task_id}-{os.getpid()}"
    if sandbox.exists():
        shutil.rmtree(sandbox)
    sandbox.mkdir(parents=True, exist_ok=True)

    top_symlinks = {p for p in SANDBOX_SYMLINK_DIRS if "/" not in p}
    nested_symlinks = {p for p in SANDBOX_SYMLINK_DIRS if "/" in p}

    for entry in repo_root.iterdir():
        name = entry.name
        if name in SANDBOX_SKIP_TOP:
            continue
        dst = sandbox / name
        if name in top_symlinks:
            dst.symlink_to(entry.resolve())
        elif name == "web":
            # Clone web/ children individually so heavy web/data & web/assets are symlinked cleanly
            dst.mkdir(parents=True, exist_ok=True)
            for child in entry.iterdir():
                rel = f"web/{child.name}"
                cdst = dst / child.name
                if rel in nested_symlinks:
                    cdst.symlink_to(child.resolve())
                elif child.name not in (".DS_Store", "__pycache__"):
                    clone_entry(child, cdst)
        else:
            clone_entry(entry, dst)

    # Initialize isolated baseline git repo inside sandbox for exact diff capture
    git_env = {**os.environ, "GIT_AUTHOR_NAME": "agy-sandbox", "GIT_AUTHOR_EMAIL": "agy@local",
               "GIT_COMMITTER_NAME": "agy-sandbox", "GIT_COMMITTER_EMAIL": "agy@local"}
    subprocess.run(["git", "init", "-q"], cwd=sandbox, env=git_env, check=True, capture_output=True)
    # Exclude symlinks & transient caches via local .git/info/exclude (without touching tracked .gitignore)
    exclude_file = sandbox / ".git" / "info" / "exclude"
    exclude_file.write_text(
        "\n".join([*SANDBOX_SYMLINK_DIRS, "notes", "__pycache__", "*.pyc", ".DS_Store"]) + "\n",
        encoding="utf-8",
    )
    for cmd in (
        ["git", "add", "-A"],
        ["git", "commit", "-q", "--allow-empty", "-m", "sandbox-baseline"],
    ):
        subprocess.run(cmd, cwd=sandbox, env=git_env, check=True, capture_output=True)
    return sandbox


def extract_sandbox_diff(sandbox: Path) -> tuple[list[str], str]:
    """Capture both modified and newly created non-ignored files in sandbox as a clean unified patch."""
    # Register untracked non-ignored files with intent-to-add so `git diff HEAD` includes them
    untracked = subprocess.run(
        ["git", "ls-files", "--others", "--exclude-standard"],
        cwd=sandbox, capture_output=True, text=True, check=True,
    ).stdout.splitlines()
    clean_untracked = [p for p in untracked if p and not p.endswith(".pyc") and "__pycache__/" not in p]
    if clean_untracked:
        subprocess.run(["git", "add", "-N", "--", *clean_untracked], cwd=sandbox, check=True, capture_output=True)

    changed = subprocess.run(
        ["git", "diff", "--name-only", "HEAD"],
        cwd=sandbox, capture_output=True, text=True, check=True,
    ).stdout.splitlines()
    changed = [p.strip() for p in changed if p.strip()]
    patch = subprocess.run(
        ["git", "diff", "HEAD"],
        cwd=sandbox, capture_output=True, text=True, check=True,
    ).stdout
    return changed, patch


def snapshot_tree_hashes(root: Path, paths: list[str] | None = None) -> dict[str, str]:
    """Lightweight SHA-256 snapshot of tracked/non-ignored files for readonly/direct drift detection."""
    res = subprocess.run(
        ["git", "ls-files", "-co", "--exclude-standard"],
        cwd=root, capture_output=True, text=True,
    )
    if res.returncode != 0:
        return {}
    hashes: dict[str, str] = {}
    for rel in res.stdout.splitlines():
        # (the bridge's own bookkeeping is written while the worker runs: not the worker's changes)
        if not rel or rel.startswith("agent-bus/results/") or rel == "agent-bus/worker-state.json":
            continue
        if paths and not any(path_matches_rule(rel, r) for r in paths):
            continue
        fp = root / rel
        if fp.is_file() and not fp.is_symlink():
            try:
                hashes[rel] = hashlib.sha256(fp.read_bytes()).hexdigest()
            except OSError:
                pass
    return hashes


def diff_snapshots(before: dict[str, str], after: dict[str, str]) -> list[str]:
    changed: list[str] = []
    for k in sorted(set(before) | set(after)):
        if before.get(k) != after.get(k):
            changed.append(k)
    return changed


def build_worker_prompt(
    task_id: str,
    goal: str,
    mode: str,
    allowed_paths: list[str],
    allow_visual_perf: list[str],
    accept_cmd: str | None,
) -> str:
    allow_txt = ", ".join(allowed_paths) if allowed_paths else ("(只读模式，严禁修改任何文件)" if mode == "readonly" else "(仅限非视觉性能文件)")
    vis_txt = ", ".join(allow_visual_perf) if allow_visual_perf else "无（所有视觉/3D/样式文件严格禁止触碰）"
    accept_txt = accept_cmd or "无需额外命令（仅按目标输出量化分析）"
    return f"""你是 Antigravity 专职工程与性能优化 Worker，当前由 **Claude Code（本项目唯一 Tech Lead）** 派单唤醒。

## 任务契约（严格遵守，违约改动会被桥接护栏直接拒收）
- **Task ID**: `{task_id}`
- **运行模式**: `{mode}`（{"严禁写任何文件！只可执行只读命令：grep、sed -n、head、tail、wc、ls、cat、nl、git diff、git log、git show、git grep（rg 没装）。命令被拒绝时不要停下，换一条允许的命令继续。每次只跑一条简单命令：不要用管道 |、&&、;、重定向，也不要 cd，直接写绝对路径或相对仓库根的路径。其他命令（包括起服务、跑测试）以及组合命令，在无头模式下都会被自动拒绝，任务会空手结束。" if mode == "readonly" else "你运行在隔离工作区中，只允许修改白名单内文件；严禁触碰 `agent-bus/`、`CLAUDE.md`、`AGENTS.md` 或任何视觉/建模/样式文件！所有命令都必须在前台运行并等到结束：你一停止输出，本次会话就结束，后台任务随之作废，“正在等待”不算结果。单条命令超过 2 分钟的，拆成几条。"}）
- **允许改动路径白名单**: `{allow_txt}`
- **特批纯性能改动路径**: `{vis_txt}`
- **验收命令**: `{accept_txt}`
- **并发防冲突硬规矩**：
  1. 如需起本地测试服务器，**仅限使用端口 `8767`**（严禁碰 8765 用户浏览器与 8766 Claude 专用端口）；
  2. 严禁运行 `tools/dev/bump.py`（会改写 10 个视觉文件 `?v=`）；
  3. 严禁 `git commit` / `git push`；
  4. 结束前清理你自己启动的临时进程与临时文件；
  5. 只回报**客观可量化指标**（ms、FPS、帧数、字节数、精确行号与退出码），禁止做任何主观视觉评价。

## Claude Code 下达的任务目标
{goal}

## 回复格式（简洁、结构化、供 Claude 3 秒决策）
1. **结论摘要**（1-3 句）
2. **量化对比**（Before → After 数值或定位到的精确瓶颈行号）
3. **改动文件清单**（只读任务写“无”）
4. **验证结果与风险提示**
"""


def parse_agy_json(stdout: str) -> dict[str, Any]:
    """Extract the final JSON object emitted by `agy --output-format json`."""
    text = stdout.strip()
    if not text:
        return {}
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        # Handle any leading warning lines before JSON object
        for line in reversed(text.splitlines()):
            line = line.strip()
            if line.startswith("{") and line.endswith("}"):
                try:
                    return json.loads(line)
                except json.JSONDecodeError:
                    continue
    return {"raw_stdout": text}


def cmd_quota(args: argparse.Namespace) -> int:
    res = subprocess.run([args.agy_bin, "usage"], capture_output=True, text=True, timeout=30)
    out = strip_ansi(res.stdout + ("\n" + res.stderr if res.stderr else ""))
    lines = [ln.rstrip() for ln in out.splitlines() if ln.strip() and not ln.strip().startswith(("⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"))]
    print("\n".join(lines))
    return res.returncode


def cmd_status(_args: argparse.Namespace) -> int:
    state = load_worker_state()
    print(json.dumps(state, indent=2, ensure_ascii=False))
    return 0


def cmd_run(args: argparse.Namespace) -> int:
    task_id = sanitize_task_id(args.task_id or f"T-{dt.datetime.now().strftime('%Y%m%d-%H%M%S')}")
    goal = args.goal
    if args.goal_file:
        goal = Path(args.goal_file).read_text(encoding="utf-8").strip()
    if not goal:
        print(json.dumps({"task_id": task_id, "status": "ERROR", "error": "Either --goal or --goal-file is required"}))
        return 1

    allowed_paths = parse_csv_paths(args.allowed_paths)
    allow_visual_perf = parse_csv_paths(args.allow_visual_perf)
    if args.mode == "direct" and not allowed_paths and not allow_visual_perf:
        print(json.dumps({"task_id": task_id, "status": "ERROR", "error": "--mode direct requires explicit --allowed-paths"}))
        return 1

    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    INBOX_CLAUDE.mkdir(parents=True, exist_ok=True)

    state = load_worker_state()
    slot_info = state.setdefault("slots", {}).get(args.slot, {})
    resume_id = slot_info.get("conversation_id") if (args.resume_worker and not args.fresh) else None

    started_at = utc_now_iso()
    sandbox: Path | None = None
    before_hashes: dict[str, str] = {}
    work_cwd = REPO_ROOT

    try:
        if args.mode in ("sandbox", "measure"):
            sandbox = create_apfs_sandbox(REPO_ROOT, task_id)
            work_cwd = sandbox
        else:
            before_hashes = snapshot_tree_hashes(REPO_ROOT)

        prompt = build_worker_prompt(task_id, goal, args.mode, allowed_paths, allow_visual_perf, args.accept_cmd)
        # (a model name that ends in its effort, e.g. gemini-4-neon-medium, takes no other)
        baked = args.model.rsplit("-", 1)[-1] in ("low", "medium", "high")
        agy_cmd = [
            args.agy_bin,
            "-p", prompt,
            "--model", args.model,
            *([] if baked else ["--effort", args.effort]),
            "--output-format", "json",
            "--print-timeout", f"{args.timeout}s",
        ]
        if args.mode == "readonly":
            # (headless agy cannot ask for permission: without these rules a readonly worker could not even search, and came back empty)
            ro = {"permissions": {"allow": [f"command({c})" for c in (
                "rg", "grep", "sed -n", "head", "tail", "wc", "ls", "cat", "nl", "git diff", "git log", "git show", "git status", "git grep")]}}
            agy_cmd.extend(["--mode", "plan", "--sandbox", "--settings", json.dumps(ro)])
        elif args.mode == "measure":
            # (the user's leave of 2026-12-22 to run commands: for this session only, in a clone of the repository, what measuring needs)
            ms = {"permissions": {"allow": [f"command({c})" for c in (
                "rg", "grep", "sed", "awk", "head", "tail", "wc", "ls", "cat", "nl", "find", "sort", "uniq", "cut", "jq", "echo", "date", "sleep", "mkdir", "cp", "cd", "pwd",
                "python3", "node", "bash tools", "curl -s http://127.0.0.1", "curl http://127.0.0.1", "ps", "lsof", "kill", "uptime", "top -l",
                "git diff", "git log", "git show", "git status", "git grep")],
                "deny": [f"command({c})" for c in ("git push", "git commit", "sudo", "rm -rf /", "rm -rf ~")]}}
            agy_cmd.extend(["--mode", "auto", "--settings", json.dumps(ms)])
        else:
            agy_cmd.extend(["--mode", "auto", "--dangerously-skip-permissions"])
        if resume_id:
            agy_cmd.extend(["-r", resume_id])

        # Record running status for visibility while concurrent
        state["slots"][args.slot] = {
            **slot_info,
            "state": "RUNNING",
            "active_task_id": task_id,
            "started_at": started_at,
            "mode": args.mode,
        }
        save_worker_state(state)

        proc = subprocess.run(
            agy_cmd,
            cwd=work_cwd,
            capture_output=True,
            text=True,
            timeout=args.timeout + 30,
        )
        parsed = parse_agy_json(proc.stdout)
        conv_id = parsed.get("conversation_id") or resume_id
        response_text = parsed.get("response") or parsed.get("raw_stdout") or ""
        agy_status = parsed.get("status") or ("SUCCESS" if proc.returncode == 0 else "FAILED")

        # Save raw worker stderr/stdout log
        log_path = RESULTS_DIR / f"{task_id}.log"
        log_path.write_text(
            f"CMD: {' '.join(agy_cmd[:6])} ...\nCWD: {work_cwd}\nEXIT: {proc.returncode}\n\n"
            f"=== STDERR ===\n{proc.stderr}\n\n=== RAW STDOUT ===\n{proc.stdout}\n",
            encoding="utf-8",
        )

        # Capture diff & run hard path policy enforcement
        changed_files: list[str] = []
        patch_text = ""
        if args.mode in ("sandbox", "measure") and sandbox is not None:
            changed_files, patch_text = extract_sandbox_diff(sandbox)
        else:
            after_hashes = snapshot_tree_hashes(REPO_ROOT)
            changed_files = diff_snapshots(before_hashes, after_hashes)

        policy_ok, policy_violations = validate_changed_paths(
            changed_files, args.mode, allowed_paths, allow_visual_perf
        )

        # Run objective acceptance command inside the same execution dir if policy passed
        accept_result: dict[str, Any] | None = None
        if args.accept_cmd and policy_ok:
            acc = subprocess.run(
                args.accept_cmd,
                cwd=work_cwd,
                shell=True,
                capture_output=True,
                text=True,
                timeout=300,
            )
            accept_result = {
                "cmd": args.accept_cmd,
                "exit_code": acc.returncode,
                "stdout_tail": "\n".join(acc.stdout.splitlines()[-40:]),
                "stderr_tail": "\n".join(acc.stderr.splitlines()[-25:]),
            }

        patch_path: Path | None = None
        if patch_text:
            patch_path = RESULTS_DIR / (f"{task_id}.patch" if policy_ok else f"{task_id}.rejected.patch")
            patch_path.write_text(patch_text, encoding="utf-8")

        final_status = "SUCCESS"
        if not policy_ok:
            final_status = "POLICY_VIOLATION"
        elif proc.returncode != 0 or agy_status not in ("SUCCESS", "OK"):
            final_status = "WORKER_ERROR"
        elif not response_text.strip():
            # (it says SUCCESS with nothing in it when a tool it needed was refused, perf-010)
            final_status = "EMPTY_RESPONSE"
        elif accept_result and accept_result["exit_code"] != 0:
            final_status = "ACCEPT_FAILED"

        finished_at = utc_now_iso()
        report_data: dict[str, Any] = {
            "task_id": task_id,
            "status": final_status,
            "mode": args.mode,
            "slot": args.slot,
            "model": args.model,
            "effort": args.effort,
            "conversation_id": conv_id,
            "started_at": started_at,
            "finished_at": finished_at,
            "duration_seconds": parsed.get("duration_seconds"),
            "usage": parsed.get("usage"),
            "policy_ok": policy_ok,
            "policy_violations": policy_violations,
            "changed_files": changed_files,
            "patch_file": str(patch_path.relative_to(REPO_ROOT)) if patch_path else None,
            "accept_result": accept_result,
            "result_md": f"agent-bus/results/{task_id}.md",
            "log_file": f"agent-bus/results/{task_id}.log",
        }

        json_path = RESULTS_DIR / f"{task_id}.json"
        json_path.write_text(json.dumps(report_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

        # Write crisp Markdown summary for Claude Code
        md_lines = [
            f"# Antigravity 任务回报 · `{task_id}`",
            "",
            f"- **最终状态**：`{final_status}`（`policy_ok={policy_ok}`）",
            f"- **模式 / 槽位 / 模型**：`{args.mode}` / `{args.slot}` / `{args.model}` (`effort={args.effort}`)",
            f"- **会话 ID**：`{conv_id}`（耗时 `{parsed.get('duration_seconds')}` s）",
            f"- **改动文件**：`{', '.join(changed_files) if changed_files else '无'}`",
            f"- **Patch 文件**：`{report_data['patch_file'] or '无'}`",
        ]
        if policy_violations:
            md_lines.extend(["", "## 护栏违规拦截（已拒收，禁止应用）", *[f"- `{v}`" for v in policy_violations]])
        if accept_result:
            md_lines.extend([
                "",
                f"## 客观验收命令（exit={accept_result['exit_code']}）",
                f"- 命令：`{accept_result['cmd']}`",
                "```text",
                accept_result["stdout_tail"] or "(no stdout)",
                "```",
            ])
            if accept_result["stderr_tail"]:
                md_lines.extend(["```text", accept_result["stderr_tail"], "```"])
        md_lines.extend(["", "## Worker 回报正文", "", response_text.strip() or "(empty response)", ""])
        md_path = RESULTS_DIR / f"{task_id}.md"
        md_path.write_text("\n".join(md_lines), encoding="utf-8")

        # Drop concise notification into Claude's inbox so even cross-session handoff sees it
        inbox_note = INBOX_CLAUDE / f"{task_id}-done.md"
        inbox_note.write_text(
            f"# {task_id} 完成回报（{final_status}）\n\n"
            f"- 状态：`{final_status}` | `policy_ok={policy_ok}`\n"
            f"- 改动文件：`{', '.join(changed_files) if changed_files else '无'}`\n"
            f"- 完整报告：`agent-bus/results/{task_id}.md`\n"
            + (f"- 待审补丁：`git apply --check {report_data['patch_file']}`\n" if (patch_path and policy_ok) else ""),
            encoding="utf-8",
        )

        # Persist warm conversation_id & recent history
        state = load_worker_state()
        state.setdefault("slots", {})[args.slot] = {
            "state": "IDLE",
            "conversation_id": conv_id,
            "last_task_id": task_id,
            "last_status": final_status,
            "updated_at": finished_at,
        }
        recent = state.setdefault("recent_tasks", [])
        recent.append({
            "task_id": task_id,
            "status": final_status,
            "mode": args.mode,
            "finished_at": finished_at,
            "patch_file": report_data["patch_file"],
        })
        state["recent_tasks"] = recent[-20:]
        save_worker_state(state)

        # Optional: explicitly wake a detached Claude session if requested
        if args.wake_claude:
            wake_msg = (
                f"Antigravity 已完成后台任务 {task_id}（状态 {final_status}）。"
                f"请阅读 agent-bus/results/{task_id}.md"
                + (f" 并审核补丁 {report_data['patch_file']}。" if (patch_path and policy_ok) else "。")
            )
            subprocess.run(
                [args.claude_bin, "-p", "--resume", args.wake_claude, wake_msg],
                cwd=REPO_ROOT, capture_output=True, text=True, timeout=120,
            )

        # Compact machine-readable summary printed to stdout -> delivered directly via Claude's <task-notification>!
        print(json.dumps({
            "task_id": task_id,
            "status": final_status,
            "policy_ok": policy_ok,
            "policy_violations": policy_violations,
            "changed_files": changed_files,
            "patch_file": report_data["patch_file"],
            "accept_exit_code": accept_result["exit_code"] if accept_result else None,
            "result_md": report_data["result_md"],
            "conversation_id": conv_id,
            "duration_seconds": parsed.get("duration_seconds"),
        }, ensure_ascii=False))

        if final_status == "POLICY_VIOLATION":
            return 2
        return 0 if final_status == "SUCCESS" else 1
    finally:
        if sandbox is not None and sandbox.exists() and not args.keep_sandbox:
            shutil.rmtree(sandbox, ignore_errors=True)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Claude Code -> Antigravity concurrent worker dispatcher")
    p.add_argument("--agy-bin", default=DEFAULT_AGY_BIN, help="Path to agy binary")
    p.add_argument("--claude-bin", default=DEFAULT_CLAUDE_BIN, help="Path to claude binary")
    sub = p.add_subparsers(dest="cmd", required=True)

    sub.add_parser("quota", help="Show live Antigravity quota via `agy usage`")
    sub.add_parser("status", help="Show persistent worker slots and recent tasks")

    r = sub.add_parser("run", help="Dispatch a scoped task to Antigravity")
    r.add_argument("--task-id", help="Unique task identifier (e.g., perf-001)")
    r.add_argument("--goal", help="Task goal and acceptance criteria")
    r.add_argument("--goal-file", help="Read task goal from a markdown/text file")
    r.add_argument("--mode", choices=("readonly", "measure", "sandbox", "direct"), default="readonly")
    r.add_argument("--slot", default="perf", help="Worker conversation slot name (perf, qa, audit)")
    r.add_argument("--resume-worker", action="store_true", help="Reuse warm conversation_id for this slot")
    r.add_argument("--fresh", action="store_true", help="Force a fresh Antigravity conversation")
    r.add_argument("--model", default="gemini-4-neon-medium")
    r.add_argument("--effort", choices=("low", "medium", "high", "xhigh", "max"), default="medium")
    r.add_argument("--timeout", type=int, default=480, help="Print timeout in seconds")
    r.add_argument("--allowed-paths", help="Comma-separated relative file/dir whitelist")
    r.add_argument("--allow-visual-perf", help="Explicit perf-only override for a visual file")
    r.add_argument("--accept-cmd", help="Objective shell verification command run after worker finishes")
    r.add_argument("--wake-claude", help="Optional detached Claude session ID to wake on completion")
    r.add_argument("--keep-sandbox", action="store_true", help="Keep /tmp sandbox dir for debugging")
    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.cmd == "quota":
        return cmd_quota(args)
    if args.cmd == "status":
        return cmd_status(args)
    if args.cmd == "run":
        return cmd_run(args)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
