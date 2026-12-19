"""Gas City starts this mayor. Only a local socket handles workspace operations."""
import json
import os
from pathlib import Path
import socket
import sys
import time

ROOT = Path("/workspace")
BASE = Path("/opt/understudy")
SOCKET = str(BASE / "mayor.sock")
MANIFEST = BASE / "source.json"
LIMIT = 256 * 1024


def checked(path):
    parts = path.split("/")
    if not path or any(x.startswith(".") or not x for x in parts) or path == "city.toml":
        raise ValueError("invalid path")
    target = ROOT / path
    if target.resolve() != target or ROOT not in target.parents:
        raise ValueError("invalid path")
    return target


def restore(files):
    for name, text in files.items():
        dest = checked(name)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(text)


def respond(req, files):
    op = req["op"]
    if op == "status":
        return {"ok": True, "role": os.environ.get("GC_AGENT", "mayor"), "pid": os.getpid()}
    if op == "context":
        return {name: checked(name).read_text() for name in files}
    if op == "write":
        name, text = req["path"], req["text"]
        if name not in files or not name.startswith("project/") or len(text.encode()) > 16384:
            raise ValueError("only existing project files are editable")
        dest = checked(name)
        temp = dest.with_suffix(dest.suffix + ".partial")
        temp.write_text(text)
        temp.replace(dest)
        return {"ok": True}
    if op == "reset":
        restore(files)
        return {"ok": True}
    raise ValueError("unsupported operation")


def serve():
    files = json.loads(MANIFEST.read_text())
    os.umask(0o077)
    with socket.socket(socket.AF_UNIX) as server:
        Path(SOCKET).unlink(missing_ok=True)
        server.bind(SOCKET)
        server.listen(8)
        while True:
            client, _ = server.accept()
            with client:
                client.settimeout(5)
                try:
                    line = client.makefile("rb").readline(LIMIT)
                    data = respond(json.loads(line), files)
                    client.sendall(json.dumps(data, ensure_ascii=False).encode())
                except (KeyError, ValueError, AttributeError, OSError, TypeError):
                    try:
                        client.sendall(b'{"error":"Rejected workspace request"}')
                    except OSError:
                        pass


def call():
    data = sys.stdin.buffer.read(LIMIT)
    with socket.socket(socket.AF_UNIX) as client:
        for _ in range(100):
            try:
                client.connect(SOCKET)
                break
            except (ConnectionRefusedError, FileNotFoundError):
                time.sleep(.2)
        else:
            raise RuntimeError("Gas City mayor unavailable")
        client.settimeout(5)
        client.sendall(data + b"\n")
        print(client.makefile("rb").read(LIMIT).decode())


if __name__ == "__main__":
    if sys.argv[1] == "init":
        restore(json.loads(MANIFEST.read_text()))
    elif sys.argv[1] == "serve":
        serve()
    elif sys.argv[1] == "call":
        call()
