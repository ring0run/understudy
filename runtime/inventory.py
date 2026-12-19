"""Observe a fixed subset of guest state. Only changes in metadata leave the VM."""
import hashlib
import os
from pathlib import Path
import stat

BASELINE = Path("/opt/understudy/inventory.json")
ROOTS = ("/etc/systemd/system", "/etc/cron.d", "/usr/local/bin", "/workspace/project")
PACKAGES = Path("/var/lib/dpkg/status")
MAX_ITEMS = 6000
MAX_CHANGES = 150


def snapshot(managed):
    items = {}
    incomplete = False
    budget = 32 * 1024 * 1024
    try:
        for record in PACKAGES.read_text().split("\n\n"):
            fields = dict(line.split(": ", 1) for line in record.splitlines()
                          if line.startswith(("Package: ", "Version: ", "Architecture: ", "Status: ")))
            if fields.get("Status") == "install ok installed":
                items["package/" + fields["Package"] + ":" + fields["Architecture"]] = fields["Version"]
    except (OSError, KeyError, UnicodeError):
        incomplete = True

    def failed(_):
        nonlocal incomplete
        incomplete = True

    for base in ROOTS:
        if not Path(base).exists():
            continue
        for folder, dirs, files in os.walk(base, onerror=failed, followlinks=False):
            for name in sorted(dirs + files):
                path = Path(folder, name)
                if len(items) >= MAX_ITEMS:
                    return {"items": items, "incomplete": True}
                if len(str(path)) > 400:
                    incomplete = True
                    continue
                try:
                    st = path.lstat()
                    value = f"{stat.filemode(st.st_mode)} {st.st_uid}:{st.st_gid}"
                    if stat.S_ISLNK(st.st_mode):
                        value += " " + hashlib.sha256(os.readlink(path).encode()).hexdigest()
                    elif stat.S_ISREG(st.st_mode) and str(path) not in managed:
                        if st.st_size <= min(8 * 1024 * 1024, budget):
                            budget -= st.st_size
                            with path.open("rb") as stream:
                                checksum = hashlib.sha256()
                                for part in iter(lambda: stream.read(262144), b""):
                                    checksum.update(part)
                                value += " " + checksum.hexdigest()
                        else:
                            # Reading large binaries on every prompt stalls a cold disk fork.
                            value += f" {st.st_size} bytes mtime_ns={st.st_mtime_ns}"
                    items[str(path)] = value
                except (OSError, UnicodeError):
                    incomplete = True
    return {"items": items, "incomplete": incomplete}


def compare(base, current):
    before, after = base["items"], current["items"]
    changes = []
    for path in sorted(before.keys() | after.keys()):
        if before.get(path) != after.get(path):
            changes.append({"path": path, "before": before.get(path), "after": after.get(path)})
    return {"changes": changes[:MAX_CHANGES], "count": len(changes),
            "incomplete": base["incomplete"] or current["incomplete"] or len(changes) > MAX_CHANGES}
