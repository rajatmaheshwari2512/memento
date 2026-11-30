import type { Tag } from "./captions.types.ts";
import type { Quality } from "./creations.types.ts";

export type Theme =
  | "trip" | "month" | "big_day" | "spotlight" | "topic" | "over_the_years" | "then_and_now" | "together" | "moment" | "season" | "year_review" | "festival";

export type RotationKind = "topic" | "over_the_years" | "together" | "then_and_now" | "moment";

export type Topic = { id: string; group: string; tags: readonly Tag[]; words?: readonly string[]; titles: readonly string[] };

export type LibraryItem = {
  id: string;
  takenAt: number;
  day: string;
  isImage: boolean;
  isFavorite: boolean;
  lat: number | null;
  lon: number | null;
  city: string | null;
};

export type Candidate = {
  id: string;
  isImage: boolean;
  takenAt: number;
  localDateTime: string;
  day: string;
  isFavorite: boolean;
  rating: number | null;
  durationMs: number | null;
  fileName: string;
  mime: string | null;
  hasCamera: boolean;
  megapixels: number | null;
  shape: string | null;
  duplicateId: string | null;
  people: Array<{ id: string; named: boolean }>;
  hiddenPerson: boolean;
  lat: number | null;
  lon: number | null;
  city: string | null;
  state: string | null;
  country: string | null;
  stacked: boolean;
};

export type SpotlightPerson = { id: string; name: string; birthDate: string | null; photos: number };

export type NamedPerson = SpotlightPerson & { months: Array<{ month: string; count: number }> };

export type Pair = { a: NamedPerson; b: NamedPerson; photos: number };

export type Festival = { id: string; label: string; words: readonly string[]; dates: Readonly<Record<number, string>> };

export type History = {
  keys: Set<string>;
  madeToday: number;
  lastSpotlight: string | null;
  spotlightPeople: Map<string, string>;
  lastPastBigDay: string | null;
  trips: Array<{ first: string; last: string }>;
  shown: Array<{ first: string; last: string }>;
  lastMade: string | null;
  topics: Map<string, { last: string | null; tried: string; made: number }>;
  themeLast: Map<Theme, string>;
  subjects: Map<string, string>;
  lastMoment: string | null;
};

export type Plan =
  | { theme: "trip"; key: string; first: string; last: string; farIds: Set<string> }
  | { theme: "month"; key: string; month: string; first: string; last: string }
  | { theme: "big_day"; key: string; first: string; last: string; recent: boolean }
  | { theme: "spotlight"; key: string; person: SpotlightPerson }
  | { theme: "topic"; key: string; topic: Topic; turn: number }
  | { theme: "over_the_years"; key: string; person: NamedPerson; month: string }
  | { theme: "then_and_now"; key: string; person: NamedPerson }
  | { theme: "together"; key: string; pair: Pair }
  | { theme: "moment"; key: string }
  | { theme: "season"; key: string; name: string; first: string; last: string }
  | { theme: "year_review"; key: string; year: string; first: string; last: string }
  | { theme: "festival"; key: string; festival: Festival; days: Array<{ first: string; last: string }> };

export type PickOptions = {
  count: number;
  start: number;
  end: number;
  avoid: Set<string>;
  never: Set<string>;
  focusPersonId?: string;
  prefer?: Set<string>;
  quality?: Map<string, Quality>;
};

export type ThemedMemory = {
  memoryId: string;
  theme: Theme;
  label: string;
  memoryAt: string;
  showAt: string;
  hideAt: string;
};

export type ThemedMemoryRow = {
  id: number; user_id: string; theme: Theme; theme_key: string; memory_id: string | null; status: string;
  label: string | null; person_id: string | null; first_day: string | null; last_day: string | null; score: number | null; memory_at: string | null; show_at: string | null; hide_at: string | null;
  made_on: string; created_at: string;
};

export type MemoryUserRow = {
  user_id: string; key_id: string | null; sealed: string | null; permissions: string | null; creations: number;
  paused_reason: string | null; last_run_day: string | null; last_attempt_at: string | null; created_at: string; updated_at: string;
};

export type MemorySettings = {
  enabled: boolean;
  creations: boolean;
  pausedReason: string | null;
  lastRunDay: string | null;
};

export type SettingsChange = { enabled?: boolean; creations?: boolean };

export type RunSummary = {
  day: string;
  made: Array<{ memoryId: string; theme: Theme; label: string; assets: number }>;
  skipped: Array<{ theme: Theme | null; reason: string }>;
  creationsQueued: number;
};

export type RunOptions = { creations: boolean };
