import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const dataDir = mkdtempSync(join(tmpdir(), "memento-extras-nudity-import-"));
process.env.DATA_DIR = dataDir;
process.env.GEMINI_API_KEY ??= "unused";
process.env.MEMENTO_SECRET ??= "A".repeat(44);
const { importTrialVerdicts } = await import("../src/services/nudity-records.service.ts");
const { saveScan, statesOf } = await import("../src/services/repositories/nudity.repository.ts");
const { closeDatabase, database } = await import("../src/db/database.ts");

after(() => {
  closeDatabase();
  rmSync(dataDir, { recursive: true, force: true });
});

const A = randomUUID();
const B = randomUUID();
const ids = {
  clear: randomUUID(), qwenNo: randomUUID(), yesWord: randomUUID(), yesP: randomUUID(), videoYes: randomUUID(),
  modelFailed: randomUUID(), oneFrameVideo: randomUUID(), notAsked: randomUUID(), askFailed: randomUUID(), scanned: randomUUID(),
};
const nn = (id: string, owner: string, type: string, frames: number, status: string, small: number, large: number) => [
  [id, owner, type, "320n", "0.2", frames, status, small.toFixed(3), "0.000", "0.000", "0.000", "0.000"].join("\t"),
  [id, owner, type, "640m", "2.1", frames, status, "0.000", "0.000", "0.000", large.toFixed(3), "0.000"].join("\t"),
];
const q = (id: string, owner: string, type: string, asked: number, words: string, p: string) => [id, owner, type, asked, words, p, "20.1"].join("\t");

const nudenet = join(dataDir, "nudenet.tsv");
writeFileSync(nudenet, [
  ...nn(ids.clear, A, "image", 1, "ok", 0.1, 0.29),
  ...nn(ids.qwenNo, A, "image", 1, "ok", 0.31, 0),
  ...nn(ids.yesWord, A, "image", 1, "ok", 0, 0.6),
  ...nn(ids.yesP, B, "image", 1, "ok", 0.4, 0.4),
  ...nn(ids.videoYes, B, "video", 6, "ok", 0.5, 0.1),
  ...nn(ids.modelFailed, B, "video", 0, "error:OSError", 0, 0),
  ...nn(ids.oneFrameVideo, B, "video", 1, "ok", 0, 0),
  ...nn(ids.notAsked, B, "image", 1, "ok", 0.7, 0.7),
  ...nn(ids.askFailed, B, "image", 1, "ok", 0.7, 0.7),
  ...nn(ids.scanned, B, "image", 1, "ok", 0, 0),
].join("\n") + "\n");
const qwen = join(dataDir, "qwen.tsv");
writeFileSync(qwen, [
  q(ids.qwenNo, A, "image", 1, "no", "0.310"),
  q(ids.yesWord, A, "image", 1, "yes", "0.480"),
  q(ids.yesP, B, "image", 1, "no", "0.520"),
  q(ids.videoYes, B, "video", 3, "no,no,yes", "0.700"),
  q(ids.askFailed, B, "image", 0, "error:URLError", ""),
].join("\n") + "\n");

test("the trial's verdicts: unflagged photos and Qwen's no are clear, yes or p(yes) over 0.5 is kept out, anything unsure stays unchecked", () => {
  saveScan({ id: ids.scanned, ownerId: B, status: "ok", frames: 1, small: 0.9, large: 0.9, flagged: true, asked: 1 });
  const result = importTrialVerdicts([nudenet], [qwen], 1);
  assert.deepEqual(result, {
    imported: 5, already: 1,
    owners: { [A]: { notFlagged: 1, qwenNo: 1, keptOut: 1, pending: 0 }, [B]: { notFlagged: 1, qwenNo: 0, keptOut: 2, pending: 4 } },
  });
  assert.deepEqual(statesOf(Object.values(ids)), new Map([
    [ids.clear, "clear"], [ids.qwenNo, "clear"], [ids.yesWord, "kept_out"], [ids.yesP, "kept_out"], [ids.videoYes, "kept_out"], [ids.scanned, "candidate"],
  ]));
  const row = (id: string) => ({ ...(database().prepare("SELECT * FROM nudity_checks WHERE asset_id = ?").get(id) as Record<string, unknown>) });
  assert.deepEqual(row(ids.videoYes), {
    asset_id: ids.videoYes, owner_id: B, state: "kept_out", small_score: 0.5, large_score: 0.1, frames: 6, p_yes: 0.7, asked: 3, tries: 0,
    last_error: null, models: "nudenet-3.4 320n+640m; Qwen3.5-2B-Q4_K_M", source: "trial", checked_at: "2027-01-02T03:37:00Z",
  });
  assert.deepEqual([row(ids.clear).models, row(ids.clear).p_yes, row(ids.clear).asked], ["nudenet-3.4 320n+640m", null, null]);
});

test("a second import adds nothing and changes nothing", () => {
  const before = database().prepare("SELECT * FROM nudity_checks ORDER BY asset_id").all();
  const again = importTrialVerdicts([nudenet], [qwen], 1);
  assert.deepEqual([again.imported, again.already], [0, 6]);
  assert.deepEqual(database().prepare("SELECT * FROM nudity_checks ORDER BY asset_id").all(), before);
});

test("files in the wrong format, or too few NudeNet rows, are refused before anything is saved", async () => {
  const bad = join(dataDir, "bad.tsv");
  writeFileSync(bad, nn(randomUUID(), A, "image", 1, "ok", 0, 0).join("\n") + "\nnot\ta\tresult\n");
  assert.throws(() => importTrialVerdicts([bad], [qwen], 1), /bad\.tsv, line 3: not in the trial's format/);
  assert.throws(() => importTrialVerdicts([nudenet], [nudenet], 1), /nudenet\.tsv, line 1: not in the trial's format/);
  assert.throws(() => importTrialVerdicts([nudenet], [qwen], 100_000), /only 20 NudeNet rows/);

  const env = { ...process.env, DATA_DIR: dataDir };
  const script = ["--disable-warning=ExperimentalWarning", "src/scripts/import-nudity.ts", "--nudenet", nudenet, "--qwen", qwen];
  const refused = await run(process.execPath, script, { env, cwd: join(import.meta.dirname, "..") }).then(() => null, (e: { code: number; stderr: string }) => e);
  assert.equal(refused?.code, 1);
  assert.match(refused!.stderr, /fewer than 100000/);
  const { stdout } = await run(process.execPath, [...script, "--min-rows", "10"], { env, cwd: join(import.meta.dirname, "..") });
  assert.deepEqual(JSON.parse(stdout).imported, 0);
});
