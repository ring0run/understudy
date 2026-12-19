#!/bin/bash
set -euo pipefail
mkdir -p /workspace /opt/understudy
cp /repo/runtime/{boot.sh,worker.py,inventory.py} /opt/understudy/
cd /opt/understudy
printf '%s' '{"project/a.txt":"original","memory/MEMORY.md":"old"}' >source.json
python3 -I worker.py init
test -f /workspace/pack.toml
test -f /workspace/agents/mayor/agent.toml
bash boot.sh >/tmp/gc.log 2>&1 &
trap 'kill "$!" || true' EXIT
call_mayor() { python3 -I worker.py call; }
echo '{"op":"status"}' | call_mayor | python3 -c 'import json,sys; s=json.load(sys.stdin); assert s["uid"]==0 and s["role"]=="mayor" and s["shell"]=="/bin/bash"' || { tail -30 /tmp/gc.log; exit 1; }
echo '{"op":"bash","command":"set -e; id -u; nproc; df -h /; gc version; test -f $GC_HOME/cities.toml; gc supervisor status; gc doctor --check v2-agent-format,v2-workspace-name,builtin-pack-imports,config-valid; echo updated > memory/MEMORY.md; mkdir -p /root/probe; echo yes > /root/probe/ok; echo system > /etc/cron.d/guest-test; mkdir -p nested; echo new > nested/test.md; rm project/a.txt; ln -s /etc/passwd nested/link; exit 27"}' | call_mayor | python3 -c 'import json,sys; data=json.load(sys.stdin);print(data);assert data["exitCode"]==27 and data["output"].startswith("0\n")'
test "$(cat /root/probe/ok)" = yes
echo '{"op":"context"}' | call_mayor | python3 -c '
import json,sys
data=json.load(sys.stdin)
assert data["files"]["memory/MEMORY.md"].strip()=="updated"
assert data["files"]["nested/test.md"].strip()=="new"
assert "project/a.txt" not in data["files"]
assert set(data["files"]) == {"memory/MEMORY.md", "nested/test.md"}
assert "nested/link" in data["omitted"]'
echo '{"op":"inventory"}' | call_mayor | python3 -c '
import json, sys
data = json.load(sys.stdin)
paths = {x["path"] for x in data["changes"]}
assert "/etc/cron.d/guest-test" in paths and "/workspace/project/a.txt" in paths'
echo '{"op":"restore","files":{"project/a.txt":null,"other/work.txt":"hello"}}' | call_mayor
test "$(cat /workspace/other/work.txt)" = hello
echo '{"op":"reset"}' | call_mayor
test "$(cat /workspace/project/a.txt)" = original
test "$(cat /workspace/memory/MEMORY.md)" = old
echo '{"op":"restore","files":{"../outside":"test"}}' | call_mayor | grep -q Rejected
