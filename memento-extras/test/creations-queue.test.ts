// The creations queue's rules against a database of its own: weekly pick, night hours, a creation's date.
// Run: npm test

import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { KINDS_FOR, THEME_RANK } from "../src/constants/creations.constants.ts";
import type { Candidate, Theme } from "../src/types/memories.types.ts";

const dataDir = mkdtempSync(join(tmpdir(), "creations-queue-test-"));
Object.assign(process.env, {
  GEMINI_API_KEY: "unused", DATA_DIR: dataDir, MEMENTO_SECRET: randomBytes(32).toString("base64"),
  LIMITS_TIMEZONE: "Asia/Kolkata", RENDER_QUIET_HOURS: "22:00-06:30",
});
const { itemsFor, proposalFor, proposeCreations, queueWeekly, stampFor } = await import("../src/services/creations.service.ts");
const { fitsBeforeQuiet, inQuietHours, markRunDone, rendersMayStart, today } = await import("../src/services/schedule.service.ts");
const { history, insertPending, insertSkipped, markCreated, setCreationsChoice } = await import("../src/services/repositories/memories.repository.ts");
const { database, closeDatabase } = await import("../src/db/database.ts");

after(() => {
  closeDatabase();
  rmSync(dataDir, { recursive: true, force: true });
});

let n = 0;
function photo(over: Partial<Candidate> = {}): Candidate {
  const takenAt = Date.parse("2026-10-20T03:30:00Z") + n++ * 3_600_000;
  const local = new Date(takenAt + 5.5 * 3_600_000).toISOString();
  return {
    id: randomUUID(), isImage: true, takenAt, localDateTime: local, day: local.slice(0, 10), isFavorite: false, rating: null, durationMs: null,
    fileName: "PXL.jpg", mime: "image/jpeg", hasCamera: true, megapixels: 12, duplicateId: null, people: [], hiddenPerson: false,
    lat: null, lon: null, city: null, state: null, country: null, shape: "4000x3000", stacked: false, ...over,
  };
}

const memory_ = (userId: string, theme: Theme = "trip") => memory(userId, `${theme}:${randomUUID()}`, "2026-11-05", theme);

function memory(userId: string, key: string, madeOn: string, theme: Theme = "trip", score = 2): number {
  const id = insertPending({
    userId, theme, key, label: "x", personId: null, firstDay: madeOn, lastDay: madeOn, score, memoryAt: "2026-10-20T00:00:00.000Z",
    showAt: "x", hideAt: "x", madeOn, assetIds: [],
  });
  markCreated(id, randomUUID());
  return id;
}

const states = (userId: string) =>
  (database().prepare("SELECT state FROM creation_jobs WHERE user_id = ? ORDER BY id").all(userId) as Array<{ state: string }>).map((r) => r.state);

test("the night captions' hours, across midnight; a job starts only if it ends before them", () => {
  assert.equal(inQuietHours(new Date("2026-11-21T17:00:00Z")), true, "22:30 in India");
  assert.equal(inQuietHours(new Date("2026-11-21T00:30:00Z")), true, "06:00");
  assert.equal(inQuietHours(new Date("2026-11-21T01:30:00Z")), false, "07:00");
  assert.equal(inQuietHours(new Date("2026-11-21T12:00:00Z")), false, "17:30");
  const at2130 = new Date("2026-11-21T16:00:00Z");
  assert.equal(fitsBeforeQuiet(26 * 60_000, at2130), true);
  assert.equal(fitsBeforeQuiet(31 * 60_000, at2130), false);
  assert.equal(fitsBeforeQuiet(60_000, new Date("2026-11-21T17:00:00Z")), false, "inside them");
});

test("renders wait from the end of the captions' hours until the day's memories run is over", () => {
  const at = (hhmm: string) => new Date(`${today()}T${hhmm}:00+05:30`);
  assert.equal(rendersMayStart(at("06:45")), false, "after the captions, before the 07:05 run");
  assert.equal(rendersMayStart(at("10:00")), false, "the day's run hasn't happened yet");
  markRunDone(today());
  assert.equal(rendersMayStart(at("10:00")), true);
  assert.equal(rendersMayStart(at("23:00")), false, "the captions' hours");
});

test("a creation's date: seconds before the first photo, in its own time zone, at the first place known", () => {
  const first = photo({ localDateTime: "2026-10-20T09:00:00.000Z", takenAt: Date.parse("2026-10-20T03:30:00Z") });
  const placed = photo({ lat: 15.5, lon: 73.8 });
  assert.deepEqual(stampFor([first, placed], 1), { local: "2026-10-20T08:59:59", offset: "+05:30", utc: "2026-10-20T03:29:59.000Z", gps: { lat: 15.5, lon: 73.8 } });
  assert.equal(stampFor([first], 2).local, "2026-10-20T08:59:58", "a collage before the recap");
  const brazil = photo({ localDateTime: "2026-10-20T09:00:00.000Z", takenAt: Date.parse("2026-10-20T12:00:00Z") });
  assert.equal(stampFor([brazil], 1).offset, "-03:00");
});

test("what each kind uses: a collage 2–6 photos, a recap 8–20 photos and up to 4 videos, in time order", () => {
  const photos = Array.from({ length: 24 }, () => photo());
  const videos = Array.from({ length: 6 }, () => photo({ isImage: false, durationMs: 9000, megapixels: 2.1 }));
  const memory = (chosen: Candidate[]) => ({ chosen, quality: new Map() });
  assert.equal(itemsFor("collage", memory(photos)).length, 6);
  assert.equal(itemsFor("collage", memory(photos.slice(0, 5))).length, 4);
  assert.deepEqual(itemsFor("collage", memory(photos.slice(0, 1))), []);
  const recap = itemsFor("recap", memory([...photos, ...videos]));
  assert.deepEqual([recap.filter((c) => c.isImage).length, recap.filter((c) => !c.isImage).length], [20, 4]);
  assert.deepEqual(recap.map((c) => c.takenAt), recap.map((c) => c.takenAt).toSorted((a, b) => a - b));
  assert.deepEqual(itemsFor("recap", memory([...photos.slice(0, 7), ...videos])), [], "fewer than 8 photos");
  const eightK = photo({ isImage: false, durationMs: 9000, megapixels: 33 });
  assert.ok(!itemsFor("recap", memory([...photos, eightK])).includes(eightK), "bigger than 4K");
});

test("a recap's music moods: by its memory's theme; nostalgic once even its newest photo is over a year old; only recaps", () => {
  const now = Date.parse("2026-11-22T12:00:00Z");
  const day = 86_400_000;
  const taken = (daysAgo: number) => Array.from({ length: 10 }, (_, i) => photo({ takenAt: now - daysAgo * day - i * 60_000 }));
  const moods = (theme: Theme, chosen: Candidate[]) => proposalFor("recap", { chosen, quality: new Map() }, theme, now)!.moods;
  assert.deepEqual(moods("trip", taken(10)), ["adventure", "upbeat"]);
  assert.deepEqual(moods("big_day", taken(10)), ["festive", "indian-festive"]);
  assert.deepEqual(moods("month", taken(30)), ["upbeat", "calm"]);
  assert.deepEqual(moods("spotlight", taken(10)), ["calm", "indian-calm"]);
  for (const theme of ["trip", "big_day", "spotlight"] as const) assert.deepEqual(moods(theme, taken(400)), ["nostalgic"], theme);
  assert.deepEqual(moods("spotlight", [...taken(800), ...taken(30)]), ["calm", "indian-calm"], "a Spotlight with recent photos too");
  assert.deepEqual(moods("big_day", taken(364)), ["festive", "indian-festive"], "not quite a year");
  assert.equal("moods" in proposalFor("collage", { chosen: taken(10), quality: new Map() }, "trip", now)!, false, "only a recap has music");
});

test("an animation: the event's best burst from the memory's first photo on, dated at the burst", () => {
  const user = randomUUID();
  setCreationsChoice(user, true);
  const chosen = Array.from({ length: 6 }, () => photo());
  const start = chosen[2]!.takenAt + 60_000;
  const frames = Array.from({ length: 5 }, (_, i) => photo({ takenAt: start + i * 1000, lat: 15.5, lon: 73.8, stacked: i > 0, localDateTime: new Date(start + i * 1000 + 5.5 * 3_600_000).toISOString() }));
  const early = Array.from({ length: 4 }, (_, i) => photo({ takenAt: chosen[0]!.takenAt - 60_000 + i * 1000, isFavorite: true }));
  const memory = { chosen, quality: new Map(), library: [...chosen, ...frames, ...early], never: new Set<string>() };
  assert.deepEqual(itemsFor("animation", memory).map((c) => c.id), frames.map((c) => c.id), "not the favourite burst before the first photo");
  assert.deepEqual(itemsFor("animation", { ...memory, library: chosen }), [], "no burst");
  const m = memory_(user);
  proposeCreations(user, m, "trip", memory, 0, "2026-11-08");
  const row = database().prepare("SELECT kind, inputs FROM creation_jobs WHERE themed_memory_id = ? AND kind = 'animation'").get(m) as { inputs: string };
  const inputs = JSON.parse(row.inputs);
  assert.deepEqual(inputs.items.map((i: any) => i.id), frames.map((c) => c.id));
  assert.equal(inputs.stamp.utc, new Date(start).toISOString(), "at the burst, not before the memory");
  assert.deepEqual(inputs.stamp.gps, { lat: 15.5, lon: 73.8 });
  assert.deepEqual((database().prepare("SELECT kind FROM creation_jobs WHERE themed_memory_id = ? ORDER BY id").all(m) as any[]).map((r) => r.kind), ["collage", "animation", "cinematic"], "six photos: no recap");
  proposeCreations(user, memory_(user, "spotlight"), "spotlight", memory, 0, "2026-11-08");
  assert.ok(!(database().prepare("SELECT kind FROM creation_jobs WHERE user_id = ?").all(user) as any[]).some((r, i) => i >= 2 && r.kind === "animation"), "a Spotlight gets none");
});

test("a cinematic photo: the memory's best photo of one or two people (else its best photo), dated at it; every theme gets one", () => {
  const user = randomUUID();
  setCreationsChoice(user, true);
  const mom = { id: "mom", named: true };
  const crowd = photo({ isFavorite: true, rating: 5, people: [mom, { id: "a", named: true }, { id: "b", named: true }] });
  const pair = photo({ people: [mom, { id: "c", named: false }] });
  const best = photo({ isFavorite: true, people: [mom], lat: 15.5, lon: 73.8 });
  const nobody = photo({ isFavorite: true, rating: 5 });
  const clip = photo({ isImage: false, durationMs: 9000, people: [mom] });
  const memory = { chosen: [crowd, pair, best, nobody, clip], quality: new Map() };
  assert.deepEqual(itemsFor("cinematic", memory).map((c) => c.id), [best.id], "one or two people first, then the best of those");
  assert.deepEqual(itemsFor("cinematic", { ...memory, chosen: [crowd, nobody] }).map((c) => c.id), [crowd.id], "no one alone: the best photo");
  assert.deepEqual(itemsFor("cinematic", { ...memory, chosen: [clip] }), [], "never a video");
  const m = memory_(user, "spotlight");
  proposeCreations(user, m, "spotlight", memory, 0, "2026-11-08");
  const row = database().prepare("SELECT inputs FROM creation_jobs WHERE themed_memory_id = ? AND kind = 'cinematic'").get(m) as { inputs: string };
  const inputs = JSON.parse(row.inputs);
  assert.deepEqual(inputs.items, [{ id: best.id, image: true }]);
  assert.equal(inputs.stamp.utc, new Date(best.takenAt).toISOString(), "at its photo, among the memory's photos");
  assert.deepEqual(inputs.stamp.gps, { lat: 15.5, lon: 73.8 });
  const nowhere = photo({ people: [mom] });
  const m2 = memory_(user);
  proposeCreations(user, m2, "trip", { chosen: [photo({ lat: 48.85, lon: 2.35 }), nowhere], quality: new Map() }, 0, "2026-11-08");
  const stampOf = (kind: string) => JSON.parse((database().prepare("SELECT inputs FROM creation_jobs WHERE themed_memory_id = ? AND kind = ?").get(m2, kind) as { inputs: string }).inputs).stamp;
  assert.equal(stampOf("cinematic").gps, null);
  assert.deepEqual(stampOf("collage").gps, { lat: 48.85, lon: 2.35 }, "a collage: the memory's first place");
});

test("weekly: memories only propose; Sunday gives the week's best memory (theme first, then score) a card, once a week", () => {
  const user = randomUUID();
  setCreationsChoice(user, true);
  const photos = Array.from({ length: 14 }, () => photo());
  const bigDay = memory(user, "day:a", "2026-11-03", "big_day", 9);
  const trip = memory(user, "trip:b", "2026-11-05", "trip", 3);
  const betterTrip = memory(user, "trip:c", "2026-11-06", "trip", 4);
  const old = memory(user, "trip:d", "2026-10-20", "trip", 9);
  for (const m of [bigDay, trip, betterTrip, old]) proposeCreations(user, m, "trip", { chosen: photos, quality: new Map() }, 0, "2026-11-08");
  assert.deepEqual(states(user), Array(12).fill("proposed"), "a collage, a recap and a cinematic photo each");
  assert.equal(queueWeekly(user, "2026-11-07"), 0, "Saturday: nothing");
  assert.equal(queueWeekly(user, "2026-11-08"), 3, "Sunday: one collage, one recap, one cinematic photo");
  assert.deepEqual(states(user), [...Array(6).fill("skipped"), "queued", "queued", "queued", ...Array(3).fill("skipped")], "the better trip's; a big day ranks below a trip");
  const card = database().prepare("SELECT themed_memory_id, week, status FROM creation_cards WHERE user_id = ?").get(user);
  assert.deepEqual({ ...card as object }, { themed_memory_id: betterTrip, week: "2026-11-08", status: "waiting" });
  proposeCreations(user, memory(user, "trip:e", "2026-11-09"), "trip", { chosen: photos, quality: new Map() }, 0, "2026-11-08");
  assert.equal(queueWeekly(user, "2026-11-10", true), 0, "asked again within the week");
  assert.equal(queueWeekly(user, "2026-11-15"), 3, "next Sunday");
});

test("nothing proposed for someone who turned creations off; a full queue takes no more", () => {
  const off = randomUUID();
  setCreationsChoice(off, false);
  proposeCreations(off, memory(off, "trip:x", "2026-11-05"), "trip", { chosen: Array.from({ length: 6 }, () => photo()), quality: new Map() }, 0, "2026-11-08");
  assert.deepEqual(states(off), []);

  const busy = randomUUID();
  setCreationsChoice(busy, true);
  const now = new Date().toISOString();
  for (let i = 0; i < 6; i++) {
    database().prepare(
      "INSERT INTO creation_jobs (user_id, themed_memory_id, kind, inputs, state, rank, next_at, created_at, updated_at) VALUES (?, ?, 'collage', '{}', 'queued', 0, ?, ?, ?)",
    ).run(busy, memory(busy, `trip:q${i}`, "2026-10-01"), now, now, now);
  }
  proposeCreations(busy, memory(busy, "trip:new", "2026-11-05"), "trip", { chosen: Array.from({ length: 6 }, () => photo()), quality: new Map() }, 0, "2026-11-08");
  assert.equal(queueWeekly(busy, "2026-11-08"), 0, "six waiting already");
  assert.equal(states(busy).at(-1), "proposed");
});

test("creations leave out photos from the days of a memory that got creations in the last 6 months, except the year in review's", () => {
  const user = randomUUID();
  setCreationsChoice(user, true);
  const on = (day: string, count: number) =>
    Array.from({ length: count }, (_, i) => photo({ takenAt: Date.parse(`${day}T06:00:00Z`) + i * 600_000, localDateTime: `${day}T11:30:00.000Z`, day }));
  const used = memory(user, "day:2025-07-03", "2026-11-22", "big_day");
  database().prepare("UPDATE themed_memories SET first_day = '2025-07-03', last_day = '2025-07-05' WHERE id = ?").run(used);
  database().prepare("INSERT INTO creation_cards (user_id, themed_memory_id, week, status, created_at, updated_at) VALUES (?, ?, '2026-11-22', 'created', 'x', 'x')").run(user, used);

  const sameEvent = memory(user, "spotlight:a", "2026-11-29", "spotlight");
  proposeCreations(user, sameEvent, "spotlight", { chosen: on("2025-07-04", 12), quality: new Map() }, 0, "2026-11-29");
  assert.deepEqual(states(user), [], "all from that event: nothing");

  const mixed = memory(user, "spotlight:b", "2026-11-29", "spotlight");
  const away = [...on("2025-07-06", 6), ...on("2025-07-20", 6)];
  proposeCreations(user, mixed, "spotlight", { chosen: [...on("2025-07-05", 6), ...away], quality: new Map() }, 0, "2026-11-29");
  const ids = (database().prepare("SELECT inputs FROM creation_jobs WHERE themed_memory_id = ?").all(mixed) as Array<{ inputs: string }>)
    .flatMap((r) => JSON.parse(r.inputs).items.map((i: { id: string }) => i.id));
  assert.ok(ids.length > 0 && ids.every((id: string) => away.some((c) => c.id === id)), "only the photos outside 3–5 July; the day after is fine");

  const year = memory(user, "year:2026", "2026-12-29", "year_review");
  proposeCreations(user, year, "year_review", { chosen: on("2025-07-04", 12), quality: new Map() }, 0, "2026-12-29");
  assert.ok(database().prepare("SELECT 1 FROM creation_jobs WHERE themed_memory_id = ?").get(year), "the year in review: not left out");

  const later = memory(user, "spotlight:c", "2027-06-01", "spotlight");
  proposeCreations(user, later, "spotlight", { chosen: on("2025-07-04", 12), quality: new Map() }, 0, "2027-06-01");
  assert.ok(database().prepare("SELECT 1 FROM creation_jobs WHERE themed_memory_id = ?").get(later), "over 6 months later: allowed again");
});

test("people and calendar themes: what each gets, and the week's pick by theme (the year, trips, festivals, big days, seasons and months, people, topics)", () => {
  assert.deepEqual(
    [KINDS_FOR.over_the_years, KINDS_FOR.then_and_now, KINDS_FOR.together, KINDS_FOR.moment, KINDS_FOR.season, KINDS_FOR.year_review, KINDS_FOR.festival],
    [["recap", "cinematic"], [], ["collage", "recap", "cinematic"], [], ["recap", "animation", "cinematic"], ["collage", "recap", "cinematic"], ["collage", "recap", "cinematic"]],
  );
  const order: Theme[][] = [["year_review"], ["trip"], ["festival"], ["big_day"], ["season", "month"], ["together", "over_the_years", "spotlight"], ["topic"]];
  for (const [i, tier] of order.entries()) {
    for (const theme of tier) assert.equal(THEME_RANK[theme], THEME_RANK[tier[0]!], `${theme} ranks with ${tier[0]}`);
    if (i > 0) assert.ok(THEME_RANK[order[i - 1]![0]!] > THEME_RANK[tier[0]!], `${order[i - 1]![0]} above ${tier[0]}`);
  }

  const user = randomUUID();
  setCreationsChoice(user, true);
  const photos = Array.from({ length: 14 }, () => photo());
  for (const theme of ["then_and_now", "moment"] as const) proposeCreations(user, memory_(user, theme), theme, { chosen: photos, quality: new Map() }, 0, "2026-12-27");
  assert.deepEqual(states(user), [], "then and now, and a moment: no creations");
  const trip = memory(user, "trip:y", "2026-12-26", "trip", 9);
  const year = memory(user, "year:2026", "2026-12-26", "year_review", 1);
  for (const [m, theme] of [[trip, "trip"], [year, "year_review"]] as const) proposeCreations(user, m, theme, { chosen: photos, quality: new Map() }, 0, "2026-12-27");
  assert.equal(queueWeekly(user, "2026-12-27"), 3);
  const card = database().prepare("SELECT themed_memory_id FROM creation_cards WHERE user_id = ?").get(user) as { themed_memory_id: number };
  assert.equal(card.themed_memory_id, year, "the year in review over a better-scored trip");
});

test("history: each person's and pair's last try (made or skipped), the last moment, and each theme's last made", () => {
  const user = randomUUID();
  const skip = (theme: Theme, key: string, madeOn: string) =>
    insertSkipped({ userId: user, theme, key, personId: null, firstDay: null, lastDay: null, madeOn });
  memory(user, "over_the_years:gran:2026-11-01", "2026-11-01", "over_the_years");
  skip("over_the_years", "over_the_years:gran:2026-11-20", "2026-11-20");
  skip("together", "together:dad:mom:2026-11-22", "2026-11-22");
  memory(user, "then_and_now:mom:2026-10-01", "2026-10-01", "then_and_now");
  skip("moment", "moment:2026-11-24", "2026-11-24");
  memory(user, "topic:food:2026-11-26", "2026-11-26", "topic");
  const past = history(user, "2026-11-30");
  assert.deepEqual(Object.fromEntries(past.subjects), {
    "over_the_years:gran": "2026-11-20", "together:dad:mom": "2026-11-22", "then_and_now:mom": "2026-10-01",
  });
  assert.equal(past.lastMoment, "2026-11-24");
  assert.deepEqual(Object.fromEntries(past.themeLast), { over_the_years: "2026-11-01", then_and_now: "2026-10-01", topic: "2026-11-26" }, "made only");
});
