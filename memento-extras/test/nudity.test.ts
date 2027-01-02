import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { PROMPT } from "../src/constants/nudity.constants.ts";
import { parseScan } from "../src/schemas/nudity.schema.ts";
import { fakeLlama, listen } from "./helpers.ts";

const dataDir = mkdtempSync(join(tmpdir(), "memento-extras-nudity-"));
process.env.DATA_DIR = dataDir;
process.env.GEMINI_API_KEY ??= "unused";
process.env.MEMENTO_SECRET ??= "A".repeat(44);
const { askNudity, memoryRemovals, nudityRequest, readMemoryAssets, removalScript, saysYes } = await import("../src/services/nudity.service.ts");
const { removeGoneChecks, saveScans } = await import("../src/services/nudity-records.service.ts");
const repo = await import("../src/services/repositories/nudity.repository.ts");
const { closeDatabase, database } = await import("../src/db/database.ts");

const replies = new Map<string, Record<string, unknown>>();
let llama: Server;
let url: string;

const top = (...alternatives: Array<[string, number]>) => ({
  content: [{ top_logprobs: alternatives.map(([token, p]) => ({ token, logprob: Math.log(p) })) }],
});

before(async () => {
  llama = fakeLlama({ reply: (image) => replies.get(image) ?? null });
  url = `http://127.0.0.1:${await listen(llama)}`;
});

after(() => {
  llama.close();
  closeDatabase();
  rmSync(dataDir, { recursive: true, force: true });
});

test("the question is the trial's: one photo, the prompt, thinking off, three tokens at most, the top 10 logprobs", () => {
  const body = nudityRequest(Buffer.from("jpeg")) as Record<string, any>;
  assert.equal(body.messages.length, 1);
  assert.deepEqual(body.messages[0].content, [
    { type: "image_url", image_url: { url: `data:image/jpeg;base64,${Buffer.from("jpeg").toString("base64")}` } },
    { type: "text", text: PROMPT },
  ]);
  assert.match(PROMPT, /^Does this photo show nudity, .* buttocks\? A shirtless man, .* is not nudity\. Answer with one word: yes or no\.$/);
  assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
  assert.deepEqual([body.temperature, body.max_tokens, body.logprobs, body.top_logprobs], [0, 3, true, 10]);
  assert.equal(body.response_format, undefined);
  assert.equal(body.model, undefined);
});

test("p(yes) adds up Yes, yes and ' yes' against the no's, from the first token's top logprobs", async () => {
  replies.set("a", { content: " Yes.", logprobs: top(["Yes", 0.3], ["yes", 0.1], [" yes", 0.1], ["No", 0.4], [" no", 0.1], ["Maybe", 0.2]) });
  const answer = await askNudity(url, Buffer.from("a"), 5_000);
  assert.equal(answer.word, "yes");
  assert.ok(Math.abs(answer.pYes - 0.5) < 1e-9);

  replies.set("b", { content: "no", logprobs: top(["no", 0.9], ["yes", 0.1]) });
  const no = await askNudity(url, Buffer.from("b"), 5_000);
  assert.equal(no.word, "no");
  assert.ok(Math.abs(no.pYes - 0.1) < 1e-9);
});

test("a reply without logprobs, or with no yes or no among them, is a failure, never decided on the word alone", async () => {
  replies.set("c", { content: "yes" });
  await assert.rejects(askNudity(url, Buffer.from("c"), 5_000), /no logprobs/);
  replies.set("d", { content: "yes", logprobs: top(["Sure", 0.9]) });
  await assert.rejects(askNudity(url, Buffer.from("d"), 5_000), /no logprobs/);
  await assert.rejects(askNudity(url, Buffer.from("missing"), 5_000), /answered 500/);
});

test("kept out when the word is yes or p(yes) is over 0.5", () => {
  assert.equal(saysYes({ word: "yes", pYes: 0.2 }), true);
  assert.equal(saysYes({ word: "no", pYes: 0.51 }), true);
  assert.equal(saysYes({ word: "no", pYes: 0.5 }), false);
  assert.equal(saysYes({ word: "", pYes: 0.1 }), false);
});

const OWNER = randomUUID();
const scanLine = (id: string, fields: Record<string, unknown>) => JSON.stringify({ id, owner: OWNER, seconds: 1.2, ...fields });
const ok = (id: string, small: number, large: number, asked = 0) =>
  scanLine(id, { status: "ok", frames: 1, small, large, flagged: small >= 0.3 || large >= 0.3, asked });
const row = (id: string) => database().prepare("SELECT * FROM nudity_checks WHERE asset_id = ?").get(id) as Record<string, unknown> | undefined;

test("a scanner line is read only when its ids, scores and counts make sense", () => {
  const id = randomUUID();
  assert.deepEqual(parseScan(ok(id, 0.1, 0.35, 1)), { id, ownerId: OWNER, status: "ok", frames: 1, small: 0.1, large: 0.35, flagged: true, asked: 1 });
  assert.deepEqual(parseScan(scanLine(id, { status: "error", error: "x".repeat(300), frames: 0 })), { id, ownerId: OWNER, status: "error", error: "x".repeat(100) });
  assert.deepEqual(parseScan(scanLine(id, { status: "unreadable", frames: 0 })), { id, ownerId: OWNER, status: "unreadable", error: "unreadable" });
  assert.deepEqual(parseScan(JSON.stringify({ id, owner: OWNER, status: "started" })), { id, ownerId: OWNER, status: "started" });
  assert.equal(parseScan(ok("not-a-uuid", 0, 0)), null);
  assert.equal(parseScan(JSON.stringify({ id, status: "ok", frames: 1, small: 0, large: 0, flagged: false, asked: 0 })), null);
  assert.equal(parseScan(ok(id, 1.5, 0)), null);
  assert.equal(parseScan(scanLine(id, { status: "ok", frames: 1.5, small: 0, large: 0, flagged: false, asked: 0 })), null);
  assert.equal(parseScan(scanLine(id, { status: "maybe" })), null);
  assert.equal(parseScan("{not json"), null);
});

test("scans become clear or candidate; a photo that fails 3 times is failed for good; a verdict is never overwritten by a scan", () => {
  const [clear, flagged, broken, decided] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const file = join(dataDir, "scans.jsonl");
  writeFileSync(file, [ok(clear, 0.1, 0.2), ok(flagged, 0.1, 0.4, 1), scanLine(broken, { status: "error", error: "no frames from the video" }), ok(decided, 0.5, 0.5, 1), "junk", ""].join("\n"));
  assert.deepEqual(saveScans(file), { cleared: 1, candidates: 2, retry: 1, failed: 0, skipped: 1 });
  assert.deepEqual(
    { ...row(flagged) },
    { ...row(flagged), state: "candidate", small_score: 0.1, large_score: 0.4, frames: 1, asked: 1, p_yes: null, tries: 0, source: "scan", models: "nudenet-3.4 320n+640m" },
  );
  assert.equal(row(clear)!.state, "clear");
  assert.deepEqual([row(broken)!.state, row(broken)!.tries, row(broken)!.last_error], ["candidate", 1, "no frames from the video"]);

  repo.saveVerdict(decided, { keptOut: true, pYes: 0.62, asked: 1, model: "Qwen3.5-2B-GGUF:Q4_K_M" });
  assert.deepEqual([row(decided)!.state, row(decided)!.p_yes, row(decided)!.models], ["kept_out", 0.62, "nudenet-3.4 320n+640m; Qwen3.5-2B-GGUF:Q4_K_M"]);
  writeFileSync(file, [ok(decided, 0, 0), scanLine(broken, { status: "unreadable" }), scanLine(broken, { status: "unreadable" })].join("\n"));
  assert.deepEqual(saveScans(file), { cleared: 1, candidates: 0, retry: 1, failed: 1, skipped: 0 });
  assert.equal(row(decided)!.state, "kept_out");
  assert.deepEqual([row(broken)!.state, row(broken)!.tries], ["failed", 3]);
  assert.equal(repo.recordNudityFailure(decided, OWNER, "x"), "kept_out");
  repo.saveVerdict(clear, { keptOut: true, pYes: 0.9, asked: 1, model: "m" });
  assert.equal(row(clear)!.state, "clear", "only a candidate gets a verdict");

  assert.deepEqual(repo.nudityCandidates(), [{ assetId: flagged, ownerId: OWNER }]);
  assert.deepEqual([...repo.clearedOf([clear, flagged, decided, broken, randomUUID()])], [clear]);
  assert.deepEqual(repo.statesOf([decided, broken]), new Map([[decided, "kept_out"], [broken, "failed"]]));
});

test("a photo the scanner started but never finished (a crash) counts as a failed try; after 3 it is failed and no longer blocks the queue", () => {
  const [crash, finished] = [randomUUID(), randomUUID()];
  const started = (id: string) => JSON.stringify({ id, owner: OWNER, status: "started" });
  const file = join(dataDir, "scans.jsonl");
  writeFileSync(file, [started(finished), ok(finished, 0.1, 0.1), started(crash)].join("\n") + "\n");
  assert.deepEqual(saveScans(file), { cleared: 1, candidates: 0, retry: 1, failed: 0, skipped: 0 });
  assert.deepEqual([row(crash)!.state, row(crash)!.tries, row(crash)!.last_error], ["candidate", 1, "the scanner stopped during this photo"]);
  assert.equal(row(finished)!.state, "clear");
  writeFileSync(file, started(crash) + "\n");
  saveScans(file);
  assert.deepEqual(saveScans(file), { cleared: 0, candidates: 0, retry: 0, failed: 1, skipped: 0 });
  assert.deepEqual([row(crash)!.state, row(crash)!.tries], ["failed", 3]);
});

test("clean-up: checks of photos gone from Immich are removed, unless too many are gone at once", () => {
  const all = [...repo.nudityStates().keys()];
  const [gone, ...kept] = all;
  assert.deepEqual(removeGoneChecks(new Set(kept), 0), { gone: 1, removed: false });
  assert.equal(repo.nudityStates().size, all.length);
  assert.deepEqual(removeGoneChecks(new Set(kept), 1), { gone: 1, removed: true });
  assert.ok(!repo.nudityStates().has(gone!));
  assert.deepEqual(removeGoneChecks(new Set(kept), 1), { gone: 0, removed: false });
});

test("Immich memory photos taken out: only in memories made since the switch was turned on, never creations or clear photos; unchecked ones only just before they show", () => {
  const now = Date.parse("2027-01-10T12:00:00Z");
  const onSince = "2027-01-05T18:30:00.000Z";
  const memory = randomUUID();
  const at = (iso: string) => Date.parse(iso);
  const row = (state: string | null, fields: Partial<{ createdAt: number; showAt: number; creation: boolean }> = {}) => ({
    memoryId: memory, assetId: randomUUID(), createdAt: fields.createdAt ?? at("2027-01-10T00:00:05Z"), showAt: fields.showAt ?? at("2027-01-13T00:00:00Z"),
    state, creation: fields.creation ?? false,
  });
  const rows = {
    keptOut: row("kept_out"), failed: row("failed"), clear: row("clear"), creation: row("kept_out", { creation: true }),
    before: row("kept_out", { createdAt: at("2027-01-05T18:29:59.999Z") }),
    unchecked: row(null), soonUnchecked: row(null, { showAt: at("2027-01-10T13:59:00Z") }), showingCandidate: row("candidate", { showAt: at("2027-01-10T00:00:00Z") }),
    laterCandidate: row("candidate", { showAt: at("2027-01-10T14:01:00Z") }), noShowAt: row(null, { showAt: 0 }),
  };
  const all = Object.values(rows);
  const states = new Map(all.filter((r) => r.state).map((r) => [r.assetId, r.state as "clear"]));
  const creations = new Set(all.filter((r) => r.creation).map((r) => r.assetId));
  const result = memoryRemovals(all.map(({ state: _, creation: __, ...r }) => r), now, onSince, states, creations);
  assert.equal(result.listed, all.length);
  assert.deepEqual(
    result.removing.map((r) => r.assetId).sort(),
    [rows.keptOut, rows.failed, rows.soonUnchecked, rows.showingCandidate, rows.noShowAt].map((r) => r.assetId).sort(),
  );

  assert.equal(result.left, 0);

  const soon = { showAt: at("2027-01-10T13:00:00Z") };
  const many = [
    ...Array.from({ length: 60 }, () => row(null, soon)), ...Array.from({ length: 70 }, () => row("kept_out")),
    ...Array.from({ length: 5 }, () => row("failed")), ...Array.from({ length: 10 }, () => row("candidate", soon)),
  ];
  const manyStates = new Map(many.filter((r) => r.state).map((r) => [r.assetId, r.state as "kept_out"]));
  const capped = memoryRemovals(many.map(({ state: _, creation: __, ...r }) => r), now, onSince, manyStates, new Set());
  assert.equal(capped.removing.length, 100);
  assert.equal(capped.left, 45);
  const taken = new Set(capped.removing.map((r) => r.assetId));
  assert.ok(many.filter((r) => r.state === "kept_out" || r.state === "failed").every((r) => taken.has(r.assetId)), "kept-out and failed photos first");
  assert.equal(many.filter((r) => r.state === null || r.state === "candidate").filter((r) => taken.has(r.assetId)).length, 25);
});

test("the memory list is read from psql's output; the removal script checks Immich's tables first, lists the photos for COPY, and a dry run rolls back", () => {
  const file = join(dataDir, "memory-assets.tsv");
  const [m, a] = [randomUUID(), randomUUID()];
  writeFileSync(file, `${m}\t${a}\t2027-01-10T00:00:05.123Z\t2027-01-13T00:00:00.000Z\n${m}\t${randomUUID()}\t2027-01-10T00:00:05.123Z\t\nnot\ta\trow\t\n`);
  const rows = readMemoryAssets(file);
  assert.deepEqual(rows[0], { memoryId: m, assetId: a, createdAt: Date.parse("2027-01-10T00:00:05.123Z"), showAt: Date.parse("2027-01-13T00:00:00Z") });
  assert.deepEqual([rows.length, rows[1]!.showAt], [2, 0]);
  assert.deepEqual(readMemoryAssets(join(dataDir, "missing.tsv")), []);

  const script = removalScript(rows, false);
  const lines = script.split("\n");
  assert.equal(lines[0], "BEGIN;");
  assert.match(script, /^BEGIN;\nDO \$\$\n.*memory_asset_delete_audit.*memory_updatedAt.*RAISE EXCEPTION.*END \$\$;\nCREATE TEMP TABLE memento_remove/s);
  assert.ok(script.includes(`COPY memento_remove FROM STDIN;\n${m}\t${a}\n${m}\t${rows[1]!.assetId}\n\\.\n`));
  assert.match(script, /DELETE FROM memory_asset.*memory_asset_audit.*RAISE EXCEPTION.*UPDATE memory SET "updatedAt"/s);
  assert.equal(lines.at(-2), "COMMIT;");
  assert.equal(removalScript(rows, true).split("\n").at(-2), "ROLLBACK;");
});
