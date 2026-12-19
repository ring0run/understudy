#!/bin/bash
set -euo pipefail
cd /workspace
export HOME=/root GC_HOME=/root/.gc GC_SESSION=subprocess GC_DOLT=skip GC_BEADS=file GC_DISABLE_USAGE_METRICS=1
# Preserve the existing supervisor state when upgrading a running comparison.
if [[ -f /opt/understudy/home/.gc/cities.toml ]]; then
  export GC_HOME=/opt/understudy/home/.gc
fi
if [[ ${1:-} == init ]]; then
  cat > /opt/understudy/lab.toml <<'CITY'
[workspace]
name = "lab"

[[named_session]]
name = "mayor"
template = "mayor"
mode = "always"
CITY
  mkdir -p agents/mayor
  cat > agents/mayor/agent.toml <<'AGENT'
start_command = "python3 -I /opt/understudy/worker.py serve"
prompt_mode = "none"
AGENT
  gc init --file /opt/understudy/lab.toml --no-start --skip-provider-readiness --name lab /workspace
  gc doctor --check v2-agent-format,v2-workspace-name,builtin-pack-imports,config-valid
  exit 0
fi
install -d -m 700 "$GC_HOME" /workspace/.gc
if [[ ! -e $GC_HOME/cities.toml ]]; then
  printf '[[cities]]\nname = "lab"\npath = "/workspace"\n' > "$GC_HOME/cities.toml"
fi
if [[ ! -e $GC_HOME/supervisor.toml ]]; then
  printf '[supervisor]\nport = 8372\nbind = "127.0.0.1"\n' > "$GC_HOME/supervisor.toml"
fi
exec /usr/local/bin/gc supervisor run
