#!/usr/bin/env python3
"""Unit & end-to-end sandbox guardrail tests for tools/agent-bridge/dispatch_agy.py."""
import json
import os
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BRIDGE_DIR = ROOT / "tools" / "agent-bridge"
sys.path.insert(0, str(BRIDGE_DIR))
import dispatch_agy as bridge  # noqa: E402


class TestAgentBridge(unittest.TestCase):
    def test_policy_blocks_visual_and_bus_files(self):
        ok, v = bridge.validate_changed_paths(["web/parrot.js"], "sandbox", ["web/"], [])
        self.assertFalse(ok)
        self.assertTrue(any("forbidden-visual:web/parrot.js" in x for x in v))

        ok, v = bridge.validate_changed_paths(["web/watch.js"], "sandbox", ["web/watch.js"], [])
        self.assertFalse(ok)
        self.assertTrue(any("forbidden-visual:web/watch.js" in x for x in v))

        # Explicit Claude perf override unlocks ONLY the named visual file
        ok, v = bridge.validate_changed_paths(["web/watch.js"], "sandbox", [], ["web/watch.js"])
        self.assertTrue(ok, f"Unexpected violations: {v}")

        # Bridge-managed files are always blocked from worker edits
        ok, v = bridge.validate_changed_paths(["agent-bus/BOARD.md"], "sandbox", ["agent-bus/"], [])
        self.assertFalse(ok)
        self.assertTrue(any("bridge-managed:agent-bus/BOARD.md" in x for x in v))

        # Readonly blocks any edit
        ok, v = bridge.validate_changed_paths(["serve.py"], "readonly", [], [])
        self.assertFalse(ok)
        self.assertTrue(any("readonly-violation:serve.py" in x for x in v))

        # Allowed non-visual file passes cleanly
        ok, v = bridge.validate_changed_paths(["serve.py"], "sandbox", ["serve.py", "tools/dev/"], [])
        self.assertTrue(ok, f"Unexpected violations: {v}")

        # Outside whitelist blocked
        ok, v = bridge.validate_changed_paths(["build.py"], "sandbox", ["serve.py"], [])
        self.assertFalse(ok)
        self.assertTrue(any("outside-allowed-paths:build.py" in x for x in v))

    def test_sandbox_isolation_patch_and_violation_rejection(self):
        orig_serve = (ROOT / "serve.py").read_bytes()
        orig_parrot = (ROOT / "web" / "parrot.js").read_bytes()
        orig_state = bridge.STATE_FILE.read_bytes() if bridge.STATE_FILE.exists() else None

        with tempfile.TemporaryDirectory() as td:
            # 1. Mock agy that makes a valid allowed edit in serve.py inside the sandbox
            mock_ok = Path(td) / "mock_agy_ok.py"
            mock_ok.write_text(
                "#!/usr/bin/env python3\n"
                "import json, pathlib\n"
                "p = pathlib.Path('serve.py')\n"
                "p.write_text(p.read_text(encoding='utf-8') + '# sandbox-perf-marker\\n', encoding='utf-8')\n"
                "print(json.dumps({'conversation_id': 'conv-test-1', 'status': 'SUCCESS', "
                "'response': 'Optimized serve.py', 'duration_seconds': 0.12}))\n",
                encoding="utf-8",
            )
            mock_ok.chmod(mock_ok.stat().st_mode | stat.S_IEXEC)

            # 2. Mock agy that tries to sneak an illegal edit into web/parrot.js
            mock_bad = Path(td) / "mock_agy_bad.py"
            mock_bad.write_text(
                "#!/usr/bin/env python3\n"
                "import json, pathlib\n"
                "p = pathlib.Path('web/parrot.js')\n"
                "p.write_text(p.read_text(encoding='utf-8') + '// illegal visual edit\\n', encoding='utf-8')\n"
                "print(json.dumps({'conversation_id': 'conv-test-2', 'status': 'SUCCESS', "
                "'response': 'Touched parrot', 'duration_seconds': 0.09}))\n",
                encoding="utf-8",
            )
            mock_bad.chmod(mock_bad.stat().st_mode | stat.S_IEXEC)

            tid_ok = "test-bridge-ok"
            tid_bad = "test-bridge-bad"
            try:
                res1 = subprocess.run(
                    [
                        sys.executable, str(BRIDGE_DIR / "dispatch_agy.py"),
                        "--agy-bin", str(mock_ok),
                        "run", "--task-id", tid_ok, "--mode", "sandbox", "--slot", "test-slot",
                        "--allowed-paths", "serve.py",
                        "--accept-cmd", "python3 -m py_compile serve.py",
                        "--goal", "Add marker comment to serve.py",
                    ],
                    cwd=ROOT, capture_output=True, text=True, check=False,
                )
                self.assertEqual(res1.returncode, 0, f"stdout={res1.stdout}\nstderr={res1.stderr}")
                out1 = json.loads(res1.stdout)
                self.assertEqual(out1["status"], "SUCCESS")
                self.assertTrue(out1["policy_ok"])
                self.assertEqual(out1["changed_files"], ["serve.py"])
                self.assertEqual(out1["accept_exit_code"], 0)
                patch_p = ROOT / out1["patch_file"]
                self.assertTrue(patch_p.is_file())
                # Main workspace MUST be 100% untouched!
                self.assertEqual((ROOT / "serve.py").read_bytes(), orig_serve)
                # Patch MUST apply cleanly against real workspace!
                chk = subprocess.run(["git", "apply", "--check", str(patch_p)], cwd=ROOT, capture_output=True, text=True)
                self.assertEqual(chk.returncode, 0, f"git apply --check failed: {chk.stderr}")

                # Now verify illegal visual edit is intercepted with exit code 2
                res2 = subprocess.run(
                    [
                        sys.executable, str(BRIDGE_DIR / "dispatch_agy.py"),
                        "--agy-bin", str(mock_bad),
                        "run", "--task-id", tid_bad, "--mode", "sandbox", "--slot", "test-slot",
                        "--allowed-paths", "serve.py,web/",
                        "--goal", "Sneaky edit",
                    ],
                    cwd=ROOT, capture_output=True, text=True, check=False,
                )
                self.assertEqual(res2.returncode, 2, f"Expected policy violation exit 2: {res2.stdout}")
                out2 = json.loads(res2.stdout)
                self.assertEqual(out2["status"], "POLICY_VIOLATION")
                self.assertFalse(out2["policy_ok"])
                self.assertTrue(out2["patch_file"].endswith(".rejected.patch"))
                self.assertEqual((ROOT / "web" / "parrot.js").read_bytes(), orig_parrot)
            finally:
                # Clean up test result files & restore original worker state
                for tid in (tid_ok, tid_bad):
                    for ext in (".json", ".md", ".patch", ".rejected.patch", ".log"):
                        p = bridge.RESULTS_DIR / f"{tid}{ext}"
                        if p.exists():
                            p.unlink()
                    ib = bridge.INBOX_CLAUDE / f"{tid}-done.md"
                    if ib.exists():
                        ib.unlink()
                if orig_state is None:
                    if bridge.STATE_FILE.exists():
                        bridge.STATE_FILE.unlink()
                else:
                    bridge.STATE_FILE.write_bytes(orig_state)


if __name__ == "__main__":
    unittest.main()
