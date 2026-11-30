// Themed memories' pure parts: choosing photos, what's due, labels and dates, calendar helpers. Run: npm test

import assert from "node:assert/strict";
import { test } from "node:test";
import { FESTIVALS } from "../src/constants/memories.constants.ts";
import {
  animationFrames, chooseMoment, evenly, isScreenshotOrDocument, pickPerYear, pickPhotos, pickThenAndNow, thenAndNowPhotos, usable, yearsOf,
} from "../src/services/memory-picks.service.ts";
import {
  activeThreshold, bigDayThreshold, calendarPlans, chooseSpotlight, chooseTopics, duePlans, eventAround, festivalDays, festivalOn, findHome, findTrips,
  labelFor, memoryDates, momentEvents, olderEvents, overlaps, overTheYears, peoplePlans, personDays, placeName, rotationOrder, seasonEnded, thenAndNow,
  togetherPairs, togetherSlot, topicDue,
} from "../src/services/memory-themes.service.ts";
import type { Candidate, History, LibraryItem, NamedPerson, Pair, Plan } from "../src/types/memories.types.ts";
import { addDays, daysFromAnniversary, monthsBetween, startOfDay } from "../src/utils/local-date.ts";

let n = 0;
function photo(over: Partial<Candidate> = {}): Candidate {
  const takenAt = over.takenAt ?? Date.parse("2026-10-10T06:00:00Z") + n * 3_600_000;
  n++;
  const local = new Date(takenAt + 5.5 * 3_600_000).toISOString();
  return {
    id: `p${n}`, isImage: true, takenAt, localDateTime: local, day: local.slice(0, 10), isFavorite: false, rating: null, durationMs: null,
    fileName: `PXL_${n}.jpg`, mime: "image/jpeg", hasCamera: true, megapixels: 12, duplicateId: null, people: [], hiddenPerson: false,
    lat: null, lon: null, city: null, state: null, country: null, shape: "4000x3000", stacked: false, ...over,
  };
}

const none = new Set<string>();
const options = (count: number, from: Candidate[]) => ({
  count, start: Math.min(...from.map((c) => c.takenAt)), end: Math.max(...from.map((c) => c.takenAt)) + 1, avoid: none, never: none,
});

function history(over: Partial<History> = {}): History {
  return {
    keys: new Set(), madeToday: 0, lastSpotlight: null, spotlightPeople: new Map(), lastPastBigDay: null, trips: [], shown: [], lastMade: null, topics: new Map(),
    themeLast: new Map(), subjects: new Map(), lastMoment: null, ...over,
  };
}

test("screenshots and documents are told by their details, not their contents", () => {
  assert.equal(isScreenshotOrDocument(photo({ fileName: "Screenshot_20261012-101010.png", hasCamera: false, mime: "image/png" })), true);
  assert.equal(isScreenshotOrDocument(photo({ fileName: "Screen Shot 2024-01-01 at 10.00.00.png" })), true, "by name, even with camera details");
  assert.equal(isScreenshotOrDocument(photo({ fileName: "image.png", hasCamera: false, mime: "image/png", isFavorite: true })), true, "PNG with no camera");
  assert.equal(isScreenshotOrDocument(photo({ fileName: "IMG-20231012-WA0003.jpg", hasCamera: false })), true, "forward with nobody you know");
  assert.equal(isScreenshotOrDocument(photo({ fileName: "IMG-20231012-WA0004.jpg", hasCamera: false, people: [{ id: "mom", named: true }] })), false);
  assert.equal(isScreenshotOrDocument(photo({ fileName: "IMG-20231012-WA0005.jpg", hasCamera: false, isFavorite: true })), false);
  assert.equal(isScreenshotOrDocument(photo()), false);
});

test("hidden people, rejected photos, tiny images and odd-length videos are left out", () => {
  assert.equal(usable(photo({ hiddenPerson: true })), false);
  assert.equal(usable(photo({ rating: -1 })), false);
  assert.equal(usable(photo({ megapixels: 0.1 })), false);
  assert.equal(usable(photo({ isImage: false, durationMs: 1000 })), false);
  assert.equal(usable(photo({ isImage: false, durationMs: 10 * 60_000 })), false);
  assert.equal(usable(photo({ isImage: false, durationMs: 12_000 })), true);
});

test("one per burst and one per duplicate group, the best of each", () => {
  const base = Date.parse("2026-10-10T06:00:00Z");
  const burst = [0, 4, 8, 12].map((s, i) => photo({ takenAt: base + s * 1000, isFavorite: i === 2 }));
  const dupA = photo({ takenAt: base + 3_600_000, duplicateId: "d1" });
  const dupB = photo({ takenAt: base + 7_200_000, duplicateId: "d1", rating: 5 });
  const others = Array.from({ length: 8 }, (_, i) => photo({ takenAt: base + (3 + i) * 3_600_000 }));
  const all = [...burst, dupA, dupB, ...others];
  const chosen = pickPhotos(all, options(20, all));
  const ids = new Set(chosen.map((c) => c.id));
  assert.deepEqual(burst.filter((b) => ids.has(b.id)).map((b) => b.id), [burst[2]!.id], "the burst's favourite only");
  assert.ok(ids.has(dupB.id) && !ids.has(dupA.id), "the better of the duplicates");
  assert.deepEqual(chosen.map((c) => c.takenAt), [...chosen.map((c) => c.takenAt)].sort((a, b) => a - b), "oldest first");
});

test("picks spread across the event, best first in each part", () => {
  const base = Date.parse("2026-10-20T00:00:00Z");
  const day1 = Array.from({ length: 30 }, (_, i) => photo({ takenAt: base + i * 600_000, isFavorite: true, rating: 5 }));
  const later = [1, 2, 3].flatMap((d) => [0, 1, 2].map((i) => photo({ takenAt: base + d * 86_400_000 + i * 3_600_000 })));
  const all = [...day1, ...later];
  const chosen = pickPhotos(all, { ...options(8, all), start: base, end: base + 4 * 86_400_000 });
  const days = new Set(chosen.map((c) => Math.floor((c.takenAt - base) / 86_400_000)));
  assert.deepEqual([...days].sort(), [0, 1, 2, 3], "every day of the trip");
  assert.equal(chosen.length, 8);
});

test("at most a fifth videos; too few good photos makes nothing", () => {
  const base = Date.parse("2026-10-20T00:00:00Z");
  const videos = Array.from({ length: 10 }, (_, i) => photo({ takenAt: base + i * 3_600_000, isImage: false, durationMs: 20_000, isFavorite: true }));
  const photos = Array.from({ length: 10 }, (_, i) => photo({ takenAt: base + i * 3_600_000 + 1_800_000 }));
  const chosen = pickPhotos([...videos, ...photos], options(10, [...videos, ...photos]));
  assert.equal(chosen.filter((c) => !c.isImage).length, 2);
  assert.deepEqual(pickPhotos(photos.slice(0, 5), options(10, photos.slice(0, 5))), []);
});

test("recently used photos only when the rest aren't enough; creations and stacked photos never", () => {
  const base = Date.parse("2026-10-20T00:00:00Z");
  const all = Array.from({ length: 12 }, (_, i) => photo({ takenAt: base + i * 3_600_000 }));
  const used = new Set(all.slice(0, 4).map((c) => c.id));
  const never = new Set([all[5]!.id]);
  const chosen = pickPhotos(all, { ...options(12, all), avoid: used, never });
  assert.equal(chosen.length, 7);
  assert.ok(chosen.every((c) => !used.has(c.id) && !never.has(c.id)));
  const tight = pickPhotos(all.slice(0, 8), { ...options(8, all.slice(0, 8)), avoid: used, never });
  assert.ok(tight.some((c) => used.has(c.id)), "used again rather than nothing");
  assert.ok(tight.every((c) => !never.has(c.id)));
});

test("an animation's frames: the best burst, in the order taken, of one shape, from the memory's first photo on", () => {
  const at = (s: number) => Date.parse("2026-10-21T02:30:00Z") + s * 1000;
  const burst = (from: number, count: number, gap: number, over: Partial<Candidate> = {}) =>
    Array.from({ length: count }, (_, i) => photo({ takenAt: at(from + i * gap), fileName: `IMG_${from + i}.jpg`, ...over }));
  const plain = burst(0, 4, 2);
  const favourite = burst(100, 5, 1, { isFavorite: true });
  const sameSecond = [2, 0, 1].map((i) => photo({ takenAt: at(200), fileName: `BURST_${i}.jpg` }));
  const none = new Set<string>();
  assert.deepEqual(animationFrames([...plain, ...favourite], 0, none).map((c) => c.id), favourite.map((c) => c.id), "the favourite's burst");
  assert.deepEqual(animationFrames(sameSecond, 0, none).map((c) => c.fileName), ["BURST_0.jpg", "BURST_1.jpg", "BURST_2.jpg"]);
  assert.deepEqual(animationFrames(plain, 0, none).map((c) => c.id), plain.map((c) => c.id));
  assert.deepEqual(animationFrames(plain, at(3), none), [], "two left from the memory's first photo on");
  assert.equal(animationFrames(burst(300, 4, 1), at(301), none).length, 3, "three is enough");
  assert.deepEqual(animationFrames(burst(400, 4, 6), 0, none), [], "more than 5 s apart: not a burst");
  const mixed = burst(500, 4, 1);
  mixed[2] = { ...mixed[2]!, shape: "3000x4000" };
  assert.deepEqual(animationFrames(mixed, 0, none), [], "two and one and one");
  const withEx = burst(600, 6, 1);
  withEx[3] = { ...withEx[3]!, hiddenPerson: true };
  assert.deepEqual(animationFrames(withEx, 0, none), [], "someone hidden in one frame: none of it");
  const stacked = burst(700, 5, 1).map((c, i) => ({ ...c, stacked: i > 0 }));
  assert.equal(animationFrames(stacked, 0, none).length, 5, "a stacked burst: all of it");
  const long = burst(800, 30, 0.1);
  assert.deepEqual(animationFrames(long, 0, none).map((c) => c.id), evenly(long, 12).map((c) => c.id), "a long burst: 12, evenly spread");
  const creations = burst(900, 4, 1, { fileName: "memento-collage-20261021-1.jpg" });
  assert.deepEqual(animationFrames(creations, 0, none), []);
  assert.deepEqual(animationFrames(plain, 0, new Set(plain.slice(1).map((c) => c.id))), [], "never: Memento's own");
  assert.deepEqual(animationFrames(burst(1000, 4, 1, { shape: null }), 0, none), [], "shape unknown");
  assert.deepEqual(evenly([1, 2, 3, 4, 5], 3), [1, 3, 5]);
});

test("an animation never shows an edited copy or the original it was saved from; a long series gives its best 12 s", () => {
  const at = (s: number) => Date.parse("2026-10-21T02:30:00Z") + s * 1000;
  const none = new Set<string>();
  const shot = (s: number, fileName: string, over: Partial<Candidate> = {}) => photo({ takenAt: at(s), fileName, ...over });
  const [a, b, c, d] = [shot(0, "IMG_1.jpg"), shot(1, "IMG_2.jpg"), shot(2, "IMG_3.jpg"), shot(3, "IMG_4.jpg")];
  const bEdited = shot(1, "IMG_2-edited.jpg");
  assert.deepEqual(animationFrames([a, bEdited, b, c, d], 0, none).map((x) => x.fileName), ["IMG_1.jpg", "IMG_3.jpg", "IMG_4.jpg"]);
  const twice = [shot(10, "IMG_9.jpg"), shot(10, "IMG_9-edited.jpg"), shot(10, "IMG_9-ai-edit-1a2b3c4d.jpg")];
  assert.deepEqual(animationFrames(twice, 0, none), []);
  assert.deepEqual(animationFrames([shot(20, "x-ai-edit-1a2b3c4d.jpg"), shot(21, "y.jpg"), shot(22, "z.jpg")], 0, none), [], "a copy is never a frame");
  const series = Array.from({ length: 36 }, (_, i) => shot(100 + i * 3.5, `S_${String(i).padStart(2, "0")}.jpg`, { isFavorite: i === 20 }));
  const frames = animationFrames(series, 0, none);
  assert.ok(frames.length >= 3 && frames.at(-1)!.takenAt - frames[0]!.takenAt <= 12_000, `${frames.length} over ${(frames.at(-1)!.takenAt - frames[0]!.takenAt) / 1000} s`);
  assert.ok(frames.some((x) => x.isFavorite), "the stretch with the favourite");
});

test("Spotlight: photos where the person is the subject score higher", () => {
  const base = Date.parse("2020-01-01T00:00:00Z");
  const crowd = Array.from({ length: 10 }, (_, i) =>
    photo({ takenAt: base + i * 1000 * 86_400_000 / 10, people: Array.from({ length: 8 }, (_, j) => ({ id: j === 0 ? "mom" : `x${j}`, named: j === 0 })) }));
  const portraits = Array.from({ length: 10 }, (_, i) =>
    photo({ takenAt: base + i * 1000 * 86_400_000 / 10 + 3_600_000, people: [{ id: "mom", named: true }] }));
  const all = [...crowd, ...portraits];
  const chosen = pickPhotos(all, { ...options(10, all), focusPersonId: "mom" });
  assert.ok(chosen.filter((c) => c.people.length === 1).length >= 8);
});

const PUNE = { lat: 18.5204, lon: 73.8567 };
const GOA = { lat: 15.4989, lon: 73.8278 };
function item(day: string, at: { lat: number; lon: number } | null, hour = 10, id = `i${n++}`): LibraryItem {
  return { id, takenAt: Date.parse(`${day}T${String(hour).padStart(2, "0")}:00:00Z`), day, isImage: true, isFavorite: false, lat: at?.lat ?? null, lon: at?.lon ?? null, city: null };
}
function homeDays(): LibraryItem[] {
  return Array.from({ length: 12 }, (_, i) => item(`2026-09-${String(i + 1).padStart(2, "0")}`, PUNE));
}

test("home is where most days with a location were; too few and there are no trips", () => {
  const home = findHome(homeDays(), "2026-11-01");
  assert.ok(home && Math.abs(home.lat - PUNE.lat) < 0.01);
  assert.equal(findHome(homeDays().slice(0, 5), "2026-11-01"), null);
});

test("a trip: far-away days, with location-less days in between, over once back home", () => {
  const trip = [item("2026-10-20", GOA), item("2026-10-21", null), item("2026-10-22", GOA), item("2026-10-23", GOA)];
  const back = item("2026-10-24", PUNE, 20);
  const found = findTrips([...homeDays(), ...trip, back], PUNE, "2026-10-25");
  assert.equal(found.length, 1);
  assert.deepEqual([found[0]!.first, found[0]!.last, found[0]!.over], ["2026-10-20", "2026-10-23", true]);
  assert.equal(findTrips([...homeDays(), ...trip], PUNE, "2026-10-24")[0]!.over, false);
});

test("what's due: trip, then Best of last month, then a Spotlight; nothing twice", () => {
  const trip = Array.from({ length: 4 }, (_, d) => Array.from({ length: 5 }, (_, i) => item(`2026-10-2${d}`, i === 0 ? GOA : null, 8 + i))).flat();
  const october = Array.from({ length: 25 }, (_, i) => item(`2026-10-${String((i % 18) + 1).padStart(2, "0")}`, null, 12));
  const items = [...homeDays(), ...trip, ...october, item("2026-10-27", PUNE)];
  const people = [{ id: "mom", name: "Mom", birthDate: null, photos: 80 }, { id: "dad", name: "Dad", birthDate: null, photos: 20 }];
  const plans = duePlans({ today: "2026-11-01", items, people, history: history() });
  assert.deepEqual(plans.map((p) => p.key), ["trip:2026-10-20", "month:2026-10", "spotlight:mom:2026-11-01"]);
  const again = duePlans({ today: "2026-11-02", items, people, history: history({ keys: new Set(["trip:2026-10-20", "month:2026-10"]), lastSpotlight: "2026-11-01" }) });
  assert.deepEqual(again, []);
  assert.deepEqual(duePlans({ today: "2026-11-04", items, history: history() }).map((p) => p.theme), ["trip"], "the 4th: no Best of month");
});

test("a trip is made once, even as the 30-day window slides past its first day", () => {
  const HOME = { lat: 28.61, lon: 77.21 };
  const items: LibraryItem[] = [];
  const add = (day: string, at: { lat: number; lon: number }, count: number) => {
    for (let i = 0; i < count; i++) items.push({ ...item(day, at), takenAt: Date.parse(`${day}T06:00:00Z`) + i * 600_000 });
  };
  for (let d = 0; d < 300; d += 3) add(addDays("2025-10-01", d), HOME, 2);
  for (let d = 0; d < 10; d++) add(addDays("2026-09-01", d), GOA, 15);
  for (let d = 10; d < 60; d += 2) add(addDays("2026-09-01", d), HOME, 2);
  const keys = new Set<string>();
  const trips: Array<{ first: string; last: string }> = [];
  const made: string[] = [];
  for (let back = 11; back <= 45; back++) {
    const today = addDays("2026-09-01", back);
    for (const plan of duePlans({ today, items, history: history({ keys, trips, lastSpotlight: today, lastPastBigDay: today }) })) {
      if (plan.theme !== "trip") continue;
      made.push(`${today} ${plan.first}..${plan.last}`);
      keys.add(plan.key);
      trips.push({ first: plan.first, last: plan.last });
    }
  }
  assert.deepEqual(made, ["2026-09-12 2026-09-01..2026-09-10"]);
});

test("big days: a recent one, and an older one away from its anniversary", () => {
  const busy = (day: string) => Array.from({ length: 40 }, (_, i) => item(day, null, 6 + (i % 12)));
  const quiet = Array.from({ length: 60 }, (_, i) => item(`2026-0${(i % 8) + 1}-1${i % 9}`, null));
  const items = [...quiet, ...busy("2026-10-30")];
  const recentOn = (today: string) => duePlans({ today, items, history: history() }).filter((p) => p.theme === "big_day").map((p) => p.key);
  assert.deepEqual(recentOn("2026-11-01"), [], "the next day could still be part of it");
  assert.deepEqual(recentOn("2026-11-02"), ["day:2026-10-30"], "two quiet days after: it has ended");
  const counts = new Map([["2024-03-09", 45], ["2023-11-03", 60], ["2025-01-01", 10]]);
  const older = duePlans({ today: "2026-11-05", items: quiet, olderCounts: counts, history: history() });
  assert.deepEqual(older.map((p) => p.key), ["day:2024-03-09"], "3 November is too near its anniversary");
  assert.deepEqual(duePlans({ today: "2026-11-05", items: quiet, olderCounts: counts, history: history({ lastPastBigDay: "2026-11-01" }) }), []);
  assert.equal(bigDayThreshold(new Map([["a", 5]])), 30);
});

test("events: a big day and the active days next to it, through one quiet day; older big days are whole events away from those shown", () => {
  // A day out, four quiet days, then three busy days and a lighter one, as in a real library.
  const counts = new Map([
    ["2024-06-28", 350], ["2024-06-29", 4], ["2024-07-01", 1], ["2024-07-02", 2], ["2024-07-03", 55], ["2024-07-04", 530],
    ["2024-07-05", 648], ["2024-07-06", 13], ["2024-07-09", 4], ["2024-07-13", 21],
  ]);
  assert.deepEqual(eventAround("2024-07-04", counts, 12), { first: "2024-07-03", last: "2024-07-06" });
  assert.deepEqual(eventAround("2024-07-04", counts, 13), { first: "2024-07-03", last: "2024-07-05" }, "13 isn't more than 13");
  assert.deepEqual(eventAround("2024-06-28", counts, 12), { first: "2024-06-28", last: "2024-06-28" }, "four quiet days apart: its own");
  const gap = new Map([["2024-02-01", 90], ["2024-02-02", 1], ["2024-02-03", 40], ["2024-02-04", 0], ["2024-02-05", 0], ["2024-02-06", 50]]);
  assert.deepEqual(eventAround("2024-02-01", gap, 12), { first: "2024-02-01", last: "2024-02-03" }, "one quiet day joins; two end it");
  const long = new Map(Array.from({ length: 40 }, (_, i) => [addDays("2024-01-01", i), 100] as [string, number]));
  const capped = eventAround("2024-01-20", long, 12);
  assert.equal(Math.round((Date.parse(capped.last) - Date.parse(capped.first)) / 86_400_000) + 1, 14, "at most 14 days");

  assert.equal(activeThreshold(new Map([["a", 1], ["b", 2], ["c", 3], ["d", 10]])), 10);
  assert.equal(activeThreshold(new Map([["a", 1], ["b", 2]])), 5, "at least 5");
  assert.equal(activeThreshold(new Map()), 5);
  assert.equal(overlaps({ first: "2024-07-03", last: "2024-07-06" }, [{ first: "2024-07-06", last: "2024-07-06" }]), true, "its last day");
  assert.equal(overlaps({ first: "2024-07-03", last: "2024-07-06" }, [{ first: "2024-07-07", last: "2024-07-07" }]), false, "the day after: no buffer");

  const today = "2026-11-29";
  assert.deepEqual(olderEvents(counts, 87, 12, [], today), [
    { first: "2024-07-03", last: "2024-07-06" }, { first: "2024-06-28", last: "2024-06-28" },
  ], "most photos first");
  assert.deepEqual(olderEvents(counts, 87, 12, [{ first: "2024-07-05", last: "2024-07-05" }], today), [{ first: "2024-06-28", last: "2024-06-28" }],
    "a day of it was shown (an older one-day memory): the whole event is out");
  const plans = duePlans({ today, items: [], olderCounts: counts, history: history({ shown: [{ first: "2024-07-05", last: "2024-07-05" }] }) });
  assert.deepEqual(plans.map((p) => p.theme === "big_day" && [p.key, p.first, p.last]), [["day:2024-06-28", "2024-06-28", "2024-06-28"]]);
  const whole = duePlans({ today, items: [], olderCounts: counts, history: history() })[0]!;
  assert.deepEqual(whole.theme === "big_day" && [whole.key, whole.first, whole.last], ["day:2024-07-03", "2024-07-03", "2024-07-06"]);
});

test("recent big days: one memory for the whole event, once it has ended, never one shown before or on a trip", () => {
  const quiet = Array.from({ length: 60 }, (_, i) => item(`2026-0${(i % 8) + 1}-1${i % 9}`, null));
  const busy = (day: string, count = 40) => Array.from({ length: count }, (_, i) => item(day, null, 6 + (i % 12)));
  const items = [...quiet, ...busy("2026-10-20"), ...busy("2026-10-21", 8), ...busy("2026-10-22", 3), ...busy("2026-10-23")];
  const plans = (today: string, over: Partial<History> = {}) =>
    duePlans({ today, items, history: history(over) }).filter((p) => p.theme === "big_day").map((p) => p.theme === "big_day" && [p.key, p.first, p.last, p.recent]);
  assert.deepEqual(plans("2026-10-25"), [], "two days after its last: not yet");
  assert.deepEqual(plans("2026-10-26"), [["day:2026-10-20", "2026-10-20", "2026-10-23", true]], "busy, active, quiet, busy: one event");
  assert.deepEqual(plans("2026-11-05"), [["day:2026-10-20", "2026-10-20", "2026-10-23", true]], "still due later, until made");
  assert.deepEqual(plans("2026-10-26", { keys: new Set(["day:2026-10-20"]) }), []);
  assert.deepEqual(plans("2026-10-26", { shown: [{ first: "2026-10-23", last: "2026-10-23" }] }), [], "a day of it was shown");
  assert.deepEqual(plans("2026-11-10"), [], "its last busy day past BIG_DAY.recentDays: left for the older big days");
});

test("Spotlight: once a week, the person waits their turn, not near their birthday", () => {
  const people = [
    { id: "mom", name: "Mom", birthDate: "1960-11-08", photos: 300 },
    { id: "dad", name: "Dad", birthDate: null, photos: 100 },
    { id: "zoe", name: "Zoe", birthDate: null, photos: 40 },
  ];
  assert.equal(chooseSpotlight(people, history(), "2026-11-01")?.id, "dad", "Mom's birthday is in a week");
  assert.equal(chooseSpotlight(people, history(), "2026-11-20")?.id, "mom");
  assert.equal(chooseSpotlight(people, history({ lastSpotlight: "2026-11-15" }), "2026-11-20"), null);
  const had = history({ lastSpotlight: "2026-11-01", spotlightPeople: new Map([["mom", "2026-11-01"]]) });
  assert.equal(chooseSpotlight(people, had, "2026-11-20")?.id, "dad");
});

test("labels are short enough for where \"N years ago\" goes", () => {
  const goa = (city: string) => photo({ city, state: "Goa", country: "India" });
  const far = [goa("Panaji"), goa("Calangute"), goa("Margao"), goa("Panaji")];
  const trip: Plan = { theme: "trip", key: "t", first: "2023-10-20", last: "2023-10-23", farIds: new Set(far.map((p) => p.id)) };
  assert.equal(labelFor(trip, far, "2026-11-01"), "Goa trip, 2023");
  const long: Plan = { ...trip, farIds: new Set(["x"]) };
  const kochi = photo({ id: "x", city: "Thiruvananthapuram Corporation" });
  assert.equal(labelFor(long, [kochi], "2026-11-01"), "Thiruvananthapuram Corpor…");
  assert.equal(labelFor({ theme: "month", key: "m", month: "2026-10", first: "2026-10-01", last: "2026-10-31" }, [], "2026-11-01"), "Best of October");
  assert.equal(labelFor({ theme: "month", key: "m", month: "2025-12", first: "2025-12-01", last: "2025-12-31" }, [], "2026-01-01"), "Best of December 2025");
  assert.equal(labelFor({ theme: "big_day", key: "d", first: "2024-10-05", last: "2024-10-05", recent: false }, [], "2026-11-01"), "5 October 2024");
  assert.equal(labelFor({ theme: "big_day", key: "d", first: "2024-07-03", last: "2024-07-06", recent: false }, [], "2026-11-01"), "3–6 July 2024");
  assert.equal(labelFor({ theme: "big_day", key: "d", first: "2024-06-30", last: "2024-07-02", recent: false }, [], "2026-11-01"), "30 June – 2 July 2024");
  assert.equal(labelFor({ theme: "big_day", key: "d", first: "2024-07-03", last: "2024-07-06", recent: false }, [photo({ city: "Shillong" })], "2026-11-01"), "Shillong, July 2024");
  assert.equal(labelFor({ theme: "big_day", key: "d", first: "2026-10-30", last: "2026-10-30", recent: true }, [photo({ city: "Shillong" })], "2026-11-01"), "A day in Shillong");
  assert.equal(labelFor({ theme: "big_day", key: "d", first: "2026-10-28", last: "2026-10-30", recent: true }, [photo({ city: "Shillong" })], "2026-11-02"), "Days in Shillong");
  assert.equal(labelFor({ theme: "big_day", key: "d", first: "2026-10-28", last: "2026-10-30", recent: true }, [], "2026-11-02"), "Days to remember");
  const person = { id: "p", name: "Venkataramanan Subramaniam", birthDate: null, photos: 90 };
  assert.equal(labelFor({ theme: "spotlight", key: "s", person }, [], "2026-11-01"), "Spotlight: Venkataramanan");
  assert.equal(labelFor({ theme: "spotlight", key: "s", person: { ...person, name: "Mom" } }, [], "2026-11-01"), "Spotlight: Mom");
  for (const label of ["Goa trip, 2023", "Best of December 2025"]) assert.ok(label.length <= 26);
  assert.equal(placeName([photo({ city: "A" }), photo({ city: "B" })]), null);
});

test("dates: Immich's convention, and 'N years ago' tells the first photo's true age", () => {
  const trip = memoryDates("2023-12-20", "2026-11-01", 3);
  assert.deepEqual(trip, { memoryAt: "2023-12-20T00:00:00.000Z", showAt: "2026-11-01T00:00:00.000Z", hideAt: "2026-11-03T23:59:59.999Z", year: 2023 });
  assert.equal(2026 - trip.year, 3, "2 years 11 months: \"3 years ago\"");
  assert.equal(memoryDates("2025-12-01", "2026-01-01", 3).year, 2026, "last month: \"0 years ago\", not \"1 year ago\"");
  assert.equal(memoryDates("2026-11-01", "2026-11-01", 2).hideAt, "2026-11-02T23:59:59.999Z");
});

test("calendar helpers: local midnight and anniversaries", () => {
  assert.equal(new Date(startOfDay("2026-11-01", "Asia/Kolkata")).toISOString(), "2026-10-31T18:30:00.000Z");
  assert.equal(new Date(startOfDay("2026-03-29", "Europe/London")).toISOString(), "2026-03-29T00:00:00.000Z");
  assert.equal(new Date(startOfDay("2026-03-30", "Europe/London")).toISOString(), "2026-03-29T23:00:00.000Z");
  assert.equal(daysFromAnniversary("2023-11-03", "2026-11-05"), 2);
  assert.equal(daysFromAnniversary("2024-12-30", "2026-01-02"), 3);
  assert.equal(daysFromAnniversary("2024-02-29", "2026-02-28"), 0);
  assert.deepEqual(monthsBetween("2025-11-30", "2026-02-01"), ["2025-11", "2025-12", "2026-01", "2026-02"]);
});

test("topics: due when nothing was made for a day; enough photos; the group shown longest ago first", () => {
  const counts = new Map([["food", 100], ["cats", 50], ["dogs", 30], ["sunsets", 10]]);
  assert.equal(topicDue(history(), "2026-11-29"), true);
  assert.equal(topicDue(history({ lastMade: "2026-11-28" }), "2026-11-29"), false, "something made yesterday");
  assert.equal(topicDue(history({ lastMade: "2026-11-27" }), "2026-11-29"), true);
  assert.deepEqual(chooseTopics(counts, history(), "2026-11-29").map((t) => t.id), ["food", "cats", "dogs"], "sunsets: too few photos");

  const foodShown = history({ topics: new Map([["food", { last: "2026-11-24", tried: "2026-11-24", made: 1 }]]) });
  assert.deepEqual(chooseTopics(counts, foodShown, "2026-11-29").map((t) => t.id), ["cats", "dogs"], "food's group rests 10 days");
  assert.deepEqual(chooseTopics(counts, foodShown, "2026-12-05").map((t) => t.id), ["cats", "dogs"], "and the topic itself 30");
  const catsShown = history({ topics: new Map([["cats", { last: "2026-11-01", tried: "2026-11-01", made: 1 }]]) });
  assert.deepEqual(chooseTopics(counts, catsShown, "2026-11-29").map((t) => t.id), ["food", "dogs"], "a group never shown comes first");

  const catsSkipped = history({ topics: new Map([["cats", { last: null, tried: "2026-11-25", made: 0 }]]) });
  assert.deepEqual(chooseTopics(counts, catsSkipped, "2026-11-29").map((t) => t.id), ["food", "dogs"], "a topic skipped for too few good photos rests; its group doesn't");
});

test("what's due: a topic after everything else, only with the topic counts (more themes on)", () => {
  const counts = new Map([["food", 100]]);
  assert.deepEqual(duePlans({ today: "2026-11-29", items: [], history: history() }), []);
  const plans = duePlans({ today: "2026-11-29", items: [], topicCounts: counts, history: history() });
  assert.deepEqual(plans.map((p) => p.key), ["topic:food:2026-11-29"]);
  assert.deepEqual(duePlans({ today: "2026-11-29", items: [], topicCounts: counts, history: history({ lastMade: "2026-11-29" }) }), [], "made today");
});

test("a topic's titles take turns", () => {
  const food = { theme: "topic", key: "topic:food:2026-11-29", topic: { id: "food", group: "food", tags: ["Food"], titles: ["What's on the menu?", "Let's eat"] }, turn: 0 } as const;
  assert.equal(labelFor({ ...food, turn: 0 }, [], "2026-11-29"), "What's on the menu?");
  assert.equal(labelFor({ ...food, turn: 1 }, [], "2026-11-29"), "Let's eat");
  assert.equal(labelFor({ ...food, turn: 2 }, [], "2026-11-29"), "What's on the menu?");
});

// --- People and calendar memories ---

function named(id: string, months: Array<[string, number]>, over: Partial<NamedPerson> = {}): NamedPerson {
  return {
    id, name: id[0]!.toUpperCase() + id.slice(1), birthDate: null, photos: months.reduce((n, [, c]) => n + c, 0),
    months: months.map(([month, count]) => ({ month, count })), ...over,
  };
}

test("person over the years: this month in 3 earlier years and 8 photos; rested 120 days; not near their birthday or their Spotlight", () => {
  const didi = named("didi", [["2021-12", 3], ["2023-12", 3], ["2024-12", 2], ["2026-11", 40]]);
  const two = named("two", [["2023-12", 10], ["2024-12", 10], ["2026-12", 10]]);
  const few = named("few", [["2021-12", 2], ["2022-12", 2], ["2023-12", 2]]);
  const ids = (people: NamedPerson[], over: Partial<History> = {}, today = "2026-12-05") => overTheYears(people, history(over), today).map((p) => p.id);
  assert.deepEqual(ids([didi, two, few]), ["didi"], "two: only 2 earlier years (this year's doesn't count); few: 6 photos");
  assert.deepEqual(ids([didi], {}, "2026-11-05"), [], "November: not her month");
  assert.deepEqual(ids([didi], { subjects: new Map([["over_the_years:didi", "2026-08-10"]]) }), [], "had one 117 days ago");
  assert.deepEqual(ids([didi], { subjects: new Map([["over_the_years:didi", "2026-08-07"]]) }), ["didi"], "120 days ago");
  assert.deepEqual(ids([didi], { spotlightPeople: new Map([["didi", "2026-11-10"]]) }), [], "a Spotlight 25 days ago");
  assert.deepEqual(ids([didi], { spotlightPeople: new Map([["didi", "2026-11-05"]]) }), ["didi"], "a Spotlight 30 days ago");
  assert.deepEqual(ids([{ ...didi, birthDate: "1990-12-12" }]), [], "her birthday in 7 days");
  assert.deepEqual(ids([{ ...didi, birthDate: "1990-11-28" }]), [], "her birthday 7 days ago");
  assert.deepEqual(ids([{ ...didi, birthDate: "1990-12-13" }]), ["didi"], "8 days before");
  const more = named("more", [["2020-12", 5], ["2021-12", 5], ["2022-12", 5]]);
  assert.deepEqual(ids([didi, more]), ["more", "didi"], "the most photos that month first");
  assert.deepEqual(ids([didi, more], { subjects: new Map([["over_the_years:more", "2025-01-01"]]) }), ["didi", "more"], "never had one first");
});

test("then and now: earliest and latest years 5 apart; each person once a year", () => {
  const mom = named("mom", [["2018-03", 10], ["2026-10", 10]]);
  const dad = named("dad", [["2022-01", 50], ["2026-10", 10]]);
  assert.deepEqual(thenAndNow([mom, dad], history(), "2026-11-30").map((p) => p.id), ["mom"], "dad: 4 years apart");
  const had = history({ subjects: new Map([["then_and_now:mom", "2025-12-01"]]) });
  assert.deepEqual(thenAndNow([mom], had, "2026-11-30"), [], "364 days ago");
  assert.deepEqual(thenAndNow([mom], had, "2026-12-01").map((p) => p.id), ["mom"]);
});

test("together: pairs in 20 photos together, each pair at most every 60 days", () => {
  const [mom, dad, didi] = [named("mom", [["2024-01", 90]]), named("dad", [["2024-01", 60]]), named("didi", [["2024-01", 40]])];
  const pairs: Pair[] = [{ a: mom, b: dad, photos: 30 }, { a: mom, b: didi, photos: 19 }, { a: dad, b: didi, photos: 25 }];
  const keys = (over: Partial<History> = {}, today = "2026-11-30") => togetherPairs(pairs, history(over), today).map((p) => `${p.a.id}+${p.b.id}`);
  assert.deepEqual(keys(), ["mom+dad", "dad+didi"], "mom and didi: 19 together; the most together first");
  assert.deepEqual(keys({ subjects: new Map([["together:dad:mom", "2026-10-02"]]) }), ["dad+didi"], "mom and dad 59 days ago (their ids in order)");
  assert.deepEqual(keys({ subjects: new Map([["together:dad:mom", "2026-10-01"]]) }), ["dad+didi", "mom+dad"], "60 days: the pair never shown first");
});

test("revisit the moment: at most once a week; each people theme offers at most 2", () => {
  const people = ["a", "b", "c"].map((id) => named(id, [["2015-12", 5], ["2016-12", 5], ["2017-12", 5], ["2026-01", 5]]));
  const plans = peoplePlans(people, [], history(), "2026-12-05");
  assert.deepEqual(plans.over_the_years.map((p) => p.key), ["over_the_years:a:2026-12-05", "over_the_years:b:2026-12-05"]);
  assert.deepEqual(plans.then_and_now.map((p) => p.key), ["then_and_now:a:2026-12-05", "then_and_now:b:2026-12-05"]);
  assert.deepEqual(plans.moment.map((p) => p.key), ["moment:2026-12-05"]);
  assert.deepEqual(peoplePlans([], [], history({ lastMoment: "2026-11-29" }), "2026-12-05").moment, [], "6 days ago");
  assert.equal(peoplePlans([], [], history({ lastMoment: "2026-11-28" }), "2026-12-05").moment.length, 1);
});

test("the rotation: the kind made longest ago first, topics as one kind; only when due", () => {
  assert.deepEqual(rotationOrder(history()), ["topic", "over_the_years", "together", "then_and_now", "moment"], "none made: in order");
  const made = history({ themeLast: new Map([["topic", "2026-11-20"], ["over_the_years", "2026-11-26"], ["moment", "2026-11-10"], ["month", "2026-11-01"]]) });
  assert.deepEqual(rotationOrder(made), ["together", "then_and_now", "moment", "topic", "over_the_years"]);

  const people = [named("mom", [["2015-12", 5], ["2016-12", 5], ["2017-12", 5], ["2026-01", 5]])];
  const today = "2026-12-05";
  const due = (over: Partial<History>) => duePlans({ today, items: [], topicCounts: new Map([["food", 100]]), more: { months: [], people }, history: history(over) });
  assert.deepEqual(due({ themeLast: new Map([["topic", "2026-12-01"]]), lastMade: "2026-12-01" }).map((p) => p.theme),
    ["over_the_years", "then_and_now", "moment", "topic"], "a topic was the last: the people themes first");
  assert.deepEqual(due({ themeLast: new Map([["topic", "2026-11-01"], ["over_the_years", "2026-12-01"]]), lastMade: "2026-12-01" }).map((p) => p.theme),
    ["then_and_now", "moment", "topic", "over_the_years"]);
  assert.deepEqual(due({ lastMade: "2026-12-04" }), [], "something made yesterday");
  assert.deepEqual(duePlans({ today, items: [], more: { months: [] }, history: history() }), [], "no people read: none of theirs");
});

test("seasons: made on the 1st–3rd after one ends; winter spans the year end and takes its January's year", () => {
  assert.deepEqual(seasonEnded("2026-03-01"), { name: "Winter 2026", first: "2025-12-01", last: "2026-02-28" });
  assert.deepEqual(seasonEnded("2024-03-03"), { name: "Winter 2024", first: "2023-12-01", last: "2024-02-29" });
  assert.deepEqual(seasonEnded("2026-06-02"), { name: "Summer 2026", first: "2026-03-01", last: "2026-05-31" });
  assert.deepEqual(seasonEnded("2025-10-01"), { name: "Monsoon 2025", first: "2025-06-01", last: "2025-09-30" });
  assert.deepEqual(seasonEnded("2026-12-03"), { name: "Autumn 2026", first: "2026-10-01", last: "2026-11-30" });
  assert.equal(seasonEnded("2026-12-04"), null, "the 4th");
  assert.equal(seasonEnded("2026-11-01"), null, "October isn't a season's end");
  assert.equal(seasonEnded("2026-01-01"), null, "winter hasn't ended");

  const autumn = Array.from({ length: 30 }, (_, i) => item(addDays("2026-10-01", i * 2), null));
  const plans = (items: LibraryItem[], over: Partial<History> = {}) => calendarPlans(items, [], history(over), "2026-12-01").filter((p) => p.theme === "season");
  assert.deepEqual(plans(autumn).map((p) => p.key), ["season:2026-10-01"]);
  assert.deepEqual(plans(autumn.slice(1)), [], "29 photos");
  assert.deepEqual(plans(autumn, { keys: new Set(["season:2026-10-01"]) }), [], "made already");
});

test("the year in review: once, on 26–31 December", () => {
  const year = (today: string, over: Partial<History> = {}) => calendarPlans([], [], history(over), today).filter((p) => p.theme === "year_review").map((p) => p.key);
  assert.deepEqual(year("2026-12-25"), []);
  assert.deepEqual(year("2026-12-26"), ["year:2026"]);
  assert.deepEqual(year("2026-12-31"), ["year:2026"]);
  assert.deepEqual(year("2027-01-01"), []);
  assert.deepEqual(year("2026-12-28", { keys: new Set(["year:2026"]) }), [], "made already");
  const plan = calendarPlans([], [], history(), "2026-12-26")[0]!;
  assert.deepEqual(plan.theme === "year_review" && [plan.first, plan.last], ["2026-01-01", "2026-12-31"]);
});

test("festivals: Diwali and Holi on their day each year, from 2000 to 2035; photos in at least 2 earlier years", () => {
  for (const f of FESTIVALS) {
    for (let y = 2000; y <= 2035; y++) assert.ok(f.dates[y]?.startsWith(`${y}-`), `${f.id} ${y}`);
  }
  assert.equal(festivalOn("2026-11-08")?.id, "diwali");
  assert.equal(festivalOn("2024-10-31")?.id, "diwali");
  assert.equal(festivalOn("2026-03-04")?.id, "holi");
  assert.equal(festivalOn("2026-11-09"), undefined);

  const diwali = FESTIVALS.find((f) => f.id === "diwali")!;
  const months = [{ month: "2023-11", count: 40 }, { month: "2024-10", count: 9 }, { month: "2024-11", count: 0 }, { month: "2026-11", count: 99 }];
  assert.deepEqual(festivalDays(diwali, "2026-11-08", months), [
    { first: "2023-11-12", last: "2023-11-13" }, { first: "2024-10-31", last: "2024-11-01" },
  ], "earlier years with photos that month; never this year's");
  const due = (m: typeof months) => calendarPlans([], m, history(), "2026-11-08").map((p) => p.key);
  assert.deepEqual(due(months), ["festival:diwali:2026"]);
  assert.deepEqual(due(months.slice(1)), [], "one earlier year");
  assert.deepEqual(calendarPlans([], months, history({ keys: new Set(["festival:diwali:2026"]) }), "2026-11-08"), [], "made already");
});

test("a festival's photos: about the same from each year, caption mentions first; at least 2 years", () => {
  const year = (y: number, count: number, over: Partial<Candidate> = {}) =>
    Array.from({ length: count }, (_, i) => photo({ takenAt: Date.parse(`${y}-11-12T10:00:00Z`) + i * 1_800_000, ...over }));
  const all = [...year(2021, 10), ...year(2022, 10), ...year(2023, 3)];
  const chosen = pickPerYear(all, 4, { avoid: none, never: none });
  assert.deepEqual([2021, 2022, 2023].map((y) => chosen.filter((c) => c.day.startsWith(`${y}`)).length), [4, 4, 3]);
  assert.equal(yearsOf(chosen), 3);
  const lamps = year(2024, 6);
  const plain = year(2024, 6, { isFavorite: true }).map((c) => ({ ...c, takenAt: c.takenAt + 600_000 }));
  const preferred = pickPerYear([...lamps, ...plain], 6, { avoid: none, never: none, prefer: new Set(lamps.map((c) => c.id)) });
  assert.deepEqual(preferred.map((c) => c.id).sort(), lamps.map((c) => c.id).sort(), "the photos whose captions mention it, over favourites");
  assert.deepEqual(pickPerYear(year(2021, 5), 4, { avoid: none, never: none }), [], "fewer than 6 in all");
});

test("then and now's photos: the person clearly in them", () => {
  const mom = { id: "mom", named: true };
  const at = (day: string, people: Candidate["people"]) => photo({ takenAt: Date.parse(`${day}T06:00:00Z`), people });
  const early = [at("2015-01-01", [mom]), at("2015-02-01", [mom, { id: "dad", named: true }]), at("2015-03-01", [mom, { id: "x", named: false }])];
  const crowd = at("2015-04-01", [mom, { id: "dad", named: true }, { id: "didi", named: true }]);
  const middle = at("2018-01-01", [mom]);
  const late = [at("2026-01-01", [mom]), at("2026-02-01", [mom])];
  const ids = thenAndNowPhotos([...early, crowd, middle, ...late, at("2026-03-01", [])], "mom").map((c) => c.id);
  assert.deepEqual(ids, [...early, middle, ...late].map((c) => c.id), "at most 2 named people, and her in it");
});

test("then and now: the earliest and latest years with at least 3 good moments, not a nearly empty first year", () => {
  const mom = { id: "mom", named: true };
  const year = (y: number, count: number) =>
    Array.from({ length: count }, (_, i) => photo({ takenAt: Date.parse(`${y}-0${1 + (i % 9)}-1${i % 9}T06:00:00Z`), people: [mom] }));
  const options = { avoid: new Set<string>(), never: new Set<string>(), quality: new Map() };
  const sparse = [...year(2003, 2), ...year(2004, 1), ...year(2005, 5), ...year(2009, 6), ...year(2026, 8)];
  const picked = pickThenAndNow(sparse, options);
  assert.deepEqual([...new Set(picked.map((c) => c.day.slice(0, 4)))], ["2005", "2026"], "2003 and 2004 have too few");
  assert.equal(picked.length, 8, "4 from each");
  assert.deepEqual(pickThenAndNow([...year(2003, 2), ...year(2022, 5), ...year(2026, 8)], options), [], "the good years are 4 apart");
  assert.deepEqual(pickThenAndNow([...year(2015, 8)], options), [], "one good year");
  const clips = year(2006, 3).map((c, i) => (i < 2 ? { ...c, isImage: false, durationMs: 5000 } : c));
  const withClips = pickThenAndNow([...clips, ...year(2009, 6), ...year(2026, 8)], options);
  assert.deepEqual([...new Set(withClips.map((c) => c.day.slice(0, 4)))], ["2009", "2026"], "2006 gives 1 photo once its clips are left out");
});

test("revisit the moment: one favourite or 5-star, both first, then the sharpest; never one used", () => {
  const sharp = (s: number) => ({ sharpness: s, brightness: 128, p2: 20, p98: 230 });
  const fav = photo({ isFavorite: true });
  const favFive = photo({ isFavorite: true, rating: 5 });
  const five = photo({ rating: 5 });
  const plain = photo();
  const quality = new Map([[fav.id, sharp(400)], [favFive.id, sharp(50)], [five.id, sharp(450)]]);
  assert.deepEqual(chooseMoment([plain, fav, five, favFive], { never: none, quality }).map((c) => c.id), [favFive.id], "both first");
  assert.deepEqual(chooseMoment([plain, fav, five], { never: none, quality }).map((c) => c.id), [five.id], "then the sharpest");
  assert.deepEqual(chooseMoment([plain, fav, five], { never: new Set([five.id]), quality }).map((c) => c.id), [fav.id]);
  assert.deepEqual(chooseMoment([plain], { never: none, quality }).map((c) => c.id), [plain.id], "no standout: the best of the rest");
  assert.deepEqual(chooseMoment([photo({ isFavorite: true, fileName: "Screenshot_1.png" })], { never: none }), [], "a screenshot never");
});

test("people and calendar labels fit where \"N years ago\" goes", () => {
  const didi = named("didi", []);
  const long = { ...didi, name: "Venkataramanan Subramaniam" };
  const label = (plan: Plan) => labelFor(plan, [], "2026-12-05");
  assert.equal(label({ theme: "over_the_years", key: "o", person: didi, month: "2026-12" }), "Didi in December");
  assert.equal(label({ theme: "over_the_years", key: "o", person: long, month: "2026-12" }), "Venkataramanan in December");
  assert.equal(label({ theme: "then_and_now", key: "t", person: { ...didi, name: "Mom" } }), "Mom, then and now");
  assert.equal(label({ theme: "then_and_now", key: "t", person: { ...long, name: "Rajeshwari Iyer" } }), "Rajeshwari, then and now");
  const pair = { a: { ...didi, name: "Mom Sharma" }, b: { ...didi, name: "Dad" }, photos: 30 };
  assert.equal(label({ theme: "together", key: "g", pair }), "Mom & Dad");
  assert.equal(label({ theme: "together", key: "g", pair: { ...pair, a: long, b: { ...long, name: "Bhagyalakshmi Ramaswamy" } } }), "Venkataramanan & Bhagyala…");
  assert.equal(label({ theme: "moment", key: "m" }), "Revisit the moment");
  assert.equal(label({ theme: "season", key: "s", name: "Monsoon 2025", first: "2025-06-01", last: "2025-09-30" }), "Monsoon 2025");
  assert.equal(label({ theme: "year_review", key: "y", year: "2026", first: "2026-01-01", last: "2026-12-31" }), "2026 in review");
  for (const festival of FESTIVALS) assert.ok(label({ theme: "festival", key: "f", festival, days: [] }).length <= 26);
  assert.equal(label({ theme: "festival", key: "f", festival: FESTIVALS[1]!, days: [] }), "Colours of Holi");
});

test("revisit the moment with no favourite left: the best of an older big day's event, at least a year old, never one shown; at most 3 tried", () => {
  const counts = new Map([
    ["2025-12-01", 60], ["2024-05-01", 90], ["2023-02-10", 40], ["2022-08-08", 50], ["2021-03-03", 45], ["2020-06-06", 70],
  ]);
  const events = (over: Partial<History> = {}) => momentEvents(counts, [], history(over), "2026-12-05").map((e) => e.first);
  assert.deepEqual(events(), ["2024-05-01", "2020-06-06", "2022-08-08"], "the most photos first; December 2025 is under a year old");
  assert.deepEqual(events({ shown: [{ first: "2020-06-06", last: "2020-06-06" }] }), ["2024-05-01", "2022-08-08", "2021-03-03"], "never one shown");

  const mom = { id: "mom", named: true };
  const crowd = photo({ people: [mom, { id: "a", named: true }] });
  const empty = photo();
  assert.deepEqual(chooseMoment([empty, crowd], { never: none }).map((c) => c.id), [crowd.id], "no standout: the best by score");
  const fav = photo({ isFavorite: true });
  assert.deepEqual(chooseMoment([crowd, fav], { never: none }).map((c) => c.id), [fav.id], "a favourite still first");
});

test("lazy pairs: together's plans go where the rotation reaches together", () => {
  const plan = (theme: "topic" | "over_the_years" | "then_and_now" | "moment" | "month") => ({ theme, key: theme }) as unknown as Plan;
  const plans = [plan("month"), plan("over_the_years"), plan("then_and_now"), plan("moment")];
  assert.equal(togetherSlot(plans, history()), 2, "never made: after over the years");
  assert.equal(togetherSlot(plans, history({ themeLast: new Map([["over_the_years", "2026-11-01"], ["together", "2026-10-01"]]) })), 1, "together made longest ago: first");
  assert.equal(togetherSlot([plan("month")], history()), 1, "nothing after it: at the end");
});

test("a person's days: this month in each earlier year (over the years), the first 5 and last 3 years (then and now)", () => {
  const didi = named("didi", [["2019-12", 2], ["2021-12", 3], ["2024-05", 4], ["2026-12", 5]]);
  assert.deepEqual(personDays({ theme: "over_the_years", key: "o", person: didi, month: "2026-12" }), [
    { first: "2019-12-01", last: "2019-12-31" }, { first: "2021-12-01", last: "2021-12-31" },
  ]);
  assert.deepEqual(personDays({ theme: "then_and_now", key: "t", person: didi }), [
    { first: "2019-01-01", last: "2019-12-31" }, { first: "2021-01-01", last: "2021-12-31" },
    { first: "2024-01-01", last: "2024-12-31" }, { first: "2026-01-01", last: "2026-12-31" },
  ]);
  const long = named("long", Array.from({ length: 12 }, (_, i) => [`${2010 + i}-06`, 5] as [string, number]));
  assert.deepEqual(personDays({ theme: "then_and_now", key: "t", person: long }).map((s) => s.first.slice(0, 4)),
    ["2010", "2011", "2012", "2013", "2014", "2019", "2020", "2021"]);
});
