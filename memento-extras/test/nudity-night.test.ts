import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import { fakeLlama, listen } from "./helpers.ts";

const run = promisify(execFile);
const dataDir = mkdtempSync(join(tmpdir(), "memento-extras-nudity-night-"));
const dir = join(dataDir, "nudity");
const scanDir = join(dir, "scan");
const filterDir = join(dir, "filter");
const frames = join(scanDir, "frames");
mkdirSync(frames, { recursive: true });
mkdirSync(filterDir);
const env = { ...process.env, DATA_DIR: dataDir, GEMINI_API_KEY: "unused", MEMENTO_SECRET: "A".repeat(44) };
const OWNER = randomUUID();

type Item = { id: string; type: string; uploadedAt: string };
const item = (uploadedAt: string, type = "IMAGE"): Item => ({ id: randomUUID(), type, uploadedAt });
const fresh = item("2027-01-01 20:00:00.5+00");
const older = item("2026-12-01 10:00:00.5+00");
const urgent = item("2026-01-05 10:00:00.5+00");
const video = item("2026-12-20 10:00:00.5+00", "VIDEO");
const clear = item("2026-12-21 10:00:00.5+00");
const failed = item("2026-12-22 10:00:00.5+00");
const lostFrames = item("2026-12-23 10:00:00.5+00");
const collage = item("2026-12-24 10:00:00.5+00");
const askYes = item("2026-11-01 10:00:00.5+00");
const askNo = item("2026-11-02 10:00:00.5+00");
const askBroken = item("2026-11-03 10:00:00.5+00");
const photos = join(dataDir, "photos.tsv");
const line = (i: Item) => [i.id, OWNER, i.type, `/data/thumbs/${i.id}.jpeg`, i.uploadedAt, `/data/library/${i.id}.mp4`, i.type === "VIDEO" ? 12000 : 0].join("\t");
writeFileSync(photos, [fresh, older, urgent, video, clear, failed, lostFrames, collage, askYes, askNo, askBroken].map(line).join("\n") + "\n");
writeFileSync(join(filterDir, "memory-assets.tsv"), [randomUUID(), urgent.id, "2027-01-02T00:00:00Z", "2027-01-05T00:00:00Z"].join("\t") + "\n");

const putFrames = (i: Item, ...contents: string[]) => {
  mkdirSync(join(frames, i.id), { recursive: true });
  contents.forEach((c, n) => writeFileSync(join(frames, i.id, `${n}.jpg`), c));
};
const putAllFrames = () => {
  putFrames(askYes, "no 0.2", "yes 0.4", "no 0.1");
  putFrames(askNo, "no 0.3", "no 0.45");
  putFrames(askBroken, "nologprobs");
  putFrames(clear, "left behind");
};

let healthy = true;
const seen: string[] = [];
let llama: Server;
let llamaUrl: string;

before(async () => {
  process.env.DATA_DIR = dataDir;
  process.env.GEMINI_API_KEY = "unused";
  process.env.MEMENTO_SECRET = "A".repeat(44);
  const repo = await import("../src/services/repositories/nudity.repository.ts");
  const { closeDatabase, database } = await import("../src/db/database.ts");
  const scan = (i: Item, flagged: boolean) => repo.saveScan({ id: i.id, ownerId: OWNER, status: "ok", frames: 1, small: flagged ? 0.5 : 0, large: 0, flagged, asked: 1 });
  scan(clear, false);
  for (const i of [lostFrames, askYes, askNo, askBroken]) scan(i, true);
  for (let n = 0; n < 3; n++) repo.recordNudityFailure(failed.id, OWNER, "no frames from the video");
  putAllFrames();
  const now = new Date().toISOString();
  const memory = database().prepare(
    "INSERT INTO themed_memories (user_id, theme, theme_key, status, made_on, created_at) VALUES (?, 'trip', 'trip:x', 'created', '2026-12-24', ?) RETURNING id",
  ).get(OWNER, now) as { id: number };
  database().prepare(
    "INSERT INTO creation_jobs (user_id, themed_memory_id, kind, inputs, state, rank, next_at, created_at, updated_at, asset_id) VALUES (?, ?, 'collage', '{}', 'done', 0, ?, ?, ?, ?)",
  ).run(OWNER, memory.id, now, now, now, collage.id);
  closeDatabase();

  llama = fakeLlama({
    modelId: "Qwen3.5-2B-GGUF:Q4_K_M",
    healthy: () => healthy,
    reply: (frame) => {
      if (!healthy) return null;
      seen.push(frame);
      const [word, p] = frame.split(" ");
      if (word === "nologprobs") return { content: "yes" };
      return { content: word, logprobs: { content: [{ top_logprobs: [{ token: "yes", logprob: Math.log(Number(p)) }, { token: "no", logprob: Math.log(1 - Number(p)) }] }] } };
    },
  });
  llamaUrl = `http://127.0.0.1:${await listen(llama)}`;
});

after(() => {
  llama.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const cwd = join(import.meta.dirname, "..");
const checks = (...extra: string[]) =>
  run(process.execPath, ["--disable-warning=ExperimentalWarning", "src/scripts/nudity-night.ts", "--dir", dir, ...extra], { env, cwd });
const later = () => new Date(Date.now() + 3_600_000).toISOString();
const lastLog = (stdout: string) => JSON.parse(stdout.trim().split("\n").at(-1)!) as Record<string, unknown>;
async function ask(until = later(), ...extra: string[]): Promise<{ stdout: string; summary: Record<string, unknown>; code: number }> {
  seen.length = 0;
  const result = await checks("--llama", llamaUrl, "--until", until, ...extra).then(
    (r) => ({ stdout: r.stdout, code: 0 }),
    (e: { stdout: string; code: number }) => ({ stdout: e.stdout, code: e.code }),
  );
  return { ...result, summary: lastLog(result.stdout) };
}

function rows(): Map<string, Record<string, unknown>> {
  const db = new DatabaseSync(join(dataDir, "data.db"), { readOnly: true });
  const all = db.prepare("SELECT * FROM nudity_checks").all() as Array<Record<string, unknown>>;
  db.close();
  return new Map(all.map((r) => [r.asset_id as string, { ...r }]));
}

async function setSwitch(enabled: boolean): Promise<void> {
  const { setFlags } = await import("../src/services/flags.service.ts");
  const { parseFlagChanges } = await import("../src/schemas/flags.schema.ts");
  const { closeDatabase } = await import("../src/db/database.ts");
  setFlags(parseFlagChanges({ nudityFilter: { enabled } }), "admin");
  closeDatabase();
}

test("switched off (the default): nothing to scan, nothing to ask, the model is never called, and every frame is tidied away, candidates' too", async () => {
  assert.equal((await checks("--photos", photos, "--to-scan")).stdout.trim(), "off");
  assert.deepEqual(readdirSync(frames), []);
  putAllFrames();
  assert.equal((await checks("--count")).stdout.trim(), "off");
  assert.ok(!existsSync(join(scanDir, "todo.tsv")));
  const off = await ask();
  assert.equal(off.summary.stopped, "switched off");
  assert.deepEqual(seen, []);
  await setSwitch(true);
});

test("the scan list: unchecked photos and candidates whose frames are gone; Immich memory photos first, then the newest; never creations or decided photos", async () => {
  assert.equal((await checks("--photos", photos, "--to-scan")).stdout.trim(), "5");
  const todo = readFileSync(join(scanDir, "todo.tsv"), "utf8").trim().split("\n").map((l) => l.split("\t"));
  assert.deepEqual(todo.map((r) => r[0]), [urgent.id, fresh.id, lostFrames.id, video.id, older.id]);
  assert.deepEqual(todo[3], [video.id, OWNER, "video", `/data/thumbs/${video.id}.jpeg`, `/data/library/${video.id}.mp4`, "12000"]);
  assert.ok(!existsSync(join(frames, clear.id)), "frames of a decided photo are tidied away");
  assert.equal((await checks("--count")).stdout.trim(), "3");
});

test("--yield: a render running makes the day's steps answer busy", async () => {
  const noise = await import("../src/services/repositories/reduce-noise.repository.ts");
  const { closeDatabase } = await import("../src/db/database.ts");
  const job = randomUUID();
  noise.addNoiseJob({ id: job, userId: OWNER, assetId: randomUUID(), videoMs: 1000, videoBytes: 1000 });
  noise.startNoiseJob(job);
  closeDatabase();
  assert.equal((await checks("--photos", photos, "--to-scan", "--yield")).stdout.trim(), "busy");
  assert.equal((await checks("--count", "--yield")).stdout.trim(), "busy");
  assert.equal((await checks("--count")).stdout.trim(), "3");
  const day = await ask(later(), "--yield");
  assert.equal(day.summary.stopped, "a render started");
  assert.deepEqual(seen, []);
  noise.failNoiseJob(job, "test");
  closeDatabase();
});

test("the scanner's results are saved: clear, candidate, or one more failed try", async () => {
  const result = (i: Item, fields: Record<string, unknown>) => JSON.stringify({ id: i.id, owner: OWNER, seconds: 1, ...fields });
  writeFileSync(join(scanDir, "scans.jsonl"), [
    result(fresh, { status: "ok", frames: 1, small: 0.05, large: 0.1, flagged: false, asked: 0 }),
    result(older, { status: "unreadable", frames: 0 }),
    result(urgent, { status: "ok", frames: 1, small: 0.2, large: 0.35, flagged: true, asked: 1 }),
  ].join("\n") + "\n");
  const saved = lastLog((await checks("--save-scans")).stdout);
  assert.deepEqual([saved.event, saved.cleared, saved.candidates, saved.retry, saved.failed, saved.skipped], ["nudity_scans", 1, 1, 1, 0, 0]);
  const all = rows();
  assert.deepEqual([all.get(fresh.id)!.state, all.get(older.id)!.state, all.get(older.id)!.tries, all.get(urgent.id)!.state], ["clear", "candidate", 1, "candidate"]);
});

test("a model that stops answering ends the run, and no photo is blamed for it", async () => {
  healthy = false;
  const down = await ask();
  healthy = true;
  assert.equal(down.code, 1);
  assert.equal(down.summary.stopped, "the model stopped answering");
  assert.equal(rows().get(askBroken.id)!.tries, 0);
});

test("morning: nothing is asked after --until", async () => {
  const late = await ask(new Date(Date.now() - 60_000).toISOString());
  assert.equal(late.summary.stopped, "morning");
  assert.deepEqual(seen, []);
});

test("Qwen is asked frame by frame until a yes: yes or p(yes) over 0.5 keeps it out, all no clears it; frames are deleted once decided", async () => {
  const first = await ask();
  assert.deepEqual(seen, ["no 0.2", "yes 0.4", "no 0.3", "no 0.45", "nologprobs"]);
  assert.deepEqual([first.summary.checked, first.summary.keptOut, first.summary.cleared, first.summary.failed, first.summary.stopped], [3, 1, 1, 1, "all done"]);
  assert.match(first.stdout, /"event":"nudity_check_failed","error":"no logprobs in the reply"/);
  for (const i of [askYes, askNo, askBroken]) assert.ok(!first.stdout.includes(i.id), "no photo ids in the log");
  const all = rows();
  assert.deepEqual([all.get(askYes.id)!.state, all.get(askYes.id)!.asked, all.get(askYes.id)!.p_yes], ["kept_out", 2, 0.4]);
  assert.deepEqual([all.get(askNo.id)!.state, all.get(askNo.id)!.asked, all.get(askNo.id)!.p_yes], ["clear", 2, 0.45]);
  assert.equal(all.get(askNo.id)!.models, "nudenet-3.4 320n+640m; Qwen3.5-2B-GGUF:Q4_K_M");
  assert.deepEqual([all.get(askBroken.id)!.state, all.get(askBroken.id)!.tries], ["candidate", 1]);
  assert.ok(!existsSync(join(frames, askYes.id)) && !existsSync(join(frames, askNo.id)));
  assert.ok(existsSync(join(frames, askBroken.id)), "kept for the next try");

  await ask();
  const third = await ask();
  assert.deepEqual([third.summary.failed, rows().get(askBroken.id)!.state], [1, "failed"]);
  assert.ok(!existsSync(join(frames, askBroken.id)));
  assert.equal((await checks("--count")).stdout.trim(), "0");
});

test("clean-up: checks of photos gone from Immich are removed; a broken list removes nothing", async () => {
  const existing = join(dataDir, "existing.txt");
  const cleanUp = async (...extra: string[]) => lastLog((await checks("--clean-up", "--existing", existing, ...extra)).stdout);
  writeFileSync(existing, "");
  assert.deepEqual((await cleanUp()).skipped, "the photo list is empty");
  const kept = [...rows().keys()].filter((id) => id !== clear.id);
  writeFileSync(existing, kept.join("\n") + "\n");
  assert.deepEqual([(await cleanUp("--max-removals", "0")).removed, rows().has(clear.id)], [false, true]);
  const cleaned = await cleanUp();
  assert.deepEqual([cleaned.gone, cleaned.removed, rows().has(clear.id)], [1, true, false]);
});

test("Immich's memories: the list query and a removal script while switched on; nothing at all while off or without a start time", async () => {
  const script = join(filterDir, "removals.sql");
  assert.equal((await checks("--switch")).stdout.trim(), "on");
  const sql = (await checks("--list-sql")).stdout;
  assert.match(sql, /^DO \$\$\n.*RAISE EXCEPTION.*END \$\$;\nSELECT m\.id, ma\."assetId".*FROM memory m JOIN memory_asset ma/s);

  const memory = randomUUID();
  const unchecked = randomUUID();
  const soon = new Date(Date.now() + 3_600_000).toISOString();
  const made = new Date(Date.now() + 1_000).toISOString();
  writeFileSync(join(filterDir, "memory-assets.tsv"), [
    [memory, askYes.id, made, soon], [memory, askNo.id, made, soon], [memory, unchecked, made, soon], [memory, collage.id, made, soon],
    [randomUUID(), askYes.id, "2026-12-01T00:00:00.000Z", soon],
  ].map((r) => r.join("\t")).join("\n") + "\n");
  const dry = lastLog((await checks("--removals", "--dry-run")).stdout);
  assert.deepEqual([dry.event, dry.listed, dry.removing, dry.memories, dry.dryRun], ["nudity_memories", 5, 2, 1, true]);
  const text = readFileSync(script, "utf8");
  assert.ok(text.includes(`${memory}\t${askYes.id}\n${memory}\t${unchecked}\n\\.\n`));
  assert.match(text, /ROLLBACK;\n$/);
  await checks("--removals");
  assert.match(readFileSync(script, "utf8"), /COMMIT;\n$/);

  writeFileSync(join(filterDir, "memory-assets.tsv"), Array.from({ length: 101 }, () => [randomUUID(), askYes.id, made, soon].join("\t")).join("\n") + "\n");
  const capped = await checks("--removals").then(() => ({ code: 0, stdout: "" }), (e: { code: number; stdout: string }) => e);
  assert.deepEqual([capped.code, lastLog(capped.stdout).removing, lastLog(capped.stdout).left], [3, 100, 1]);
  assert.equal(readFileSync(script, "utf8").split("\n").filter((l) => l.endsWith(`\t${askYes.id}`)).length, 100, "the capped set is still taken out");

  writeFileSync(join(filterDir, "memory-assets.tsv"), [memory, askNo.id, made, soon].join("\t") + "\n");
  assert.equal(lastLog((await checks("--removals")).stdout).removing, 0);
  assert.ok(!existsSync(script), "nothing to take out, no script");

  const db = new DatabaseSync(join(dataDir, "data.db"));
  db.exec("DELETE FROM nudity_switch");
  db.close();
  const noStart = await checks("--switch");
  assert.deepEqual([noStart.stdout.trim(), /no start time/.test(noStart.stderr)], ["off", true]);
  assert.equal((await checks("--list-sql")).stdout, "");
  await setSwitch(false);
  assert.equal((await checks("--switch")).stdout.trim(), "off");
  assert.equal((await checks("--list-sql")).stdout, "");
  assert.equal(lastLog((await checks("--removals")).stdout).skipped, "switched off");
  assert.ok(!existsSync(script));
});