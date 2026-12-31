#!/usr/bin/env python3
"""Backs a folder up to Deep Archive as ~1 GB encrypted tar bundles instead of one object per file.

Deep Archive charges per uploaded object, so bundling cuts the upload cost of a big library from
roughly one request per photo to one per gigabyte. A state file lists which file is in which
bundle; a copy of it goes to S3 Standard every night so a restore can find files without a thaw.

  bundle.py backup  --remote archive_immich: --source /opt/immich/library --state FILE [--skip DIR]...
  bundle.py locate  --state FILE TEXT              which bundle holds each matching path
  bundle.py thaw    --remote archive_immich: --bucket-remote glacier:BUCKET/immich BUNDLE
  bundle.py extract --remote archive_immich: BUNDLE --to DIR [PATH]...
"""

import argparse
import concurrent.futures
import datetime
import gzip
import json
import os
import shutil
import subprocess
import sys
import tarfile
import threading

PER_FILE = "per-file"
RCAT_FLAGS = ["-q", "--s3-chunk-size", "64M", "--s3-upload-concurrency", "4", "--retries", "3", "--low-level-retries", "10"]


def log(message):
    print(f"{datetime.datetime.now():%H:%M:%S} {message}", flush=True)


def rclone(*args, capture=True):
    return subprocess.run(["rclone", "-q", *args], check=True, text=True, capture_output=capture).stdout


def load_state(path):
    state = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8", errors="surrogateescape") as f:
            for line in f:
                parts = line.rstrip("\n").split("\t")
                if len(parts) != 4 or not parts[1].isdigit():
                    continue
                rel, size, mtime, bundle = parts
                state[rel] = (int(size), mtime, bundle)
    return state


def append_state(path, rows):
    with open(path, "a", encoding="utf-8", errors="surrogateescape") as f:
        for rel, size, mtime, bundle in rows:
            f.write(f"{rel}\t{size}\t{mtime}\t{bundle}\n")
        f.flush()
        os.fsync(f.fileno())


def seed_state(remote, path):
    """Starts from the saved copy of the list if there is one (a rebuilt server), otherwise from the
    files already in Deep Archive one object per file (the old backup)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    saved = subprocess.run(["rclone", "-q", "cat", f"{remote}manifest/{os.path.basename(path)}.gz"], capture_output=True)
    if saved.returncode == 0 and saved.stdout:
        with open(path, "wb") as f:
            f.write(gzip.decompress(saved.stdout))
        os.chmod(path, 0o600)
        log(f"state restored from the saved copy ({len(load_state(path))} files)")
        return
    listing = rclone("lsf", "-R", "--files-only", "--format", "sp", "--separator", "\t",
                     "--exclude", "/bundles/**", "--exclude", "/manifest/**", remote)
    rows = []
    for line in listing.splitlines():
        size, rel = line.split("\t", 1)
        rows.append((rel, int(size), "-", PER_FILE))
    open(path, "w").close()
    os.chmod(path, 0o600)
    append_state(path, rows)
    log(f"state started from {len(rows)} files already in Deep Archive one by one")


def is_backed_up(entry, size, mtime):
    if entry is None or entry[0] != size:
        return False
    return entry[1] == "-" or entry[1] == mtime


def new_files(source, skip, state):
    found = []
    for root, dirs, files in os.walk(source):
        rel_root = os.path.relpath(root, source)
        if rel_root == ".":
            dirs[:] = [d for d in dirs if d not in skip]
        dirs.sort()
        for name in sorted(files):
            full = os.path.join(root, name)
            rel = os.path.normpath(os.path.join(rel_root, name))
            try:
                st = os.lstat(full)
            except FileNotFoundError:
                continue
            if not os.path.isfile(full) or os.path.islink(full):
                continue
            mtime = str(int(st.st_mtime))
            if not is_backed_up(state.get(rel), st.st_size, mtime):
                found.append((rel, st.st_size, mtime))
    return found


def group(files, limit):
    bundles, current, total = [], [], 0
    for item in files:
        if current and total + item[1] > limit:
            bundles.append(current)
            current, total = [], 0
        current.append(item)
        total += item[1]
    if current:
        bundles.append(current)
    return bundles


class Counter:
    def __init__(self, sink):
        self.sink, self.written = sink, 0

    def write(self, data):
        self.sink.write(data)
        self.written += len(data)
        return len(data)


def upload_bundle(remote, name, source, files, extra):
    proc = subprocess.Popen(["rclone", "rcat", *RCAT_FLAGS, *extra, f"{remote}{name}"], stdin=subprocess.PIPE)
    counter = Counter(proc.stdin)
    added = []
    try:
        with tarfile.open(fileobj=counter, mode="w|", format=tarfile.PAX_FORMAT) as tar:
            for rel, size, mtime in files:
                full = os.path.join(source, rel)
                try:
                    f = open(full, "rb")
                except FileNotFoundError:
                    continue
                with f:
                    st = os.fstat(f.fileno())
                    info = tar.gettarinfo(arcname=rel, fileobj=f)
                    tar.addfile(info, f)
                    added.append((rel, st.st_size, str(int(st.st_mtime))))
        proc.stdin.close()
    except BaseException:
        proc.kill()
        proc.wait()
        raise
    if proc.wait() != 0:
        raise RuntimeError(f"rclone rcat failed for {name}")
    stored = json.loads(rclone("lsjson", f"{remote}{name}"))
    if not stored or stored[0]["Size"] != counter.written:
        raise RuntimeError(f"{name}: uploaded size doesn't match ({counter.written} bytes written)")
    return added, counter.written


def backup(args):
    if not os.path.exists(args.state):
        seed_state(args.remote, args.state)
    state = load_state(args.state)
    todo = new_files(args.source, set(args.skip), state)
    bundles = group(todo, args.bundle_mb * 1024 * 1024)
    total = sum(size for _, size, _ in todo)
    log(f"{len(todo)} new or changed files, {total / 1e9:.2f} GB, in {len(bundles)} bundles")
    if args.dry_run:
        return 0
    extra = ["--s3-storage-class", args.storage_class] if args.storage_class else []
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%d-%H%M%S")
    lock = threading.Lock()
    failed = 0

    def one(i, files):
        nonlocal failed
        name = f"bundles/{stamp}-{i:04d}.tar"
        try:
            added, written = upload_bundle(args.remote, name, args.source, files, extra)
        except Exception as e:
            with lock:
                failed += 1
            log(f"bundle {i}/{len(bundles)} FAILED: {e}")
            return
        with lock:
            append_state(args.state, [(rel, size, mtime, name) for rel, size, mtime in added])
        log(f"bundle {i}/{len(bundles)}: {len(added)} files, {written / 1e9:.2f} GB")

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        list(pool.map(lambda job: one(*job), enumerate(bundles, 1)))
    with open(args.state, "rb") as f:
        packed = gzip.compress(f.read())
    subprocess.run(["rclone", "-q", "rcat", "--s3-storage-class", "STANDARD",
                    f"{args.remote}manifest/{os.path.basename(args.state)}.gz"], input=packed, check=True)
    log("copy of the state file saved to S3 Standard")
    return 1 if failed else 0


def locate(args):
    needle = args.text.lower()
    for rel, (size, _, bundle) in load_state(args.state).items():
        if needle in rel.lower():
            print(f"{bundle}\t{size}\t{rel}")
    return 0


def thaw(args):
    key = rclone("cryptdecode", "--reverse", args.remote, args.bundle).split("\t")[-1].strip()
    rclone("backend", "restore", f"{args.bucket_remote}/{key}", "-o", "priority=Bulk", "-o", "lifetime=7", capture=False)
    log(f"thaw requested for {args.bundle} (Bulk, ready within ~48 h, readable for 7 days)")
    return 0


def extract(args):
    os.makedirs(args.to, exist_ok=True)
    cat = subprocess.Popen(["rclone", "-q", "cat", f"{args.remote}{args.bundle}"], stdout=subprocess.PIPE)
    with tarfile.open(fileobj=cat.stdout, mode="r|") as tar:
        for member in tar:
            if args.paths and member.name not in args.paths:
                continue
            tar.extract(member, args.to, filter="data")
            print(member.name)
    return cat.wait()


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="command", required=True)
    b = sub.add_parser("backup")
    b.add_argument("--remote", required=True)
    b.add_argument("--source", required=True)
    b.add_argument("--state", required=True)
    b.add_argument("--skip", action="append", default=[])
    b.add_argument("--bundle-mb", type=int, default=1024)
    b.add_argument("--jobs", type=int, default=3)
    b.add_argument("--storage-class", default="")
    b.add_argument("--dry-run", action="store_true")
    lo = sub.add_parser("locate")
    lo.add_argument("--state", required=True)
    lo.add_argument("text")
    t = sub.add_parser("thaw")
    t.add_argument("--remote", required=True)
    t.add_argument("--bucket-remote", required=True)
    t.add_argument("bundle")
    e = sub.add_parser("extract")
    e.add_argument("--remote", required=True)
    e.add_argument("bundle")
    e.add_argument("--to", required=True)
    e.add_argument("paths", nargs="*")
    args = p.parse_args()
    if shutil.which("rclone") is None:
        sys.exit("rclone isn't installed")
    sys.exit({"backup": backup, "locate": locate, "thaw": thaw, "extract": extract}[args.command](args))


if __name__ == "__main__":
    main()
