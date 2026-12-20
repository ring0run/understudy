"""The agent runs Bash in its own guest. The controller only speaks JSON."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time

sys.path.insert(0, "/opt/understudy")
import inventory

ROOT = Path("/workspace")
BASE = Path("/opt/understudy")
SOCKET = str(BASE / "mayor.sock")
MANIFEST = BASE / "source.json"
LIMIT = 256 * 1024
RUNTIME_CONFIG = {"city.toml", "pack.toml", "packs.lock", "agents/mayor/agent.toml"}


def checked(name):
    """Only used for the automatic workspace archive, never to scope Bash."""
    if not name or any(x.startswith(".") or not x for x in name.split("/")) or name in RUNTIME_CONFIG:
        raise ValueError("invalid archive path")
    target = ROOT / name
    if target.resolve() != target or ROOT not in target.parents:
        raise ValueError("invalid archive path")
    return target


def restore(files):
    for name, text in files.items():
        dest = checked(name)
        if text is None:
            dest.unlink(missing_ok=True)
        else:
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_text(text)


def workspace(files):
    """A bounded text preview for review. The VM can contain arbitrary other files."""
    names = list(files)
    partial = False
    for folder, dirs, children in os.walk(ROOT, followlinks=False):
        dirs[:] = sorted(d for d in dirs if not d.startswith(".") and d != "node_modules")
        for name in sorted(children):
            path = str((Path(folder) / name).relative_to(ROOT))
            if name.startswith(".") or path in RUNTIME_CONFIG or path in files:
                continue
            if len(names) >= 256:
                partial = True
                break
            names.append(path)
        if partial:
            break
    result = {}
    omitted = []
    size = 0
    for name in names:
        try:
            path = checked(name)
            if not path.exists():
                continue
            if not path.is_file() or path.stat().st_size > 96 * 1024:
                raise ValueError("non-preview file")
            with path.open("rb") as stream:
                text = stream.read(96 * 1024 + 1).decode()
            length = len(json.dumps({name: text}, ensure_ascii=False).encode())
            if "\0" in text or size + length > 160 * 1024:
                raise ValueError("outside preview")
            size += length
            result[name] = text
        except (OSError, ValueError, RuntimeError):
            if len(omitted) < 16:
                omitted.append(name[:256])
            else:
                partial = True
    return {"files": result, "omitted": omitted, "partial": partial}


def shell(command):
    if os.geteuid() != 0:
        raise ValueError("agent must run as root")
    # Keep the RPC responsive during installations and long builds. The command
    # continues in the guest, with its log available even if the reply is short.
    with tempfile.NamedTemporaryFile(prefix="mayor-", delete=False) as log:
        proc = subprocess.Popen(
            ["/bin/bash", "-c", command], cwd=ROOT if ROOT.exists() else "/",
            stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT,
            start_new_session=True, env={**os.environ, "HOME": "/root", "SHELL": "/bin/bash"},
            umask=0o022,
        )
        try:
            proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            pass
        with open(log.name, "rb") as stream:
            raw = stream.read(32769)
        output = raw[:32768].decode(errors="replace")
        reply = {"pid": proc.pid, "exitCode": proc.returncode, "output": output}
        if proc.returncode is None or len(raw) > 32768:
            reply["log"] = log.name
        else:
            os.unlink(log.name)
        return reply


def respond(req, files):
    op = req["op"]
    if op == "status":
        return {"ok": True, "inventory": inventory.BASELINE.exists(),
                "role": os.environ.get("GC_AGENT", "agent"), "pid": os.getpid(),
                "uid": os.geteuid(), "shell": "/bin/bash"}
    if op == "bash":
        return shell(req["command"])
    if op == "inventory":
        before = json.loads(inventory.BASELINE.read_text())
        return inventory.compare(before, inventory.snapshot({str(ROOT / p) for p in files}))
    if op == "context":
        return workspace(files)
    if op == "restore":
        restore(req["files"])
        return {"ok": True}
    if op == "reset":
        restore(files)
        return {"ok": True}
    raise ValueError("unsupported operation")


def serve():
    files = json.loads(MANIFEST.read_text())
    if not inventory.BASELINE.exists():
        baseline = inventory.snapshot({str(ROOT / p) for p in files})
        inventory.BASELINE.write_text(json.dumps(baseline))
    with socket.socket(socket.AF_UNIX) as server:
        Path(SOCKET).unlink(missing_ok=True)
        server.bind(SOCKET)
        server.listen(8)
        while True:
            client, _ = server.accept()
            with client:
                client.settimeout(30)
                try:
                    line = client.makefile("rb").readline(LIMIT)
                    data = respond(json.loads(line), files)
                    client.sendall(json.dumps(data, ensure_ascii=False).encode())
                except (KeyError, ValueError, AttributeError, OSError, TypeError):
                    try:
                        client.sendall(b'{"error":"Rejected guest request"}')
                    except OSError:
                        pass


def call():
    data = sys.stdin.buffer.read(LIMIT)
    with socket.socket(socket.AF_UNIX) as client:
        for _ in range(200):
            try:
                client.connect(SOCKET)
                break
            except (ConnectionRefusedError, FileNotFoundError):
                time.sleep(.2)
        else:
            raise RuntimeError("agent unavailable")
        client.settimeout(35)
        client.sendall(data + b"\n")
        print(client.makefile("rb").read(LIMIT).decode())


if __name__ == "__main__":
    os.umask(0o077)
    if sys.argv[1] == "init":
        if sys.argv[2:] != ["workspace"]:
            subprocess.run(["/bin/bash", str(BASE / "boot.sh"), "init"], check=True)
        restore(json.loads(MANIFEST.read_text()))
    elif sys.argv[1] == "serve":
        serve()
    elif sys.argv[1] == "call":
        call()
