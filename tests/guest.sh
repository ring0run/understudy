#!/bin/bash
set -euo pipefail
mkdir -p /workspace /opt/understudy
cp /repo/runtime/{boot.sh,worker.py} /opt/understudy/
cd /opt/understudy
printf '%s' '{"project/a.txt":"original"}' >source.json
python3 -I worker.py init
bash boot.sh > /tmp/gc.log 2>&1 &
trap 'kill "$!" || true' EXIT
echo '{"op":"status"}' | python3 -I worker.py call || { tail -30 /tmp/gc.log; exit 1; }
echo '{"op":"write","path":"project/a.txt","text":"test"}' | python3 -I worker.py call
test "$(cat /workspace/project/a.txt)" = test
echo '{"op":"reset"}' | python3 -I worker.py call
test "$(cat /workspace/project/a.txt)" = original
echo '{"op":"write","path":"../etc/hosts","text":"test"}' | python3 -I worker.py call | grep -q Rejected
