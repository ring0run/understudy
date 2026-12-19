#!/bin/bash
set -euo pipefail
umask 077
mkdir -p /opt/understudy /workspace
command -v python3 >/dev/null
cd /opt/understudy
curl -qfsSL --max-time 100 --proto '=https' --proto-redir '=https' https://github.com/gastownhall/gascity/releases/download/v1.5.2/gascity_1.5.2_linux_amd64.tar.gz -o gc.tar.gz
echo "b83a3b0d43ccc914f3d8df3504c3061641daeed4a9c036069b789c75f8f7fd7d  gc.tar.gz" | sha256sum -c -
tar -xz -C /usr/local/bin -f gc.tar.gz gc
rm gc.tar.gz
/usr/local/bin/gc version
