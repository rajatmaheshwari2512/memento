import type { AssetJson, PersonEntry } from "./immich.types.ts";

export type Understood = Omit<Plan, "words" | "places"> & { place: Place | null };

export type Place = { name: string; kind: PlaceKind };
export type PlaceKind = "city" | "state" | "country";

export type PlaceMatch = { place: Place; words: string[] };

export type PlaceFound = { name: string; admin1name?: string; admin2name?: string };

export type AskResult = { understood: Understood; assets: AssetJson[]; nextCursor: string | null };

export type Filter = Record<string, unknown>;

export type Instants = { gte: string; lt: string };

export type AskRequest = { question: string; timeZone: string; language: string; cursor: string | null };

export type Person = PersonEntry;

export type DateRange = { from: string; to: string };

export type PhraseReading = Pick<Plan, "people" | "dates" | "words" | "hints">;

export type Plan = {
  text: string;
  words: string[];
  people: Array<{ id: string; name: string }>;
  dates: { label: string; ranges: DateRange[] } | null;
  type: "IMAGE" | "VIDEO" | null;
  favorite: boolean;
  order: "newest" | "oldest" | null;
  hints: string[];
  places: string[];
};

export type Today = { y: number; m: number; d: number };

export type ReaderContext = {
  people: Person[];
  accountName: string;
  today: Today;
};

export type Found = { ranges: DateRange[]; label?: string };

export type ReaderReply = { tokens: string[]; tags: string[] };

export type ReaderSpan = { kind: string; start: number; words: string[] };
