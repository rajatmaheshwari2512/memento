import type { TAGS } from "../constants/captions.constants.ts";

export type Tag = (typeof TAGS)[number];

export type Caption = { caption: string; tags: Tag[] };

export type CaptionRecord = Caption & {
  assetId: string;
  ownerId: string;
  model: string;
};

export type PhotoToCaption = { id: string; ownerId: string; path: string; uploadedAt: string };

export type Reply = {
  choices?: { message?: { content?: unknown; reasoning_content?: unknown } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

export type CaptionResult = CaptionRecord & { seconds: number; promptTokens?: number; completionTokens?: number };

export type CaptionMatch = { assetId: string; caption: string; tags: Tag[] };

export type GoneCaptions = { gone: number; removed: boolean };
export type ImportResult = { imported: number; skipped: number; total: number };
