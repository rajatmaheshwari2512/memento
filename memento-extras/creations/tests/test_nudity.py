#   python3 -m pytest memento-extras/creations/tests

import json
import math
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))
import nudity  # noqa: E402


def trial_frame_times(ms):
    seconds = ms / 1000
    if seconds <= 0:
        return []
    n = min(12, max(4, math.ceil(seconds / 5)))
    return [seconds * (i + 0.5) / n for i in range(n)]


@pytest.mark.parametrize("ms", [0, 900, 3000, 20000, 27000, 61000, 3600000])
def test_frame_times_match_the_trial(ms):
    assert nudity.frame_times(ms) == trial_frame_times(ms)


def test_frame_times_are_one_per_5_seconds_between_4_and_12():
    assert len(nudity.frame_times(3000)) == 4
    assert len(nudity.frame_times(27000)) == 6
    assert len(nudity.frame_times(600000)) == 12
    assert nudity.frame_times(20000) == [2.5, 7.5, 12.5, 17.5]


def test_resize_up_blends_neighbours_and_keeps_the_edges():
    image = np.tile(np.array([0, 40, 80, 120], np.uint8)[None, :, None], (4, 1, 3))
    out = nudity.resize(image, 8)
    assert out.shape == (8, 8, 3)
    assert out[:, :, 0].tolist() == [[0, 10, 30, 50, 70, 90, 110, 120]] * 8


def test_resize_to_half_averages_each_2_by_2_block_rounding_up():
    image = np.repeat(np.arange(16, dtype=np.uint8).reshape(4, 4)[:, :, None], 3, axis=2)
    assert nudity.resize(image, 2)[:, :, 1].tolist() == [[3, 5], [11, 13]]


def padded_resize(rgb, size):
    h, w = rgb.shape[:2]
    side = max(h, w)
    image = np.zeros((side, side, 3), np.uint8)
    image[:h, :w] = rgb
    x0, x1, fx = nudity.taps(side, size)
    if side >= 3 * size or side == 2 * size:
        one = 1 << nudity.COEF_BITS
        a0, a1 = np.rint((1 - fx) * one).astype(np.int64), np.rint(fx * one).astype(np.int64)
        src = image.astype(np.int64)
        rows = src[:, x0] * a0[None, :, None] + src[:, x1] * a1[None, :, None]
        top = ((rows[x0] >> 4) * a0[:, None, None]) >> 16
        bottom = ((rows[x1] >> 4) * a1[:, None, None]) >> 16
        return np.clip((top + bottom + 2) >> 2, 0, 255).astype(np.uint8)
    src = image.astype(np.float32)
    rows = np.floor(src[:, x0] * (1 - fx)[None, :, None] + src[:, x1] * fx[None, :, None] + 0.5)
    out = np.floor(rows[x0] * (1 - fx)[:, None, None] + rows[x1] * fx[:, None, None] + 0.5)
    return np.clip(out, 0, 255).astype(np.uint8)


@pytest.mark.parametrize("h, w, size", [
    (36, 7, 12), (9, 37, 12), (24, 11, 12), (13, 24, 12), (24, 24, 12), (17, 29, 12), (30, 5, 12), (6, 6, 12),
    (97, 388, 32), (388, 97, 32), (64, 23, 32), (181, 61, 64),
])
def test_resize_reads_only_the_rows_it_needs_and_matches_padding_to_a_square(h, w, size):
    rgb = np.random.default_rng(h * w + size).integers(0, 256, (h, w, 3), dtype=np.uint8)
    assert np.array_equal(nudity.resize(rgb, size), padded_resize(rgb, size))


def test_model_input_pads_right_and_bottom_in_black_and_feeds_blue_first():
    rgb = np.zeros((2, 4, 3), np.uint8)
    rgb[:, :, 0], rgb[:, :, 2] = 255, 51
    x = nudity.model_input(rgb, 4)
    assert x.shape == (1, 3, 4, 4) and x.dtype == np.float32
    np.testing.assert_allclose(x[0, 0, :2], 0.2)
    np.testing.assert_allclose(x[0, 1, :2], 0)
    np.testing.assert_allclose(x[0, 2, :2], 1)
    assert x[0, :, 2:].max() == 0


def output(*boxes):
    out = np.zeros((1, 4 + len(nudity.NAMES), len(boxes)), np.float32)
    for i, (cx, cy, w, h, label, score) in enumerate(boxes):
        out[0, :4, i] = [cx, cy, w, h]
        out[0, 4 + nudity.NAMES.index(label), i] = score
    return out


def test_a_higher_box_of_any_label_hides_an_overlapping_one():
    found = nudity.detections(
        output(
            (100, 100, 50, 50, "FACE_FEMALE", 0.8),
            (105, 100, 50, 50, "FEMALE_BREAST_EXPOSED", 0.6),
            (250, 250, 40, 40, "BUTTOCKS_EXPOSED", 0.4),
            (20, 20, 10, 10, "ANUS_EXPOSED", 0.15),
        ),
        320, 320, 320,
    )
    face, buttocks = nudity.NAMES.index("FACE_FEMALE"), nudity.NAMES.index("BUTTOCKS_EXPOSED")
    assert found == [(face, pytest.approx(0.8)), (buttocks, pytest.approx(0.4))]


def test_weak_boxes_are_dropped():
    found = nudity.detections(
        output((160, 80, 20, 20, "ANUS_EXPOSED", 0.25), (10, 10, 4, 4, "ANUS_EXPOSED", 0.26)), 640, 320, 320
    )
    assert found == [(nudity.NAMES.index("ANUS_EXPOSED"), pytest.approx(0.26))]


def test_frames_for_qwen_are_the_3_best_flagged_else_the_best_one():
    assert nudity.chosen("image", [0.9]) == [0]
    assert nudity.chosen("video", [0.1, 0.5, 0.35, 0.9, 0.31]) == [3, 1, 2]
    assert nudity.chosen("video", [0.1, 0.2, 0.05]) == [1]
    assert nudity.chosen("video", [0.6]) == [0]


class FakeSession:
    names = str(dict(enumerate(nudity.NAMES)))
    reply = None

    def __init__(self, path, options, providers):
        self.options = options
        meta = {"imgsz": "[320, 320]"}
        if self.names is not None:
            meta["names"] = self.names
        self.meta = type("Meta", (), {"custom_metadata_map": meta})()

    def get_modelmeta(self):
        return self.meta

    def get_inputs(self):
        return [type("Input", (), {"name": "images"})()]

    def run(self, _, feed):
        assert feed["images"].shape == (1, 3, 320, 320)
        return [FakeSession.reply]


def test_labels_come_from_the_model_and_a_model_with_other_labels_is_refused(monkeypatch):
    monkeypatch.setattr(nudity.ort, "InferenceSession", FakeSession)
    FakeSession.reply = output((100, 100, 40, 40, "MALE_GENITALIA_EXPOSED", 0.45), (200, 200, 40, 40, "FACE_MALE", 0.9))
    detector = nudity.Detector("320n.onnx")
    assert detector.session.options.intra_op_num_threads == 1
    assert detector.session.options.enable_cpu_mem_arena is False
    assert detector.score(np.zeros((480, 640, 3), np.uint8)) == pytest.approx(0.45)

    monkeypatch.setattr(FakeSession, "names", None)
    assert nudity.Detector("320n.onnx").size == 320
    swapped = list(nudity.NAMES)
    swapped[2], swapped[3] = swapped[3], swapped[2]
    monkeypatch.setattr(FakeSession, "names", str(dict(enumerate(swapped))))
    with pytest.raises(ValueError, match="labels"):
        nudity.Detector("320n.onnx")


class FakeDetector:
    def score(self, rgb):
        return 0.1


VIDEO = {"id": "11111111-2222-4333-8444-555555555555", "owner": "66666666-7777-4888-8999-aaaaaaaaaaaa", "type": "video",
         "preview": "", "original": "/data/library/clip.mp4", "ms": "20000"}


@pytest.mark.parametrize("readable, status", [({2.5, 7.5, 12.5, 17.5}, "ok"), ({2.5, 17.5}, "ok"), ({12.5}, "error"), (set(), "error")])
def test_a_video_counts_as_checked_only_when_at_least_half_its_frames_decode(monkeypatch, tmp_path, readable, status):
    tried = []

    def decode(path, deadline, at=None):
        tried.append(at)
        return np.zeros((4, 4, 3), np.uint8) if at in readable else None

    monkeypatch.setattr(nudity, "decode", decode)
    result = nudity.scan(VIDEO, {"320n": FakeDetector(), "640m": FakeDetector()}, tmp_path)
    assert tried == [2.5, 7.5, 12.5, 17.5]
    assert (result["status"], result["frames"]) == (status, len(readable))


def test_each_photo_is_marked_started_before_its_scan_so_a_crash_counts_as_a_try(monkeypatch, tmp_path):
    todo = tmp_path / "todo.tsv"
    todo.write_text("\t".join([VIDEO["id"], VIDEO["owner"], "VIDEO", "", VIDEO["original"], VIDEO["ms"]]) + "\n")
    out = tmp_path / "scans.jsonl"
    monkeypatch.setattr(nudity, "Detector", lambda path: FakeDetector())
    monkeypatch.setattr(nudity.os, "nice", lambda n: None)

    def crash(item, detectors, frames_dir):
        assert json.loads(out.read_text().splitlines()[-1]) == {"id": VIDEO["id"], "owner": VIDEO["owner"], "status": "started"}
        raise SystemExit(137)

    monkeypatch.setattr(nudity, "scan", crash)
    monkeypatch.setattr(sys, "argv", ["nudity.py", "--models", "m", "--todo", str(todo), "--out", str(out), "--frames", str(tmp_path / "f")])
    with pytest.raises(SystemExit):
        nudity.main()
    assert nudity.done_ids(out) == {VIDEO["id"]}
