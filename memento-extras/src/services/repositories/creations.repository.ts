import { database } from "../../db/database.ts";
import type { CardRow, CreationKind, Job, JobInputs, Quality, WaitingCard } from "../../types/creations.types.ts";
import type { Theme } from "../../types/memories.types.ts";

export function queuedCount(userId?: string): number {
  const sql = "SELECT COUNT(*) AS n FROM creation_jobs WHERE state IN ('queued', 'running')" + (userId ? " AND user_id = ?" : "");
  return (database().prepare(sql).get(...(userId ? [userId] : [])) as { n: number }).n;
}

export function creationRunning(): boolean {
  return database().prepare("SELECT 1 FROM creation_jobs WHERE state = 'running' LIMIT 1").get() !== undefined;
}

export function propose(userId: string, themedMemoryId: number, kind: CreationKind, inputs: JobInputs, rank: number): number | null {
  const now = new Date().toISOString();
  const result = database().prepare(
    `INSERT OR IGNORE INTO creation_jobs (user_id, themed_memory_id, kind, inputs, state, rank, next_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'proposed', ?, ?, ?, ?)`,
  ).run(userId, themedMemoryId, kind, JSON.stringify(inputs), rank, now, now, now);
  return result.changes ? Number(result.lastInsertRowid) : null;
}

export function cardSince(userId: string, since: string): boolean {
  return database().prepare("SELECT 1 FROM creation_cards WHERE user_id = ? AND week >= ? AND extra = 0").get(userId, since) !== undefined;
}

export function usedSpans(userId: string, since: string): Array<{ first: string; last: string }> {
  return database().prepare(
    `SELECT DISTINCT m.first_day AS first, m.last_day AS last FROM creation_cards c JOIN themed_memories m ON m.id = c.themed_memory_id
     WHERE c.user_id = ? AND c.week >= ? AND c.status IN ('waiting', 'created') AND m.first_day IS NOT NULL AND m.last_day IS NOT NULL`,
  ).all(userId, since) as Array<{ first: string; last: string }>;
}

function ranked<T extends { id: number; theme: Theme; score: number | null }>(memories: T[], themeRank: Record<Theme, number>): T[] {
  return [...memories].sort((a, b) => themeRank[b.theme] - themeRank[a.theme] || (b.score ?? 0) - (a.score ?? 0) || b.id - a.id);
}

function openCard(userId: string, themedMemoryId: number, day: string): number {
  const now = new Date().toISOString();
  return (database().prepare(
    "INSERT INTO creation_cards (user_id, themed_memory_id, week, status, created_at, updated_at) VALUES (?, ?, ?, 'waiting', ?, ?) RETURNING id",
  ).get(userId, themedMemoryId, day, now, now) as { id: number }).id;
}

function queueInCard(cardId: number, day: string, jobIds: number[]): number {
  const now = new Date().toISOString();
  const queue = database().prepare(
    "UPDATE creation_jobs SET state = 'queued', card_id = ?, queued_on = ?, next_at = ?, updated_at = ? WHERE id = ? AND state = 'proposed'",
  );
  return jobIds.reduce((n, id) => n + Number(queue.run(cardId, day, now, now, id).changes), 0);
}

export function pickWeek(userId: string, since: string, today: string, themeRank: Record<Theme, number>): number {
  const db = database();
  const candidates = db.prepare(
    `SELECT DISTINCT m.id, m.theme, m.score FROM themed_memories m JOIN creation_jobs j ON j.themed_memory_id = m.id
     WHERE m.user_id = ? AND m.status = 'created' AND m.made_on >= ? AND j.state = 'proposed'`,
  ).all(userId, since) as Array<{ id: number; theme: Theme; score: number | null }>;
  const best = ranked(candidates, themeRank)[0];
  let queued = 0;
  if (best) {
    const ids = (db.prepare("SELECT id FROM creation_jobs WHERE themed_memory_id = ? AND state = 'proposed'").all(best.id) as Array<{ id: number }>).map((r) => r.id);
    queued = queueInCard(openCard(userId, best.id, today), today, ids);
  }
  db.prepare("UPDATE creation_jobs SET state = 'skipped', updated_at = ? WHERE user_id = ? AND state = 'proposed'").run(new Date().toISOString(), userId);
  return queued;
}

export function nextDue(now: string, renderedOnly = false): Job | undefined {
  const rendered = renderedOnly ? " AND (rendered_at IS NOT NULL OR asset_id IS NOT NULL)" : "";
  return database().prepare(`SELECT * FROM creation_jobs WHERE state = 'queued' AND next_at <= ?${rendered} ORDER BY next_at, id LIMIT 1`).get(now) as Job | undefined;
}

export function markRunning(id: number, workId: string): void {
  database().prepare(
    "UPDATE creation_jobs SET state = 'running', attempts = attempts + 1, work_id = COALESCE(work_id, ?), updated_at = ? WHERE id = ?",
  ).run(workId, new Date().toISOString(), id);
}

export function markRendered(id: number, rendered: boolean): void {
  database().prepare("UPDATE creation_jobs SET rendered_at = ?, updated_at = ? WHERE id = ?").run(rendered ? new Date().toISOString() : null, new Date().toISOString(), id);
}

export function recordAsset(id: number, assetId: string): void {
  database().prepare("UPDATE creation_jobs SET asset_id = ?, updated_at = ? WHERE id = ?").run(assetId, new Date().toISOString(), id);
}

export function markDone(id: number): void {
  database().prepare("UPDATE creation_jobs SET state = 'done', last_error = NULL, updated_at = ? WHERE id = ?").run(new Date().toISOString(), id);
}

export function retryLater(id: number, at: string, error: string): void {
  database().prepare("UPDATE creation_jobs SET state = 'queued', next_at = ?, last_error = ?, updated_at = ? WHERE id = ?").run(at, error, new Date().toISOString(), id);
}

export function release(id: number, at: string, reason: string): void {
  database().prepare(
    "UPDATE creation_jobs SET state = 'queued', attempts = attempts - 1, next_at = ?, last_error = ?, updated_at = ? WHERE id = ?",
  ).run(at, reason, new Date().toISOString(), id);
}

export function drop(id: number, error: string): void {
  database().prepare("UPDATE creation_jobs SET state = 'dropped', last_error = ?, updated_at = ? WHERE id = ?").run(error, new Date().toISOString(), id);
}

export function requeueRunning(): number {
  return database().prepare("UPDATE creation_jobs SET state = 'queued' WHERE state = 'running'").run().changes as number;
}

export function liveWorkIds(): Set<string> {
  const rows = database().prepare("SELECT work_id FROM creation_jobs WHERE state IN ('queued', 'running') AND work_id IS NOT NULL").all() as Array<{ work_id: string }>;
  return new Set(rows.map((r) => r.work_id));
}

export function cardsToFinish(now: string): WaitingCard[] {
  return database().prepare(
    `SELECT c.id, c.user_id, c.week, c.themed_memory_id, c.attempts, m.memory_at AS source_memory_at FROM creation_cards c
     JOIN themed_memories m ON m.id = c.themed_memory_id
     WHERE c.status = 'waiting' AND (c.next_at IS NULL OR c.next_at <= ?)
       AND NOT EXISTS (SELECT 1 FROM creation_jobs j WHERE j.card_id = c.id AND j.state IN ('queued', 'running'))`,
  ).all(now) as WaitingCard[];
}

export function retryCardLater(id: number, at: string): void {
  database().prepare("UPDATE creation_cards SET attempts = attempts + 1, next_at = ?, updated_at = ? WHERE id = ?").run(at, new Date().toISOString(), id);
}

export function cardAssets(card: CardRow): { creations: Array<{ assetId: string; inputs: string }>; photos: string[] } {
  const db = database();
  const creations = db.prepare(
    `SELECT asset_id, inputs FROM creation_jobs WHERE card_id = ? AND state = 'done' AND asset_id IS NOT NULL
     ORDER BY CASE kind WHEN 'collage' THEN 0 WHEN 'recap' THEN 1 ELSE 2 END, id`,
  ).all(card.id) as Array<{ asset_id: string; inputs: string }>;
  const photos = db.prepare("SELECT asset_id FROM themed_memory_assets WHERE themed_memory_id = ?").all(card.themed_memory_id) as Array<{ asset_id: string }>;
  return { creations: creations.map((r) => ({ assetId: r.asset_id, inputs: r.inputs })), photos: photos.map((r) => r.asset_id) };
}

export function setCard(id: number, status: "created" | "empty" | "late" | "failed", memoryId: string | null = null): void {
  database().prepare("UPDATE creation_cards SET status = ?, memory_id = ?, updated_at = ? WHERE id = ?").run(status, memoryId, new Date().toISOString(), id);
}

export function cardsOf(userId: string, limit: number): Array<CardRow & { memory_id: string; theme: Theme; label: string }> {
  return database().prepare(
    `SELECT c.id, c.user_id, c.week, c.themed_memory_id, c.memory_id, m.theme, m.label, m.memory_at AS source_memory_at FROM creation_cards c
     JOIN themed_memories m ON m.id = c.themed_memory_id WHERE c.user_id = ? AND c.status = 'created' ORDER BY c.week DESC LIMIT ?`,
  ).all(userId, limit) as Array<CardRow & { memory_id: string; theme: Theme; label: string }>;
}

export function creationAssetIds(userId?: string): Set<string> {
  const rows = database().prepare(`SELECT asset_id FROM creation_jobs WHERE asset_id IS NOT NULL${userId ? " AND user_id = ?" : ""}`)
    .all(...(userId ? [userId] : [])) as Array<{ asset_id: string }>;
  return new Set(rows.map((r) => r.asset_id));
}

export function qualityOf(assetIds: string[]): Map<string, Quality> {
  const out = new Map<string, Quality>();
  const get = database().prepare("SELECT sharpness, brightness, p2, p98 FROM asset_quality WHERE asset_id = ?");
  for (const id of assetIds) {
    const row = get.get(id) as Quality | undefined;
    if (row) out.set(id, row);
  }
  return out;
}

export function saveQuality(assetId: string, q: Quality): void {
  database().prepare(
    `INSERT INTO asset_quality (asset_id, sharpness, brightness, p2, p98, measured_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (asset_id) DO UPDATE SET sharpness = excluded.sharpness, brightness = excluded.brightness, p2 = excluded.p2,
       p98 = excluded.p98, measured_at = excluded.measured_at`,
  ).run(assetId, q.sharpness, q.brightness, q.p2, q.p98, new Date().toISOString());
}

const ALBUM_COLUMN: Record<CreationKind, string> = {
  collage: "collages_album_id", recap: "recaps_album_id", animation: "animations_album_id", cinematic: "cinematic_album_id",
};

export function albumId(userId: string, kind: CreationKind): string | null {
  const row = database().prepare(`SELECT ${ALBUM_COLUMN[kind]} AS id FROM memory_users WHERE user_id = ?`).get(userId) as { id: string | null } | undefined;
  return row?.id ?? null;
}

export function saveAlbumId(userId: string, kind: CreationKind, id: string): void {
  database().prepare(`UPDATE memory_users SET ${ALBUM_COLUMN[kind]} = ? WHERE user_id = ?`).run(id, userId);
}
