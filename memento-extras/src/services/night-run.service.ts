import { readFileSync } from "node:fs";
import { MAX_REMOVED_SHARE, MIN_REMOVALS } from "../constants/captions.constants.ts";
import { closeDatabase } from "../db/database.ts";
import { creationRunning } from "./repositories/creations.repository.ts";
import { noiseJobRunning } from "./repositories/reduce-noise.repository.ts";
import { isUuid } from "../utils/http-error.ts";

export function fail(message: string): never {
  console.error(message);
  process.exit(2);
}

export function done(exitCode = 0): never {
  closeDatabase();
  process.exit(exitCode);
}

export function renderRunning(): boolean {
  return creationRunning() || noiseJobRunning();
}

export function existingIds(file: string): Set<string> {
  return new Set(readFileSync(file, "utf8").split("\n").map((l) => l.trim()).filter((l) => isUuid(l)));
}

export function removalLimit(given: string | undefined, kept: () => number): number {
  const max = given !== undefined ? Number(given) : Math.max(MIN_REMOVALS, Math.ceil(kept() * MAX_REMOVED_SHARE));
  if (!Number.isInteger(max) || max < 0) fail("--max-removals must be a whole number");
  return max;
}
