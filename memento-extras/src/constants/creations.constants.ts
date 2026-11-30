// Collages, recap videos, animations and cinematic photos (services/creations.service.ts): which memories get which, the queue's limits, and where they're filed.

import { LIMITS, type Mood, OUTPUT_FILE } from "../../creations/src/job.ts";
import type { Theme } from "../types/memories.types.ts";
import type { CreationKind } from "../types/creations.types.ts";

// What each theme can get.
export const KINDS_FOR: Record<Theme, CreationKind[]> = {
  trip: ["collage", "recap", "animation", "cinematic"], big_day: ["collage", "recap", "animation", "cinematic"],
  month: ["recap", "animation", "cinematic"], spotlight: ["recap", "cinematic"], topic: ["collage", "recap", "cinematic"],
  over_the_years: ["recap", "cinematic"], then_and_now: [], together: ["collage", "recap", "cinematic"], moment: [],
  season: ["recap", "animation", "cinematic"], year_review: ["collage", "recap", "cinematic"], festival: ["collage", "recap", "cinematic"],
};

// Recap videos: 10–20 photos (at least minPhotos), a few seconds from up to `videos` videos, none bigger than 4K.
export const RECAP = { minPhotos: 8, maxPhotos: 20, videos: 4, maxVideoMegapixels: 9 };

// A recap's music: the moods its track may have, by its memory's theme (`old` for a memory whose photos are all over a year old).
export const RECAP_MOODS: Record<Theme | "old", Mood[]> = {
  trip: ["adventure", "upbeat"], big_day: ["festive", "indian-festive"], month: ["upbeat", "calm"], spotlight: ["calm", "indian-calm"],
  topic: ["upbeat", "calm"], over_the_years: ["calm", "indian-calm"], then_and_now: ["calm", "indian-calm"], together: ["calm", "indian-calm"],
  moment: ["calm"], season: ["upbeat", "calm"], year_review: ["upbeat", "calm"], festival: ["festive", "indian-festive"], old: ["nostalgic"],
};

// Animations: a burst of 3–12 near-identical photos, each at most maxGapSeconds after the one before, all within maxSpanSeconds.
export const ANIMATION = { minFrames: LIMITS.animationFrames.min, maxFrames: LIMITS.animationFrames.max, maxGapSeconds: 5, maxSpanSeconds: 12 };

// Once a week, on WEEKLY.weekday's run (local time), the week's best memory gets one collage, one recap video, one animation and one cinematic photo per person, in a memory card of their own (CARD_SHOW_DAYS).
export const WEEKLY = { weekday: 0, days: 7 }; // Sunday (0 = Sunday … 6 = Saturday); memories of the last 7 days

// Creations never use photos from the days of a memory that got creations in the last `days`.
export const USED_EVENTS = { days: 182 };

// Which memory is the week's best: by theme first, then by how good its photos are.
export const THEME_RANK: Record<Theme, number> = {
  year_review: 6, trip: 5, festival: 4, big_day: 3, season: 2, month: 2, together: 1, over_the_years: 1, spotlight: 1, topic: 0, then_and_now: 0, moment: 0,
};

// The queue: one worker, one job at a time across everyone.
export const QUEUE = {
  perUser: 6, // jobs waiting per person; more aren't queued (their memory is still made)
  total: 60, // jobs waiting in all (four a week per person, and room for ones still retrying)
  attempts: 3, // then dropped, with a log line
  backoffMinutes: 30, // after a failure: 30, then 60 minutes
  perDrain: 20, // jobs the worker takes before giving others a turn
};

// Time limits for a render or a quality check. A job only starts if its limit plus AROUND_MS ends before the night captions' hours.
export const TIMEOUT_MS: Record<CreationKind | "quality", number> = {
  collage: LIMITS.collage.ms + 60_000, recap: LIMITS.recap.ms + 60_000, animation: LIMITS.animation.ms + 60_000,
  cinematic: LIMITS.cinematic.ms + 60_000, quality: LIMITS.quality.ms + 20_000,
};
export const AROUND_MS = 10 * 60_000;

// Inputs: Immich's previews for photos, its playback copies for videos.
export const MAX_BYTES = { preview: 25 * 1024 * 1024, thumbnail: 2 * 1024 * 1024, video: 250 * 1024 * 1024 };
// A job isn't started with less free space than this in the work folder.
export const MIN_FREE_BYTES = 4 * 1024 ** 3;

// What the container makes, by name in the job's folder, and the biggest it may be.
export const OUTPUT: Record<CreationKind, { file: string; maxBytes: number }> = {
  collage: { file: OUTPUT_FILE.collage, maxBytes: LIMITS.collage.bytes },
  recap: { file: OUTPUT_FILE.recap, maxBytes: LIMITS.recap.bytes },
  animation: { file: OUTPUT_FILE.animation, maxBytes: LIMITS.animation.bytes },
  cinematic: { file: OUTPUT_FILE.cinematic, maxBytes: LIMITS.cinematic.bytes },
};

// Collages: how many photos one gets (one of LIMITS.collageSizes) from how many its memory has.
export function collageSize(images: number): number {
  return images >= 12 ? 6 : images >= 4 ? 4 : images >= 3 ? 3 : images >= 2 ? 2 : 0;
}

export const TAG = "Memento/Creations";
export const ALBUM_NAME: Record<CreationKind, string> = { collage: "Collages", recap: "Recaps", animation: "Animations", cinematic: "Cinematic" };
export const FILE_PREFIX: Record<CreationKind, string> = {
  collage: "memento-collage", recap: "memento-recap", animation: "memento-animation", cinematic: "memento-cinematic",
};
export const EXTENSION: Record<CreationKind, string> = { collage: "jpg", recap: "mp4", animation: "mp4", cinematic: "mp4" };
export const MIME: Record<CreationKind, string> = { collage: "image/jpeg", recap: "video/mp4", animation: "video/mp4", cinematic: "video/mp4" };
