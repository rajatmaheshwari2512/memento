#   python3 nudity.py --models <dir> --todo <todo.tsv> --out <scans.jsonl> --frames <dir> [--until <time>]

import argparse
import ast
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

import numpy as np
import onnxruntime as ort

from depth import HEADER

MODELS = ("320n", "640m")
NAMES = (
    "FEMALE_GENITALIA_COVERED", "FACE_FEMALE", "BUTTOCKS_EXPOSED", "FEMALE_BREAST_EXPOSED", "FEMALE_GENITALIA_EXPOSED",
    "MALE_BREAST_EXPOSED", "ANUS_EXPOSED", "FEET_EXPOSED", "BELLY_COVERED", "FEET_COVERED", "ARMPITS_COVERED",
    "ARMPITS_EXPOSED", "FACE_MALE", "BELLY_EXPOSED", "MALE_GENITALIA_EXPOSED", "ANUS_COVERED", "FEMALE_BREAST_COVERED",
    "BUTTOCKS_COVERED",
)
EXPOSED = (
    "FEMALE_BREAST_EXPOSED", "FEMALE_GENITALIA_EXPOSED", "MALE_GENITALIA_EXPOSED", "BUTTOCKS_EXPOSED", "ANUS_EXPOSED",
)
FLAG_SCORE = 0.3
KEEP_SCORE = 0.2
NMS_SCORE = 0.25
NMS_OVERLAP = 0.45
FRAME_EVERY_S = 5
MIN_FRAMES = 4
MAX_FRAMES = 12
FRAME_SIDE = 640
FRAME_SCALE = f"scale='if(gt(iw,ih),{FRAME_SIDE},-2)':'if(gt(iw,ih),-2,{FRAME_SIDE})'"
ASKED_SIDE = 768
ASKED_QUALITY = 90
ASKED_FRAMES = 3
COMMAND_SECONDS = 120
ASSET_SECONDS = 300
COEF_BITS = 11


class TookTooLong(Exception):
    pass


class Deadline:
    def __init__(self, seconds: float) -> None:
        self.end = time.monotonic() + seconds

    def left(self) -> float:
        left = self.end - time.monotonic()
        if left <= 0:
            raise TookTooLong("took too long")
        return left


def frame_times(ms: int) -> list[float]:
    seconds = ms / 1000
    if seconds <= 0:
        return []
    n = min(MAX_FRAMES, max(MIN_FRAMES, math.ceil(seconds / FRAME_EVERY_S)))
    return [seconds * (i + 0.5) / n for i in range(n)]


def read_ppm(data: bytes) -> np.ndarray:
    m = HEADER.match(data)
    if not m:
        raise ValueError("not an 8-bit PPM")
    w, h = int(m[1]), int(m[2])
    return np.frombuffer(data, np.uint8, w * h * 3, m.end()).reshape(h, w, 3)


def run(args: list[str], deadline: Deadline) -> bytes:
    out = subprocess.run(
        ["nice", "-n", "19", *args], capture_output=True, check=False, timeout=min(COMMAND_SECONDS, deadline.left())
    )
    if out.returncode != 0:
        raise OSError(f"{args[0]} failed")
    return out.stdout


def video_frame(path: str, at: float) -> list[str]:
    return ["ffmpeg", "-v", "error", "-nostdin", "-threads", "1", "-ss", f"{at:.3f}", "-i", path, "-frames:v", "1",
            "-filter_threads", "1", "-vf", FRAME_SCALE]


def decode(path: str, deadline: Deadline, at: float | None = None) -> np.ndarray | None:
    if at is None:
        command = ["vips", "copy", path, ".ppm"]
    else:
        command = [*video_frame(path, at), "-f", "image2pipe", "-c:v", "ppm", "-pix_fmt", "rgb24", "-"]
    try:
        data = run(command, deadline)
    except (OSError, subprocess.TimeoutExpired):
        deadline.left()
        return None
    return read_ppm(data) if data else None


def taps(src: int, dst: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    f = ((np.arange(dst) + 0.5) * (src / dst) - 0.5).astype(np.float32)
    s = np.floor(f).astype(np.int64)
    f = f - s
    low = s < 0
    f[low], s[low] = 0, 0
    high = s >= src - 1
    f[high], s[high] = 0, src - 1
    return s, np.minimum(s + 1, src - 1), f


def pick(image: np.ndarray, rows: np.ndarray, cols: np.ndarray) -> np.ndarray:
    h, w = image.shape[:2]
    out = np.zeros((len(rows), len(cols), image.shape[2]), image.dtype)
    inside_rows, inside_cols = rows < h, cols < w
    out[np.ix_(inside_rows, inside_cols)] = image[np.ix_(rows[inside_rows], cols[inside_cols])]
    return out


def resize(image: np.ndarray, size: int) -> np.ndarray:
    side = max(image.shape[:2])
    x0, x1, fx = taps(side, size)
    near, far = ((pick(image, r, x0), pick(image, r, x1)) for r in (x0, x1))
    if side >= 3 * size or side == 2 * size:
        one = 1 << COEF_BITS
        a0, a1 = np.rint((1 - fx) * one).astype(np.int64), np.rint(fx * one).astype(np.int64)
        top, bottom = (p0.astype(np.int64) * a0[None, :, None] + p1.astype(np.int64) * a1[None, :, None] for p0, p1 in (near, far))
        top = ((top >> 4) * a0[:, None, None]) >> 16
        bottom = ((bottom >> 4) * a1[:, None, None]) >> 16
        return np.clip((top + bottom + 2) >> 2, 0, 255).astype(np.uint8)
    top, bottom = (
        np.floor(p0.astype(np.float32) * (1 - fx)[None, :, None] + p1.astype(np.float32) * fx[None, :, None] + 0.5)
        for p0, p1 in (near, far)
    )
    out = np.floor(top * (1 - fx)[:, None, None] + bottom * fx[:, None, None] + 0.5)
    return np.clip(out, 0, 255).astype(np.uint8)


def model_input(rgb: np.ndarray, size: int) -> np.ndarray:
    bgr = resize(rgb, size)[:, :, ::-1]
    return np.ascontiguousarray(bgr.transpose(2, 0, 1)[None].astype(np.float32) / 255)


def overlap(a: np.ndarray, b: np.ndarray) -> float:
    area_a, area_b = a[2] * a[3], b[2] * b[3]
    if area_a + area_b <= np.finfo(np.float64).eps:
        return 1.0
    w = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
    h = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
    both = w * h if w > 0 and h > 0 else 0.0
    return both / (area_a + area_b - both)


def suppress(boxes: np.ndarray, scores: np.ndarray) -> list[int]:
    order = [i for i in np.argsort(-scores, kind="stable") if scores[i] > NMS_SCORE]
    kept: list[int] = []
    for i in order:
        if all(overlap(boxes[i], boxes[k]) <= NMS_OVERLAP for k in kept):
            kept.append(int(i))
    return kept


def detections(output: np.ndarray, width: int, height: int, size: int) -> list[tuple[int, float]]:
    rows = output[0].T
    classes = rows[:, 4:]
    best = classes.max(axis=1)
    keep = best >= KEEP_SCORE
    rows, best, labels = rows[keep].astype(np.float64), best[keep].astype(np.float64), classes[keep].argmax(axis=1)
    side = max(width, height)
    w, h = rows[:, 2] * side / size, rows[:, 3] * side / size
    x = np.clip((rows[:, 0] - rows[:, 2] / 2) * side / size, 0, width)
    y = np.clip((rows[:, 1] - rows[:, 3] / 2) * side / size, 0, height)
    boxes = np.stack([x, y, np.minimum(w, width - x), np.minimum(h, height - y)], axis=1)
    return [(int(labels[i]), float(best[i])) for i in suppress(boxes, best)]


class Detector:
    def __init__(self, path: str) -> None:
        options = ort.SessionOptions()
        options.intra_op_num_threads = 1
        options.inter_op_num_threads = 1
        options.enable_cpu_mem_arena = False
        options.log_severity_level = 3
        self.session = ort.InferenceSession(path, options, providers=["CPUExecutionProvider"])
        meta = self.session.get_modelmeta().custom_metadata_map
        names = ast.literal_eval(meta["names"]) if "names" in meta else dict(enumerate(NAMES))
        if [names.get(i) for i in range(len(NAMES))] != list(NAMES) or len(names) != len(NAMES):
            raise ValueError(f"{Path(path).name} has labels this scanner doesn't know")
        self.exposed = {NAMES.index(label) for label in EXPOSED}
        self.size = int(ast.literal_eval(meta["imgsz"])[0])
        self.input = self.session.get_inputs()[0].name

    def score(self, rgb: np.ndarray) -> float:
        h, w = rgb.shape[:2]
        output = self.session.run(None, {self.input: model_input(rgb, self.size)})[0]
        return max((s for label, s in detections(output, w, h, self.size) if label in self.exposed), default=0.0)


def chosen(kind: str, tops: list[float]) -> list[int]:
    if kind != "video" or len(tops) <= 1:
        return list(range(len(tops)))[:1]
    ranked = sorted(range(len(tops)), key=lambda i: -tops[i])
    return [i for i in ranked if tops[i] >= FLAG_SCORE][:ASKED_FRAMES] or ranked[:1]


def save_jpeg(path: str, at: float | None, out: Path, deadline: Deadline) -> None:
    jpeg = [f"{out}[Q={ASKED_QUALITY},strip]", str(ASKED_SIDE), "--size", "down"]
    if at is None:
        run(["vips", "thumbnail", path, *jpeg], deadline)
        return
    with tempfile.TemporaryDirectory() as tmp:
        png = f"{tmp}/frame.png"
        run([*video_frame(path, at), png], deadline)
        run(["vips", "thumbnail", png, *jpeg], deadline)


def scan(item: dict[str, str], detectors: dict[str, Detector], frames_dir: Path) -> dict[str, object]:
    deadline = Deadline(ASSET_SECONDS)
    images: list[tuple[np.ndarray, str, float | None]] = []
    preview = decode(item["preview"], deadline) if item["preview"] else None
    if preview is not None:
        images.append((preview, item["preview"], None))
    if item["type"] == "video":
        times = frame_times(int(item["ms"]) if item["ms"].isdigit() else 0)
        frames = 0
        for at in times:
            frame = decode(item["original"], deadline, at)
            if frame is None:
                continue
            images.append((frame, item["original"], at))
            frames += 1
        if frames == 0 or frames * 2 < len(times):
            return {"status": "error", "error": "too few frames from the video", "frames": len(images)}
    if not images:
        return {"status": "unreadable", "frames": 0}
    scores = []
    for image, _, _ in images:
        deadline.left()
        scores.append({name: d.score(image) for name, d in detectors.items()})
    small = max(s["320n"] for s in scores)
    large = max(s["640m"] for s in scores)
    flagged = small >= FLAG_SCORE or large >= FLAG_SCORE
    asked = 0
    if flagged:
        folder = frames_dir / item["id"]
        folder.mkdir(mode=0o700, exist_ok=True)
        for n, i in enumerate(chosen(item["type"], [max(s.values()) for s in scores])):
            save_jpeg(images[i][1], images[i][2], folder / f"{n}.jpg", deadline)
            asked += 1
    return {
        "status": "ok", "frames": len(images), "small": round(small, 3), "large": round(large, 3),
        "flagged": flagged, "asked": asked,
    }


def read_todo(path: str) -> list[dict[str, str]]:
    items = []
    for line in Path(path).read_text().splitlines():
        r = line.split("\t")
        if len(r) >= 6:
            items.append({"id": r[0], "owner": r[1], "type": r[2].lower(), "preview": r[3], "original": r[4], "ms": r[5]})
    return items


def done_ids(path: Path) -> set[str]:
    if not path.exists():
        return set()
    ids = set()
    for line in path.read_text().splitlines():
        try:
            ids.add(json.loads(line)["id"])
        except (ValueError, KeyError, TypeError):
            continue
    return ids


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--models", required=True)
    p.add_argument("--todo", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--frames", required=True)
    p.add_argument("--until")
    args = p.parse_args()
    os.nice(19)
    until = datetime.fromisoformat(args.until) if args.until else None
    detectors = {name: Detector(str(Path(args.models) / f"{name}.onnx")) for name in MODELS}
    out = Path(args.out)
    frames_dir = Path(args.frames)
    frames_dir.mkdir(mode=0o700, exist_ok=True)
    done = done_ids(out)
    todo = [i for i in read_todo(args.todo) if i["id"] not in done]
    counts = {"scanned": 0, "flagged": 0, "failed": 0}
    stopped = "all done"
    with out.open("a") as f:
        for item in todo:
            if until and datetime.now(until.tzinfo) >= until:
                stopped = "time's up"
                break
            f.write(json.dumps({"id": item["id"], "owner": item["owner"], "status": "started"}) + "\n")
            f.flush()
            started = time.monotonic()
            try:
                result = scan(item, detectors, frames_dir)
            except Exception as e:
                shutil.rmtree(frames_dir / item["id"], ignore_errors=True)
                error = str(e) if isinstance(e, TookTooLong) else type(e).__name__
                result = {"status": "error", "error": error, "frames": 0}
            seconds = round(time.monotonic() - started, 1)
            result = {"id": item["id"], "owner": item["owner"], **result, "seconds": seconds}
            f.write(json.dumps(result) + "\n")
            f.flush()
            counts["scanned"] += 1
            counts["flagged"] += 1 if result.get("flagged") else 0
            counts["failed"] += 1 if result["status"] != "ok" else 0
    print(json.dumps({"event": "nudity_scan", **counts, "waiting": len(todo) - counts["scanned"], "stopped": stopped}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
