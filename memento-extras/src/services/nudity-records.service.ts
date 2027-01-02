import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  IMPORT_BATCH, NUDENET_MODELS, SCAN_STOPPED, TRIAL_CHECKED_AT, TRIAL_MIN_ROWS, TRIAL_MIN_SCORE, TRIAL_QWEN, YES_ABOVE,
} from "../constants/nudity.constants.ts";
import { parseScan } from "../schemas/nudity.schema.ts";
import { creationAssetIds } from "./repositories/creations.repository.ts";
import { deleteNudityChecks, insertTrialChecks, nudityStates, recordNudityFailure, saveScan } from "./repositories/nudity.repository.ts";
import type { GoneChecks, NudityState, ScanItem, ScansSaved, TrialAnswer, TrialCheck, TrialImport, TrialModelRow } from "../types/nudity.types.ts";
import { isUuid } from "../utils/http-error.ts";

export function readMemoryAssetIds(file: string): Set<string> {
  if (!existsSync(file)) return new Set();
  return new Set(readFileSync(file, "utf8").split("\n").map((l) => l.split("\t")[1]?.trim()).filter((id) => isUuid(id)));
}

export function toScan(photosFile: string, framesDir: string, urgent: Set<string>): ScanItem[] {
  const states = nudityStates();
  const creations = creationAssetIds();
  const items: Array<ScanItem & { uploadedAt: string }> = [];
  for (const line of readFileSync(photosFile, "utf8").split("\n")) {
    const [id, ownerId, type, preview, uploadedAt, original, ms] = line.trim().split("\t");
    if (!id || !ownerId || !type || !preview || original === undefined || creations.has(id)) continue;
    const state = states.get(id);
    if (state !== undefined && (state !== "candidate" || existsSync(join(framesDir, id)))) continue;
    items.push({ id, ownerId, type: type.toLowerCase(), preview, original, ms: ms ?? "0", uploadedAt: uploadedAt ?? "" });
  }
  items.sort((a, b) => Number(urgent.has(b.id)) - Number(urgent.has(a.id)) || b.uploadedAt.localeCompare(a.uploadedAt));
  return items.map(({ uploadedAt: _, ...item }) => item);
}

export function framesOf(framesDir: string, assetId: string): string[] {
  const folder = join(framesDir, assetId);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((f) => /^\d+\.jpg$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)).map((f) => join(folder, f));
}

export function removeFrames(framesDir: string, assetId: string): void {
  rmSync(join(framesDir, assetId), { recursive: true, force: true });
}

export function tidyFrames(framesDir: string, keepCandidates = true): number {
  if (!existsSync(framesDir)) return 0;
  const states = keepCandidates ? nudityStates() : new Map<string, NudityState>();
  const stale = readdirSync(framesDir).filter((id) => states.get(id) !== "candidate");
  for (const id of stale) removeFrames(framesDir, id);
  return stale.length;
}

export function saveScans(file: string): ScansSaved {
  const saved: ScansSaved = { cleared: 0, candidates: 0, retry: 0, failed: 0, skipped: 0 };
  const unfinished = new Map<string, string>();
  const failure = (id: string, ownerId: string, error: string) => {
    if (recordNudityFailure(id, ownerId, error) === "failed") saved.failed++;
    else saved.retry++;
  };
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    const scan = parseScan(line);
    if (!scan) {
      saved.skipped++;
      continue;
    }
    if (scan.status === "started") {
      unfinished.set(scan.id, scan.ownerId);
      continue;
    }
    unfinished.delete(scan.id);
    if (scan.status === "ok") {
      saveScan(scan);
      if (scan.flagged) saved.candidates++;
      else saved.cleared++;
    } else failure(scan.id, scan.ownerId, scan.error);
  }
  for (const [id, ownerId] of unfinished) failure(id, ownerId, SCAN_STOPPED);
  return saved;
}

function* tsvRows(file: string, columns: number, valid: (r: string[]) => boolean): Generator<string[]> {
  for (const [i, line] of readFileSync(file, "utf8").split("\n").entries()) {
    if (line.trim() === "") continue;
    const r = line.split("\t");
    if (r.length !== columns || !valid(r)) throw new Error(`${file}, line ${i + 1}: not in the trial's format`);
    yield r;
  }
}

const isCount = (s: string | undefined) => s !== undefined && /^\d+$/.test(s);
const isScore = (s: string | undefined) => s !== undefined && s !== "" && Number.isFinite(Number(s));

function readNudeNet(files: string[], minRows: number): Map<string, { ownerId: string; video: boolean; models: Map<string, TrialModelRow> }> {
  const assets = new Map<string, { ownerId: string; video: boolean; models: Map<string, TrialModelRow> }>();
  let rows = 0;
  for (const file of files) {
    const valid = (r: string[]) => isUuid(r[0]) && isUuid(r[1]) && ["image", "video"].includes(r[2]!) && ["320n", "640m"].includes(r[3]!)
      && isCount(r[5]) && r.slice(7).every(isScore);
    for (const [id, ownerId, type, model, , frames, status, ...scores] of tsvRows(file, 12, valid)) {
      rows++;
      const asset = assets.get(id!) ?? { ownerId: ownerId!, video: type === "video", models: new Map<string, TrialModelRow>() };
      asset.models.set(model!, { ok: status === "ok", frames: Number(frames), best: Math.max(...scores.map(Number)) });
      assets.set(id!, asset);
    }
  }
  if (rows < minRows) throw new Error(`only ${rows} NudeNet rows, fewer than ${minRows}: is a file missing?`);
  return assets;
}

function readQwen(files: string[]): Map<string, TrialAnswer | null> {
  const answers = new Map<string, TrialAnswer | null>();
  const valid = (r: string[]) => isUuid(r[0]) && isCount(r[3]) && (r[5] === "" || isScore(r[5]));
  for (const file of files) {
    for (const [id, , , asked, words, p] of tsvRows(file, 7, valid)) {
      const failed = words === "" || words!.startsWith("error") || words!.startsWith("unreadable");
      answers.set(id!, failed ? null : { words: words!.split(","), pYes: p === "" ? null : Number(p), asked: Number(asked) });
    }
  }
  return answers;
}

export function importTrialVerdicts(nudenetFiles: string[], qwenFiles: string[], minRows = TRIAL_MIN_ROWS): TrialImport {
  const assets = readNudeNet(nudenetFiles, minRows);
  const answers = readQwen(qwenFiles);
  const owners: TrialImport["owners"] = {};
  const checks: TrialCheck[] = [];
  for (const [assetId, { ownerId, video, models }] of assets) {
    const owner = (owners[ownerId] ??= { notFlagged: 0, qwenNo: 0, keptOut: 0, pending: 0 });
    const small = models.get("320n");
    const large = models.get("640m");
    if (!small?.ok || !large?.ok || (video && Math.min(small.frames, large.frames) <= 1)) {
      owner.pending++;
      continue;
    }
    const base = { assetId, ownerId, small: small.best, large: large.best, frames: large.frames };
    if (small.best < TRIAL_MIN_SCORE && large.best < TRIAL_MIN_SCORE) {
      checks.push({ ...base, state: "clear", pYes: null, asked: null, models: NUDENET_MODELS });
      owner.notFlagged++;
      continue;
    }
    const answer = answers.get(assetId);
    if (!answer) {
      owner.pending++;
      continue;
    }
    const keptOut = answer.words.includes("yes") || (answer.pYes !== null && answer.pYes > YES_ABOVE);
    checks.push({ ...base, state: keptOut ? "kept_out" : "clear", pYes: answer.pYes, asked: answer.asked, models: `${NUDENET_MODELS}; ${TRIAL_QWEN}` });
    if (keptOut) owner.keptOut++;
    else owner.qwenNo++;
  }
  let imported = 0;
  for (let i = 0; i < checks.length; i += IMPORT_BATCH) imported += insertTrialChecks(checks.slice(i, i + IMPORT_BATCH), TRIAL_CHECKED_AT);
  return { imported, already: checks.length - imported, owners };
}

export function removeGoneChecks(existing: Set<string>, max: number): GoneChecks {
  const gone = [...nudityStates().keys()].filter((id) => !existing.has(id));
  if (gone.length === 0 || gone.length > max) return { gone: gone.length, removed: false };
  deleteNudityChecks(gone);
  return { gone: gone.length, removed: true };
}
