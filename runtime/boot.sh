#!/bin/bash
set -euo pipefail
cd /workspace
install -d -m 700 /opt/understudy/home/.gc /workspace/.gc
export HOME=/opt/understudy/home GC_HOME=/opt/understudy/home/.gc GC_SESSION=subprocess GC_DOLT=skip GC_BEADS=file GC_DISABLE_USAGE_METRICS=1
printf '[[cities]]\nname = "lab"\npath = "/workspace"\n' > "$GC_HOME/cities.toml"
printf '[supervisor]\nport = 8372\nbind = "127.0.0.1"\n' > "$GC_HOME/supervisor.toml"
cat > city.toml <<'CITY'
[workspace]
name = "lab"
[[agent]]
name = "mayor"
start_command = "python3 -I /opt/understudy/worker.py serve"
prompt_mode = "none"
[[named_session]]
name = "mayor"
template = "mayor"
mode = "always"
CITY
exec /usr/local/bin/gc supervisor run
