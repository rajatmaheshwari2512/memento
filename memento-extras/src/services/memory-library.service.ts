// What themed memories know about a person's library, read from Immich with their key each night: the timeline (month by month), the photo search (with EXIF and people), people and pairs. Only the user's own photos; a stack counts as its top photo.

import { listPeople, searchAll, timelineMonth, timelineMonths } from "../clients/immich.client.ts";
import { IDS_PER_SEARCH } from "../constants/ask.constants.ts";
import { BIG_DAY, LIMITS, MOMENT, TOGETHER } from "../constants/memories.constants.ts";
import type { AssetJson, Credential, TimelineMonth } from "../types/immich.types.ts";
import type { Candidate, LibraryItem, NamedPerson, Pair } from "../types/memories.types.ts";
import { addDays, monthOf, monthsBetween, startOfDay } from "../utils/local-date.ts";
import { shortlist } from "./memory-picks.service.ts";
import { countsByDay, type Span } from "./memory-themes.service.ts";

const HOUR = 3_600_000;

// Immich sends the timeline's times without a zone; they're UTC.
function utc(value: string): number {
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);
}

export function itemsOf(m: TimelineMonth, userId: string): LibraryItem[] {
  const items: LibraryItem[] = [];
  for (let i = 0; i < m.id.length; i++) {
    if (m.ownerId[i] !== userId) continue;
    const takenAt = utc(m.fileCreatedAt[i]!);
    const local = new Date(takenAt + (m.localOffsetHours[i] ?? 0) * HOUR);
    items.push({
      id: m.id[i]!, takenAt, day: local.toISOString().slice(0, 10), isImage: m.isImage[i] ?? true, isFavorite: m.isFavorite[i] ?? false,
      lat: m.latitude?.[i] ?? null, lon: m.longitude?.[i] ?? null, city: m.city?.[i] ?? null,
    });
  }
  return items;
}

// The past ~13 months, and the list of every month with its count.
export async function loadRecent(cred: Credential, userId: string, today: string) {
  const months = await timelineMonths(cred);
  const since = monthOf(addDays(today, -400));
  const items: LibraryItem[] = [];
  for (const { month } of months) {
    if (month >= since && month <= monthOf(today)) items.push(...itemsOf(await timelineMonth(cred, month), userId));
  }
  return { items, months };
}

// Photos per day over the whole library; only months with enough photos for a big day are read (at most LIMITS.olderMonths, newest first).
export async function loadAllCounts(
  cred: Credential, userId: string, months: Array<{ month: string; count: number }>, recent: LibraryItem[], today: string,
): Promise<Map<string, number>> {
  const counts = countsByDay(recent);
  const since = monthOf(addDays(today, -400));
  const busy = months.filter(({ month, count }) => month < since && count >= BIG_DAY.minItems)
    .sort((a, b) => b.month.localeCompare(a.month)).slice(0, LIMITS.olderMonths);
  for (const { month } of busy) {
    for (const [day, n] of countsByDay(itemsOf(await timelineMonth(cred, month), userId))) counts.set(day, n);
  }
  return counts;
}

// Named people (at most LIMITS.spotlightPeople), with their photos per month and in all. Hidden people aren't listed.
export async function loadSpotlightPeople(cred: Credential): Promise<NamedPerson[]> {
  const people = (await listPeople(cred)).filter((p) => p.name.trim() !== "").slice(0, LIMITS.spotlightPeople);
  const out: NamedPerson[] = [];
  for (const p of people) {
    const months = await timelineMonths(cred, p.id);
    const photos = months.reduce((n, m) => n + m.count, 0);
    if (photos > 0) out.push({ id: p.id, name: p.name.trim(), birthDate: p.birthDate, photos, months });
  }
  return out;
}

// Pairs of `people` and how many photos they're in together, counted on the photos of the TOGETHER.people most-photographed (at most TOGETHER.pages of 1,000 each).
// Each pair's first is the one with more photos.
export async function loadPairs(cred: Credential, userId: string, people: NamedPerson[]): Promise<Pair[]> {
  const byId = new Map(people.map((p) => [p.id, p]));
  const shared = new Map<string, Set<string>>();
  for (const person of [...people].sort((a, b) => b.photos - a.photos).slice(0, TOGETHER.people)) {
    const photos = await searchAll(cred, {
      filter: { personIds: { any: [person.id] }, visibility: { in: ["timeline"] } }, withPeople: true, orderBy: { field: "fileCreatedAt", direction: "desc" },
    }, TOGETHER.pages, (a) => toCandidate(a, userId));
    for (const c of photos) {
      const named = [...new Set(c.people.map((p) => p.id).filter((id) => byId.has(id)))].sort();
      for (const [i, x] of named.entries()) {
        for (const y of named.slice(i + 1)) shared.set(`${x}:${y}`, (shared.get(`${x}:${y}`) ?? new Set()).add(c.id));
      }
    }
  }
  return [...shared].map(([key, ids]) => {
    const [x, y] = key.split(":").map((id) => byId.get(id)!) as [NamedPerson, NamedPerson];
    return x.photos >= y.photos ? { a: x, b: y, photos: ids.size } : { a: y, b: x, photos: ids.size };
  });
}

// The ids of the best favourite and 5-star photos and videos taken before `before` (an ISO time), by their details: at most MOMENT.shortlist,
// from the newest MOMENT.pages of 1,000, none of `leaveOut`.
export async function standoutIds(cred: Credential, userId: string, before: string, leaveOut: Set<string>): Promise<string[]> {
  const found = await searchAll(cred, {
    filter: { takenAt: { lt: before }, visibility: { in: ["timeline"] }, or: [{ isFavorite: { eq: true } }, { rating: { eq: 5 } }] },
    withExif: true, withPeople: true, orderBy: { field: "fileCreatedAt", direction: "desc" },
  }, MOMENT.pages, (a) => toCandidate(a, userId));
  return shortlist(found, { avoid: new Set(), never: leaveOut }, MOMENT.shortlist);
}

type SearchedAsset = AssetJson & {
  ownerId?: string; type?: string; isFavorite?: boolean; localDateTime?: string; duration?: number | null;
  originalFileName?: string; originalMimeType?: string; duplicateId?: string | null; width?: number | null; height?: number | null;
  exifInfo?: {
    make?: string | null; model?: string | null; rating?: number | null; exifImageWidth?: number | null; exifImageHeight?: number | null;
    latitude?: number | null; longitude?: number | null; city?: string | null; state?: string | null; country?: string | null;
  };
  people?: Array<{ id: string; name?: string; isHidden?: boolean }>;
};

// Immich's photo JSON → what a memory's photos are chosen by. null for someone else's photo.
export function toCandidate(json: AssetJson, userId: string): Candidate | null {
  const a = json as SearchedAsset;
  if (a.ownerId !== userId) return null;
  const exif = a.exifInfo ?? {};
  const w = exif.exifImageWidth ?? a.width ?? null;
  const h = exif.exifImageHeight ?? a.height ?? null;
  const localDateTime = a.localDateTime ?? a.fileCreatedAt;
  return {
    id: a.id,
    isImage: a.type !== "VIDEO",
    takenAt: Date.parse(a.fileCreatedAt),
    localDateTime,
    day: localDateTime.slice(0, 10),
    isFavorite: a.isFavorite === true,
    rating: exif.rating ?? null,
    durationMs: typeof a.duration === "number" ? a.duration : null,
    fileName: a.originalFileName ?? "",
    mime: a.originalMimeType ?? null,
    hasCamera: Boolean(exif.make?.trim() || exif.model?.trim()),
    megapixels: w && h ? (w * h) / 1e6 : null,
    shape: a.width && a.height ? `${a.width}x${a.height}` : null,
    duplicateId: a.duplicateId ?? null,
    people: (a.people ?? []).map((p) => ({ id: p.id, named: (p.name ?? "").trim() !== "" })),
    hiddenPerson: (a.people ?? []).some((p) => p.isHidden === true),
    lat: exif.latitude ?? null,
    lon: exif.longitude ?? null,
    city: exif.city ?? null,
    state: exif.state ?? null,
    country: exif.country ?? null,
    stacked: false,
  };
}

// What the person's timeline shows in these months, optionally only one person's.
async function shownIn(cred: Credential, userId: string, months: string[], personId?: string): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const month of months.slice(-LIMITS.olderMonths)) {
    for (const item of itemsOf(await timelineMonth(cred, month, personId), userId)) ids.add(item.id);
  }
  return ids;
}

// The search's time range for these local days, wide enough for any time zone they were taken in.
function takenOn({ first, last }: Span, timeZone: string): { gte: string; lt: string } {
  return { gte: new Date(startOfDay(first, timeZone) - 14 * HOUR).toISOString(), lt: new Date(startOfDay(addDays(last, 1), timeZone) + 14 * HOUR).toISOString() };
}

// Every photo and video taken on these local days that the timeline shows, and the photos stacked under them.
export async function candidatesForDays(cred: Credential, userId: string, first: string, last: string, timeZone: string): Promise<Candidate[]> {
  const shown = await shownIn(cred, userId, monthsBetween(first, last));
  return searchAll(cred, {
    filter: { takenAt: takenOn({ first, last }, timeZone), visibility: { in: ["timeline"] } },
    withExif: true, withPeople: true, orderBy: { field: "fileCreatedAt", direction: "asc" },
  }, LIMITS.searchPages, (a) => {
    const c = toCandidate(a, userId);
    return c && c.day >= first && c.day <= last ? { ...c, stacked: !shown.has(a.id) } : null;
  });
}

// Every photo and video of one person that the timeline shows. With `with`, only those that person is in too; with `days`, only those taken on its local days.
export async function candidatesForPerson(
  cred: Credential, userId: string, personId: string, scope: { with?: string; days?: { spans: Span[]; timeZone: string } } = {},
): Promise<Candidate[]> {
  const { days } = scope;
  const months = days ? days.spans.flatMap((s) => monthsBetween(s.first, s.last)) : (await timelineMonths(cred, personId)).map((m) => m.month).sort();
  const shown = await shownIn(cred, userId, months, personId);
  const onDays = (c: Candidate) => !days || days.spans.some((s) => c.day >= s.first && c.day <= s.last);
  return searchAll(cred, {
    filter: {
      personIds: scope.with ? { all: [personId, scope.with] } : { any: [personId] }, visibility: { in: ["timeline"] },
      ...(days ? { or: days.spans.map((s) => ({ takenAt: takenOn(s, days.timeZone) })) } : {}),
    },
    withExif: true, withPeople: true, orderBy: { field: "fileCreatedAt", direction: "asc" },
  }, LIMITS.searchPages, (a) => {
    const c = shown.has(a.id) ? toCandidate(a, userId) : null;
    return c && onDays(c) ? c : null;
  });
}

// These photos and videos (a topic's), as far as the timeline shows them, with the ones stacked under others marked.
export async function candidatesForIds(cred: Credential, userId: string, ids: readonly string[]): Promise<Candidate[]> {
  const found: Candidate[] = [];
  for (let i = 0; i < ids.length; i += IDS_PER_SEARCH) {
    const batch = ids.slice(i, i + IDS_PER_SEARCH);
    found.push(...await searchAll(cred, {
      filter: { visibility: { in: ["timeline"] }, or: batch.map((id) => ({ id: { eq: id } })) },
      withExif: true, withPeople: true, orderBy: { field: "fileCreatedAt", direction: "asc" },
    }, LIMITS.searchPages, (a) => toCandidate(a, userId)));
  }
  const shown = await shownIn(cred, userId, [...new Set(found.map((c) => c.day.slice(0, 7)))].sort());
  return found.map((c) => ({ ...c, stacked: !shown.has(c.id) }));
}
