export type NudityAnswer = { word: string; pYes: number };

export type TopLogprob = { token?: unknown; logprob?: unknown };

export type NudityReply = {
  choices?: { message?: { content?: unknown }; logprobs?: { content?: { top_logprobs?: TopLogprob[] }[] } }[];
};

export type NudityState = "clear" | "candidate" | "kept_out" | "failed";

export type Scan =
  | { id: string; ownerId: string; status: "ok"; frames: number; small: number; large: number; flagged: boolean; asked: number }
  | { id: string; ownerId: string; status: "unreadable" | "error"; error: string }
  | { id: string; ownerId: string; status: "started" };

export type Verdict = { keptOut: boolean; pYes: number; asked: number; model: string };

export type NudityCandidate = { assetId: string; ownerId: string };

export type ScansSaved = { cleared: number; candidates: number; retry: number; failed: number; skipped: number };

export type GoneChecks = { gone: number; removed: boolean };

export type MemoryAsset = { memoryId: string; assetId: string; createdAt: number; showAt: number };

export type MemoryRemovals = { listed: number; removing: MemoryAsset[]; skipped?: string };

export type ScanItem ={ id: string; ownerId: string; type: string; preview: string; original: string; ms: string };

export type TrialCheck = {
  assetId: string; ownerId: string; state: "clear" | "kept_out"; small: number; large: number; frames: number;
  pYes: number | null; asked: number | null; models: string;
};

export type TrialModelRow = { ok: boolean; frames: number; best: number };

export type TrialAnswer = { words: string[]; pYes: number | null; asked: number };

export type TrialImport = {
  imported: number; already: number; owners: Record<string, { notFlagged: number; qwenNo: number; keptOut: number; pending: number }>;
};
