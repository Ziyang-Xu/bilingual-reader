#!/bin/bash
# A Sonnet 5.6 worker in a session of its own: tools/agent-bridge/sonnet.sh ID TASKFILE [EXTRA PROMPT]
# (the lead's Agent tool knows only the alias "sonnet", which gave 5.5). Run it in the background; it
# ends with the worker's report in agent-bus/results/ID.md and fails if another model did the work.
# RESUME=session-id goes on with an earlier worker. Permissions: auto mode, nothing skipped.
set -u
ID="$1"; TASK="$2"; EXTRA="${3:-}"; MODEL="${MODEL:-claude-sonnet-5-6}"
cd "$(dirname "$0")/../.." || exit 1
OUT="agent-bus/results/$ID"
P="You are worker $ID, not the lead (CLAUDE.md's lead duties, the inbox and dispatching are not yours; spawn no agents). Read agent-bus/tasks/_rules-s16.md, then $TASK, and carry it out completely in this one run. Scratch base: ${SCRATCH:-/private/tmp/claude-502/s/065000623445/scratchpad}. $EXTRA Your last message is the report, in Simplified Chinese."
[ -n "${RESUME:-}" ] && P="$EXTRA" 
claude -p ${RESUME:+--resume "$RESUME"} --model "$MODEL" --permission-mode auto --name "$ID" --output-format json "$P" < /dev/null > "$OUT.raw" 2> "$OUT.err"
python3 -E - "$OUT" "$MODEL" <<'PY'
import json, sys
out, model = sys.argv[1:]
t = open(out + '.raw').read(); j = json.loads(t[t.index('{"'):] if not t.startswith('[claude') else t[t.index('\n{') + 1:])
used = {m: u['outputTokens'] for m, u in j.get('modelUsage', {}).items()}
open(out + '.md', 'w').write(f"session {j.get('session_id')}\nmodels {used}\ndenied {j.get('permission_denials')}\n\n{j.get('result')}\n")
print(open(out + '.md').read())
sys.exit(0 if model in used and not j.get('is_error') else 1)
PY
