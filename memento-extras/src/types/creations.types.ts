import type { Mood } from "../../creations/src/job.ts";

export type CreationKind = "collage" | "recap" | "animation" | "cinematic";

export type CreationStamp = { local: string; offset: string; utc: string; gps: { lat: number; lon: number } | null };

export type JobItem = { id: string; image: boolean; durationMs?: number };
export type JobInputs = { items: JobItem[]; stamp: CreationStamp; moods?: Mood[] };

export type Job = {
  id: number; user_id: string; themed_memory_id: number; kind: CreationKind; inputs: string; state: string; rank: number;
  attempts: number; queued_on: string | null; next_at: string; asset_id: string | null; last_error: string | null; created_at: string; updated_at: string;
  card_id: number | null; work_id: string | null; rendered_at: string | null;
};

export type CardRow = { id: number; user_id: string; week: string; themed_memory_id: number; source_memory_at: string };
export type WaitingCard = CardRow & { attempts: number };

export type Quality = { sharpness: number | null; brightness: number; p2: number; p98: number };
