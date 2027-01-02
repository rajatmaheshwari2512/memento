export type NudityAnswer = { word: string; pYes: number };

export type TopLogprob = { token?: unknown; logprob?: unknown };

export type NudityReply = {
  choices?: { message?: { content?: unknown }; logprobs?: { content?: { top_logprobs?: TopLogprob[] }[] } }[];
};

export type NudityState = "clear" | "candidate" | "kept_out" | "failed";

export type Scan =
  | { id: string; ownerId: string; status: "ok"; frames: number; small: number; large: number; flagged: boolean; asked: number }
  | { id: string; ownerId: string; status: "unreadable" | "error"; error: string };

export type Verdict = { keptOut: boolean; pYes: number; asked: number; model: string };

export type NudityCandidate = { assetId: string; ownerId: string };

export type ScansSaved = { cleared: number; candidates: number; retry: number; failed: number; skipped: number };

export type GoneChecks = { gone: number; removed: boolean };
