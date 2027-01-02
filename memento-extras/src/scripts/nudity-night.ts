//   node src/scripts/nudity-night.ts --dir /nudity --photos /work/photos.tsv --to-scan [--yield]
//   node src/scripts/nudity-night.ts --dir /nudity --save-scans
//   node src/scripts/nudity-night.ts --dir /nudity --count [--yield]
//   node src/scripts/nudity-night.ts --dir /nudity --llama http://127.0.0.1:8090 --until <time> [--yield]
//   node src/scripts/nudity-night.ts --dir /nudity --clean-up --existing /work/existing.txt [--max-removals N]
//   node src/scripts/nudity-night.ts --dir /nudity --switch
//   node src/scripts/nudity-night.ts --dir /nudity --list-sql
//   node src/scripts/nudity-night.ts --dir /nudity --removals [--dry-run]

import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { MAX_REMOVED_SHARE, MIN_REMOVALS } from "../constants/captions.constants.ts";
import { ASK_TIMEOUT_MS, MEMORY_GUARD_SQL, MEMORY_LIST_SQL, REMOVALS_LEFT_EXIT, WORK_FILES } from "../constants/nudity.constants.ts";
import { closeDatabase } from "../db/database.ts";
import { modelAnswers, modelName } from "../services/captions.service.ts";
import { getFlags } from "../services/flags.service.ts";
import {
  framesOf, readMemoryAssetIds, removeFrames, removeGoneChecks, saveScans, tidyFrames, toScan,
} from "../services/nudity-records.service.ts";
import { askNudity, memoryRemovals, readMemoryAssets, removalScript, saysYes } from "../services/nudity.service.ts";
import { creationAssetIds, creationRunning } from "../services/repositories/creations.repository.ts";
import {
  nudityCandidates, nudityOnSince, nudityStates, recordNudityFailure, saveVerdict, statesOf,
} from "../services/repositories/nudity.repository.ts";
import { noiseJobRunning } from "../services/repositories/reduce-noise.repository.ts";
import { isUuid } from "../utils/http-error.ts";
import { log } from "../utils/http.ts";

const { values: args } = parseArgs({
  options: {
    dir: { type: "string" },
    photos: { type: "string" },
    "to-scan": { type: "boolean", default: false },
    "save-scans": { type: "boolean", default: false },
    count: { type: "boolean", default: false },
    llama: { type: "string" },
    until: { type: "string" },
    "clean-up": { type: "boolean", default: false },
    existing: { type: "string" },
    "max-removals": { type: "string" },
    yield: { type: "boolean", default: false },
    switch: { type: "boolean", default: false },
    "list-sql": { type: "boolean", default: false },
    removals: { type: "boolean", default: false },
    "dry-run": { type: "boolean", default: false },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

function done(exitCode = 0): never {
  closeDatabase();
  process.exit(exitCode);
}

if (!args.dir) fail("Usage: node src/scripts/nudity-night.ts --dir <folder> (--to-scan | --save-scans | --count | --llama <url> --until <time> | --clean-up)");
const dir = args.dir;
const frames = join(dir, WORK_FILES.frames);
const switchedOn = () => getFlags().nudityFilter.enabled;
const busy = () => args.yield && (creationRunning() || noiseJobRunning());

function waiting() {
  const urgent = readMemoryAssetIds(join(dir, WORK_FILES.memoryAssets));
  return nudityCandidates()
    .filter((c) => framesOf(frames, c.assetId).length > 0)
    .sort((a, b) => Number(urgent.has(b.assetId)) - Number(urgent.has(a.assetId)));
}

if (args["to-scan"]) {
  if (!args.photos) fail("--to-scan needs --photos <tsv>");
  if (!switchedOn()) {
    tidyFrames(frames, false);
    console.log("off");
  } else if (busy()) console.log("busy");
  else {
    tidyFrames(frames);
    const items = toScan(args.photos, frames, readMemoryAssetIds(join(dir, WORK_FILES.memoryAssets)));
    const todo = join(dir, WORK_FILES.todo);
    rmSync(todo, { force: true });
    writeFileSync(todo, items.map((i) => [i.id, i.ownerId, i.type, i.preview, i.original, i.ms].join("\t") + "\n").join(""), { mode: 0o600, flag: "wx" });
    console.log(items.length);
  }
  done();
}

if (args["save-scans"]) {
  log({ event: "nudity_scans", ...saveScans(join(dir, WORK_FILES.scans)) });
  done();
}

if (args.count) {
  console.log(!switchedOn() ? "off" : busy() ? "busy" : waiting().length);
  done();
}

function removingSince(): string | null {
  if (!switchedOn()) return null;
  const since = nudityOnSince();
  if (!since) console.error("The nudity filter is on but has no start time; nothing is taken out of Immich's memories.");
  return since;
}

if (args.switch) {
  console.log(removingSince() ? "on" : "off");
  done();
}

if (args["list-sql"]) {
  if (removingSince()) console.log(`${MEMORY_GUARD_SQL}\n${MEMORY_LIST_SQL}`);
  done();
}

if (args.removals) {
  const script = join(dir, WORK_FILES.removals);
  rmSync(script, { force: true });
  const since = removingSince();
  if (!since) {
    log({ event: "nudity_memories", skipped: "switched off" });
    done();
  }
  const rows = readMemoryAssets(join(dir, WORK_FILES.memoryAssets));
  const { listed, removing, left } = memoryRemovals(rows, Date.now(), since, statesOf(rows.map((r) => r.assetId)), creationAssetIds());
  if (removing.length > 0) writeFileSync(script, removalScript(removing, args["dry-run"]), { mode: 0o600 });
  log({
    event: "nudity_memories", listed, removing: removing.length, memories: new Set(removing.map((r) => r.memoryId)).size,
    ...(args["dry-run"] ? { dryRun: true } : {}), ...(left > 0 ? { left } : {}),
  });
  done(left > 0 ? REMOVALS_LEFT_EXIT : 0);
}

if (args["clean-up"]) {
  if (!args.existing) fail("--clean-up needs --existing <file>");
  const existing = new Set(readFileSync(args.existing, "utf8").split("\n").map((l) => l.trim()).filter((l) => isUuid(l)));
  const max = args["max-removals"] !== undefined
    ? Number(args["max-removals"])
    : Math.max(MIN_REMOVALS, Math.ceil(nudityStates().size * MAX_REMOVED_SHARE));
  if (!Number.isInteger(max) || max < 0) fail("--max-removals must be a whole number");
  if (existing.size === 0) {
    log({ event: "nudity_cleanup", gone: 0, removed: false, skipped: "the photo list is empty" });
  } else {
    const { gone, removed } = removeGoneChecks(existing, max);
    if (removed) tidyFrames(frames);
    log({ event: "nudity_cleanup", gone, removed, ...(gone > max ? { skipped: `more than ${max} to remove; check the photo list` } : {}) });
  }
  done();
}

const url = args.llama?.replace(/\/+$/, "");
const until = Date.parse(args.until ?? "");
if (!url || Number.isNaN(until)) fail("--llama and --until (a time, e.g. 2027-01-02T07:00:00+05:30) are needed");

const started = performance.now();
const counts = { keptOut: 0, cleared: 0, failed: 0 };
const on = switchedOn();
const queue = on ? waiting() : [];

function finish(stopped: string, exitCode = 0): never {
  const checked = counts.keptOut + counts.cleared + counts.failed;
  log({
    event: "nudity_night", checked, ...counts, waiting: queue.length - checked, stopped, minutes: Math.round((performance.now() - started) / 60_000),
  });
  closeDatabase();
  process.exit(exitCode);
}

process.on("SIGTERM", () => finish("stopped"));

if (!on) finish("switched off");
const model = await modelName(url).catch(() => finish("the model didn't answer", 1));
for (const { assetId, ownerId } of queue) {
  if (Date.now() >= until) finish(args.yield ? "time's up" : "morning");
  if (!switchedOn()) finish("switched off");
  if (busy()) finish("a render started");
  try {
    let pYes = 0;
    let asked = 0;
    let keptOut = false;
    for (const frame of framesOf(frames, assetId)) {
      const answer = await askNudity(url, await readFile(frame), ASK_TIMEOUT_MS);
      asked++;
      pYes = Math.max(pYes, answer.pYes);
      if (saysYes(answer)) {
        keptOut = true;
        break;
      }
    }
    saveVerdict(assetId, { keptOut, pYes, asked, model });
    removeFrames(frames, assetId);
    if (keptOut) counts.keptOut++;
    else counts.cleared++;
  } catch (error) {
    const kind = error instanceof Error ? ((error as { code?: string }).code ?? error.message) : "failed";
    log({ event: "nudity_check_failed", error: kind });
    if (!(await modelAnswers(url))) finish("the model stopped answering", 1);
    counts.failed++;
    if (recordNudityFailure(assetId, ownerId, kind) === "failed") removeFrames(frames, assetId);
  }
}
finish("all done");
