import type { VideoFormat } from "../../creations/src/job.ts";
import type { Credential, User } from "./immich.types.ts";

export type NoiseState = "queued" | "running" | "done" | "failed";

export type NoiseJobRow = {
  id: string; user_id: string; asset_id: string; state: NoiseState; copy_id: string | null; error: string | null;
  video_ms: number | null; video_bytes: number | null; created_at: string; started_at: string | null; finished_at: string | null;
};

export type QueuedNoiseJob = {
  id: string; user: User; cred: Credential; assetId: string; format: VideoFormat; mime: string; extension: string; queuedAt: number;
};

export type NoiseStatus = { jobId: string; state: NoiseState; assetId?: string; error?: string };
