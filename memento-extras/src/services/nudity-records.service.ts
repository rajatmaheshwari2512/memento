import { readFileSync } from "node:fs";
import { parseScan } from "../schemas/nudity.schema.ts";
import { deleteNudityChecks, nudityStates, recordNudityFailure, saveScan } from "./repositories/nudity.repository.ts";
import type { GoneChecks, ScansSaved } from "../types/nudity.types.ts";

export function saveScans(file: string): ScansSaved {
  const saved: ScansSaved = { cleared: 0, candidates: 0, retry: 0, failed: 0, skipped: 0 };
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (line.trim() === "") continue;
    const scan = parseScan(line);
    if (!scan) saved.skipped++;
    else if (scan.status === "ok") {
      saveScan(scan);
      if (scan.flagged) saved.candidates++;
      else saved.cleared++;
    } else if (recordNudityFailure(scan.id, scan.ownerId, scan.error) === "failed") saved.failed++;
    else saved.retry++;
  }
  return saved;
}

export function removeGoneChecks(existing: Set<string>, max: number): GoneChecks {
  const gone = [...nudityStates().keys()].filter((id) => !existing.has(id));
  if (gone.length === 0 || gone.length > max) return { gone: gone.length, removed: false };
  deleteNudityChecks(gone);
  return { gone: gone.length, removed: true };
}
