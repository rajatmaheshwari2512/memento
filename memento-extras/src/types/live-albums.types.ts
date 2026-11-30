export type Row = {
  id: string; user_id: string; album_id: string; album_name: string; match: string; since: string | null;
  created_at: string; updated_at: string; last_run_at: string | null; last_added: number; paused_reason: string | null;
};

export type LiveAlbum = {
  id: string; albumId: string; albumName: string; match: "any" | "all"; include: string[]; exclude: string[];
  since: string | null; createdAt: string; lastRunAt: string | null; lastAdded: number; totalAdded: number;
  pausedReason: string | null;
};

export type Seen = { assetId: string; outcome: "added" | "duplicate" | "refused"; error: string | null };

export type StoredKey = { keyId: string; sealed: string };

export type RunResult = { added: number; considered: number; skipped: string | null };

export type People = { include: string[]; exclude: string[] };

export type Rules = People & { match: "any" | "all"; since: string | null };

export type NewLiveAlbum = { album: { albumId: string } | { albumName: string }; rules: Rules };

export type CheckResult = RunResult & { liveAlbum: LiveAlbum };
