import type { Scan } from "../types/nudity.types.ts";
import { isUuid } from "../utils/http-error.ts";

const MAX_ERROR_CHARS = 100;

const score = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1;
const count = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;

export function parseScan(line: string): Scan | null {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { id, owner: ownerId, status } = data;
  if (!isUuid(id) || !isUuid(ownerId)) return null;
  if (status === "ok") {
    const { frames, small, large, flagged, asked } = data;
    if (!count(frames) || !score(small) || !score(large) || typeof flagged !== "boolean" || !count(asked)) return null;
    return { id, ownerId, status, frames, small, large, flagged, asked };
  }
  if (status === "started") return { id, ownerId, status };
  if (status !== "unreadable" && status !== "error") return null;
  const error = typeof data.error === "string" && data.error !== "" ? data.error.slice(0, MAX_ERROR_CHARS) : status;
  return { id, ownerId, status, error };
}
