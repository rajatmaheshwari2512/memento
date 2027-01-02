import { FAILED_TRIES, NUDENET_MODELS } from "../../constants/nudity.constants.ts";
import { atomically, database } from "../../db/database.ts";
import type { NudityCandidate, NudityState, Scan, TrialCheck, Verdict } from "../../types/nudity.types.ts";

export function recordNuditySwitch(on: boolean): void {
  if (on) {
    database().prepare("INSERT INTO nudity_switch (id, on_since) VALUES (1, ?) ON CONFLICT (id) DO NOTHING").run(new Date().toISOString());
  } else {
    database().prepare("DELETE FROM nudity_switch").run();
  }
}

export function nudityOnSince(): string | null {
  const row = database().prepare("SELECT on_since FROM nudity_switch WHERE id = 1").get() as { on_since: string } | undefined;
  return row?.on_since ?? null;
}

export function nudityStates(): Map<string, NudityState> {
  const rows = database().prepare("SELECT asset_id, state FROM nudity_checks").all() as Array<{ asset_id: string; state: NudityState }>;
  return new Map(rows.map((r) => [r.asset_id, r.state]));
}

export function statesOf(assetIds: Iterable<string>): Map<string, NudityState> {
  const out = new Map<string, NudityState>();
  const get = database().prepare("SELECT state FROM nudity_checks WHERE asset_id = ?");
  for (const id of assetIds) {
    const row = get.get(id) as { state: NudityState } | undefined;
    if (row) out.set(id, row.state);
  }
  return out;
}

export function clearedOf(assetIds: Iterable<string>): Set<string> {
  return new Set([...statesOf(assetIds)].filter(([, state]) => state === "clear").map(([id]) => id));
}

export function saveScan(scan: Scan & { status: "ok" }): void {
  database().prepare(`
    INSERT INTO nudity_checks (asset_id, owner_id, state, small_score, large_score, frames, asked, models, source, checked_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scan', ?)
    ON CONFLICT (asset_id) DO UPDATE SET
      owner_id = excluded.owner_id, state = excluded.state, small_score = excluded.small_score, large_score = excluded.large_score,
      frames = excluded.frames, asked = excluded.asked, p_yes = NULL, models = excluded.models, source = 'scan', checked_at = excluded.checked_at
    WHERE nudity_checks.state = 'candidate'
  `).run(
    scan.id, scan.ownerId, scan.flagged ? "candidate" : "clear", scan.small, scan.large, scan.frames, scan.asked, NUDENET_MODELS,
    new Date().toISOString(),
  );
}

export function recordNudityFailure(assetId: string, ownerId: string, error: string): NudityState {
  return atomically(() => {
    const now = new Date().toISOString();
    const row = database().prepare("SELECT state, tries FROM nudity_checks WHERE asset_id = ?").get(assetId) as
      { state: NudityState; tries: number } | undefined;
    if (row && row.state !== "candidate") return row.state;
    const tries = (row?.tries ?? 0) + 1;
    const state: NudityState = tries >= FAILED_TRIES ? "failed" : "candidate";
    database().prepare(`
      INSERT INTO nudity_checks (asset_id, owner_id, state, tries, last_error, models, source, checked_at) VALUES (?, ?, ?, ?, ?, ?, 'scan', ?)
      ON CONFLICT (asset_id) DO UPDATE SET state = excluded.state, tries = excluded.tries, last_error = excluded.last_error, checked_at = excluded.checked_at
    `).run(assetId, ownerId, state, tries, error, NUDENET_MODELS, now);
    return state;
  });
}

export function saveVerdict(assetId: string, verdict: Verdict): void {
  database().prepare(`
    UPDATE nudity_checks SET state = ?, p_yes = ?, asked = ?, models = ?, last_error = NULL, checked_at = ?
    WHERE asset_id = ? AND state = 'candidate'
  `).run(
    verdict.keptOut ? "kept_out" : "clear", verdict.pYes, verdict.asked, `${NUDENET_MODELS}; ${verdict.model}`, new Date().toISOString(), assetId,
  );
}

export function nudityCandidates(): NudityCandidate[] {
  const rows = database().prepare("SELECT asset_id, owner_id FROM nudity_checks WHERE state = 'candidate' ORDER BY checked_at, rowid")
    .all() as Array<{ asset_id: string; owner_id: string }>;
  return rows.map((r) => ({ assetId: r.asset_id, ownerId: r.owner_id }));
}

export function insertTrialChecks(checks: TrialCheck[], checkedAt: string): number {
  return atomically(() => {
    const insert = database().prepare(`
      INSERT INTO nudity_checks (asset_id, owner_id, state, small_score, large_score, frames, p_yes, asked, models, source, checked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'trial', ?)
      ON CONFLICT (asset_id) DO NOTHING
    `);
    return checks.reduce(
      (n, c) => n + Number(insert.run(c.assetId, c.ownerId, c.state, c.small, c.large, c.frames, c.pYes, c.asked, c.models, checkedAt).changes),
      0,
    );
  });
}

export function deleteNudityChecks(assetIds: string[]): void {
  atomically(() => {
    const remove = database().prepare("DELETE FROM nudity_checks WHERE asset_id = ?");
    for (const id of assetIds) remove.run(id);
  });
}
