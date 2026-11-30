import { setTimeout as sleep } from "node:timers/promises";
import { placeNames, searchPlaces } from "../clients/immich.client.ts";
import { PLACES_CACHE_MS, PLACES_RETRY_MS, PLACES_WAIT_MS } from "../constants/ask.constants.ts";
import type { Place, PlaceFound, PlaceKind, PlaceMatch, Plan } from "../types/ask.types.ts";
import type { Credential } from "../types/immich.types.ts";
import { log } from "../utils/http.ts";
import { wordsOf } from "../utils/words.ts";

const KINDS: PlaceKind[] = ["country", "state", "city"];

export type PlaceIndex = Map<string, Place>;

const placeWords = (name: string): string[] => wordsOf(name.normalize("NFD").replace(/\p{M}/gu, "")).filter((w) => w !== "and");
export const placeKey = (name: string): string => placeWords(name).join(" ");

export function withoutOnce(words: string[], remove: string[]): string[] {
  const left = [...words];
  for (const w of remove) {
    const i = left.lastIndexOf(w);
    if (i >= 0) left.splice(i, 1);
  }
  return left;
}

export function indexPlaces(lists: Record<PlaceKind, string[]>): PlaceIndex {
  const index: PlaceIndex = new Map();
  for (const kind of KINDS) {
    for (const name of lists[kind]) {
      const key = placeKey(name);
      if (key && !index.has(key)) index.set(key, { name, kind });
    }
  }
  return index;
}

const inTime = <T>(work: Promise<T>): Promise<T | null> =>
  Promise.race([work, sleep(PLACES_WAIT_MS, null, { ref: false })]).catch(() => null);

const cache = new Map<string, { index: PlaceIndex; expires: number }>();
const loading = new Map<string, Promise<PlaceIndex>>();
const failedUntil = new Map<string, number>();

export const cachedPlaces = (userId: string): PlaceIndex | null => {
  const hit = cache.get(userId);
  return hit && hit.expires > Date.now() ? hit.index : null;
};

export async function placesOf(cred: Credential, userId: string): Promise<PlaceIndex | null> {
  const cached = cachedPlaces(userId);
  if (cached) return cached;
  if ((failedUntil.get(userId) ?? 0) > Date.now()) return null;
  let load = loading.get(userId);
  if (!load) {
    load = Promise.all(KINDS.map((kind) => placeNames(cred, kind)))
      .then(([country, state, city]) => {
        const index = indexPlaces({ country: country!, state: state!, city: city! });
        if (cache.size > 100) cache.clear();
        cache.set(userId, { index, expires: Date.now() + PLACES_CACHE_MS });
        return index;
      })
      .catch((error: unknown) => {
        log({ event: "places_unavailable", user: userId, error: String(error) });
        if (failedUntil.size > 100) failedUntil.clear();
        failedUntil.set(userId, Date.now() + PLACES_RETRY_MS);
        throw error;
      })
      .finally(() => loading.delete(userId));
    loading.set(userId, load);
  }
  return inTime(load);
}

function byName(phrase: string, index: PlaceIndex): PlaceMatch | null {
  const words = placeWords(phrase);
  for (let n = words.length; n >= 1; n--) {
    for (let i = 0; i + n <= words.length; i++) {
      const place = index.get(words.slice(i, i + n).join(" "));
      if (place) return { place, words: words.slice(i, i + n) };
    }
  }
  return null;
}

const searched = new Map<string, PlaceFound[]>();

async function placeSearch(cred: Credential, phrase: string): Promise<PlaceFound[]> {
  const hit = searched.get(phrase);
  if (hit) return hit;
  const found = await searchPlaces(cred, phrase, PLACES_WAIT_MS);
  if (searched.size > 1000) searched.clear();
  searched.set(phrase, found);
  return found;
}

export async function findPlace(cred: Credential, plan: Plan, index: PlaceIndex): Promise<PlaceMatch | null> {
  if (index.size === 0) return null;
  for (const phrase of plan.places) {
    const match = byName(phrase, index);
    if (match) return match;
  }
  const phrases = [...new Set(plan.places.map(placeKey).filter(Boolean))].slice(0, 3);
  const answers = (await inTime(Promise.all(phrases.map((p) => placeSearch(cred, p).catch((): PlaceFound[] => []))))) ?? [];
  for (const [i, found] of answers.entries()) {
    for (const f of found) {
      const place = index.get(placeKey(f.name));
      if (place) return { place, words: placeWords(phrases[i]!) };
    }
  }
  return null;
}
