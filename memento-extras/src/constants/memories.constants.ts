// Themed memories (services/memories.service.ts): the key they use in Immich, when they're made, how photos are chosen, and the messages people see.

import type { Festival, RotationKind, Topic } from "../types/memories.types.ts";

// --- The user's own key ---

export const KEY_NAME = "Memento memories";

// The permissions themed memories and their creations call, and what each is for:
//   asset.read          the timeline (which photos show, stacks as one), the photo search
//                       (details, people), each photo's state before a render, face boxes' check
//   asset.view          previews and video playback, the inputs for creations
//   asset.upload        saving a collage, video, animation or cinematic photo into the library
//   person.read         names (Spotlight titles), birthdays, hidden people
//   face.read           where faces are, so crops keep them
//   memory.create       the memories: themed ones, and Sunday's card with its creations
//   tag.create, tag.asset   the "Memento/Creations" tag on creations
//   album.read, album.create, albumAsset.create   the person's "Collages", "Recaps",
//                       "Animations" and "Cinematic" albums: made on first use, then found
//                       again by id (a deleted one is made anew)
export const KEY_PERMISSIONS = [
  "asset.read", "asset.view", "asset.upload", "person.read", "face.read", "memory.create", "tag.create", "tag.asset",
  "album.read", "album.create", "albumAsset.create",
];

export const KEY_PURPOSE = "memories api-keys";

export const KEY_BROKEN = "Memento's key for themed memories stopped working. Turn themed memories off and on again to fix it.";
export const KEY_OUTDATED = "Themed memories need a new key from Memento. Turn them off and on again to give it.";

export const MEMORIES_OFF = "Themed memories are switched off. An admin can turn them on in Administration → Settings → Memento Features.";

// Labels replace "N years ago" on the memories strip's cards; kept short.
export const MAX_LABEL = 26;

// --- When ---

// The day's run starts at config.memoriesRunAt, once a day per person. After a failed run, the next try waits this long.
export const RETRY_MINUTES = 60;
// New themed memories per person per day, at most; the rest wait for the next night.
export const MAX_NEW_PER_DAY = 2;
// How many days each shows in the memories strip (Immich's own "years ago" show for one).
export const SHOW_DAYS = {
  trip: 3, month: 3, big_day: 2, spotlight: 2, topic: 2, over_the_years: 2, then_and_now: 2, together: 2, moment: 2, season: 3, year_review: 3, festival: 2,
} as const;
// Sunday's card with the week's creations: Sunday to Tuesday.
export const CARD_SHOW_DAYS = 3;
// "Make my memories now": each person at most once in this many minutes.
export const MANUAL_RUN_MINUTES = 10;

// --- What ---

// Spotlight on a person: named people with at least this many photos, at most one a week, the same person again only after the cooldown, and not near their birthday.
export const SPOTLIGHT = { minPhotos: 50, everyDays: 7, personCooldownDays: 120, birthdayBefore: 10, birthdayAfter: 3, count: 15 };

// Best of last month: made in the month's first days, if the month had enough.
export const MONTH = { lastDayToMake: 3, minItems: 20, count: 20 };

// Trips: photos with a location this far from home (home: where the most days with a location were over the past year, at least `homeMinDays`).
export const TRIP = { minKm: 100, lookbackDays: 30, gapDays: 1, homeMinDays: 10, minItems: 12, maxCount: 25 };

// Big days: a day with at least `minItems` photos and videos, and at least as many as the person's top 10% of days (the percentile).
// A recent big day is one in the last `recentDays`; its memory waits until its event has ended.
export const BIG_DAY = { minItems: 30, percentile: 0.9, recentDays: 17, pastEveryDays: 7, pastMinAgeDays: 60, anniversaryDays: 7, count: 12 };

// Events, for big days and Sunday's creations: a big day and the active days around it (more photos than `activePercentile` of
// the person's days, and more than `minActive`), with at most `quietDays` quiet days in a row inside, at most `maxDays` long.
// An event has ended once `quietDays` + 1 whole quiet days follow it.
export const EVENT = { activePercentile: 0.75, minActive: 5, quietDays: 1, maxDays: 14 };

// More themes (the themedMemories.topics switch): a topic memory is due when no themed memory was made for `everyDays` - 1 days, so one appears at least every `everyDays` days. Topics with at least `minPhotos` tagged photos are offered, the group used longest ago first; a group waits `groupCooldownDays` and a topic `topicCooldownDays` after being shown. At most `plansTried` topics are tried a morning, one made.
// With people and calendar memories on, at most `peopleTried` of each people theme are tried a morning.
export const ROTATION = { everyDays: 2, groupCooldownDays: 10, topicCooldownDays: 30, minPhotos: 24, count: 15, maxIds: 300, plansTried: 3, peopleTried: 2 };

// The rotation's kinds (with people and calendar memories on, the people themes take turns with topics), in this order when none was made before.
export const ROTATION_KINDS: readonly RotationKind[] = ["topic", "over_the_years", "together", "then_and_now", "moment"];

// Never in a topic memory: photos the night captions tagged as one of these.
export const NOT_MEMORIES = ["Document", "Receipt", "Ticket", "Screenshot", "Whiteboard"] as const;

// The topics, by group; titles take turns, at most MAX_LABEL characters.
export const TOPICS: readonly Topic[] = [
  { id: "food", group: "food", tags: ["Food", "Drink"], titles: ["What's on the menu?", "Let's eat", "Food, glorious food"] },
  { id: "cats", group: "pets", tags: ["Pet"], words: ["cat", "kitten"], titles: ["Cuddles and purrs", "Cat naps"] },
  { id: "dogs", group: "pets", tags: ["Pet"], words: ["dog", "puppy"], titles: ["Furry friends", "Who's a good boy?"] },
  { id: "sunsets", group: "scenery", tags: ["Sunset"], titles: ["Golden hour", "Chasing sunsets"] },
  { id: "mountains", group: "scenery", tags: ["Mountains"], titles: ["Mountain views", "The hills are calling"] },
  { id: "beaches", group: "scenery", tags: ["Beach"], titles: ["Beach days", "Sun, sand and sea"] },
  { id: "city_lights", group: "scenery", tags: ["Night"], words: ["city", "skyline", "lights"], titles: ["City lights"] },
  { id: "snow", group: "scenery", tags: ["Snow"], titles: ["Snow days"] },
  { id: "flowers", group: "scenery", tags: ["Flowers"], titles: ["In bloom", "Flower power"] },
  { id: "nature", group: "scenery", tags: ["Nature"], titles: ["Into the wild", "Nature walks"] },
  { id: "birthdays", group: "celebrations", tags: ["Birthday"], titles: ["Let them eat cake", "Birthday wishes"] },
  { id: "weddings", group: "celebrations", tags: ["Wedding"], titles: ["Wedding bells"] },
  { id: "parties", group: "celebrations", tags: ["Party"], titles: ["Party time"] },
  { id: "selfies", group: "people", tags: ["Selfie"], titles: ["Selfie mode", "Say cheese"] },
  { id: "groups", group: "people", tags: ["Group photo"], titles: ["The whole gang", "Squad goals"] },
];

// --- People and calendar memories (the themedMemories.peopleAndCalendar switch) ---
// The people themes take turns with topics in the rotation; the calendar themes are made on their dates.

// Person over the years ("Didi in December"): this calendar month's photos of a named person from at least `minYears` earlier years, at least `minPhotos` of them, about the same from each year.
// The same person again after `personCooldownDays`; never within `birthdayDays` of their birthday, nor within `spotlightDays` of their Spotlight.
export const OVER_THE_YEARS = { minYears: 3, minPhotos: 8, personCooldownDays: 120, birthdayDays: 7, spotlightDays: 30, count: 15 };

// Then and now ("Mom, then and now"): `perYear` photos from the person's earliest and latest years that each have at least `minPerYear` good ones (read from their first `earlyYears` and last `lateYears` years with photos), each with them in it among at most `maxNamed` named people; the two years at least `minYearsApart`. Each person at most once in `personCooldownDays`.
export const THEN_AND_NOW = { minYearsApart: 5, perYear: 4, minPerYear: 3, earlyYears: 5, lateYears: 3, maxNamed: 2, personCooldownDays: 365 };

// Together ("Mom & Dad"): two named people in at least `minPhotos` photos together, counted on the photos of the `people` most-photographed named people (at most `pages` of 1,000 each). A pair again after `pairCooldownDays`.
export const TOGETHER = { minPhotos: 20, pairCooldownDays: 60, people: 20, pages: 2, count: 15 };

// Revisit the moment: one favourite or 5-star photo or clip at least `minAgeDays` old, never in a themed memory before; at most one in `everyDays`.
// The newest `pages` of 1,000 such are read, and the best `shortlist` by their details measured.
// With none left: the best photo of an older big day's event, at least `minAgeDays` old, none of whose photos were in a themed memory in the last `eventRestDays`; at most `events` tried.
export const MOMENT = { minAgeDays: 365, everyDays: 7, pages: 2, shortlist: 20, eventRestDays: 365, events: 3 };

// Seasons by their months (winter is named by its January's year). Each is made in the next month's first `lastDayToMake` days, with at least `minItems` photos and videos.
export const SEASONS = [
  { name: "Winter", from: 12, to: 2 }, { name: "Summer", from: 3, to: 5 }, { name: "Monsoon", from: 6, to: 9 }, { name: "Autumn", from: 10, to: 11 },
] as const;
export const SEASON = { lastDayToMake: 3, minItems: 30, count: 20 };

// The year in review ("2026 in review"): made once, from 26 December (`fromDay`) to the year's end.
export const YEAR_REVIEW = { fromDay: "12-26", count: 25 };

// Festivals: made on the day, from that festival in at least `minYears` earlier years (its day and the day after), about the same from each year; photos whose captions have one of its `words` first.
export const FESTIVAL = { minYears: 2, count: 20, maxMentions: 5000 };

// The people and calendar themes, in the preview's order, and why one isn't due (memories-preview.ts).
export const PEOPLE_AND_CALENDAR = ["over_the_years", "then_and_now", "together", "moment", "season", "year_review", "festival"] as const;
export const NOT_DUE: Record<(typeof PEOPLE_AND_CALENDAR)[number], string> = {
  over_the_years: "no one with photos in this month in 3 earlier years who is rested and away from their birthday and Spotlight",
  then_and_now: "no one with photos 5 years apart who is rested",
  together: "no pair in 20 photos together who is rested",
  moment: "one was made or tried in the last 7 days",
  season: "not the 1st–3rd after a season ends, made already, or under 30 photos in it",
  year_review: "not 26–31 December, or made already",
  festival: "no festival on this day, made already, or photos in fewer than 2 earlier years",
};

// Each festival's day in India, 2000–2035 (Diwali: Lakshmi Puja; Holi: the day of colours, after Holika Dahan).
export const FESTIVALS: readonly Festival[] = [
  {
    id: "diwali", label: "Festival of lights", words: ["diya", "lamp", "rangoli", "fireworks", "candles"],
    dates: {
      2000: "2000-10-26", 2001: "2001-11-14", 2002: "2002-11-04", 2003: "2003-10-25", 2004: "2004-11-12", 2005: "2005-11-01",
      2006: "2006-10-21", 2007: "2007-11-09", 2008: "2008-10-28", 2009: "2009-10-17", 2010: "2010-11-05", 2011: "2011-10-26",
      2012: "2012-11-13", 2013: "2013-11-03", 2014: "2014-10-23", 2015: "2015-11-11", 2016: "2016-10-30", 2017: "2017-10-19",
      2018: "2018-11-07", 2019: "2019-10-27", 2020: "2020-11-14", 2021: "2021-11-04", 2022: "2022-10-24", 2023: "2023-11-12",
      2024: "2024-10-31", 2025: "2025-10-20", 2026: "2026-11-08", 2027: "2027-10-29", 2028: "2028-10-17", 2029: "2029-11-05",
      2030: "2030-10-26", 2031: "2031-11-14", 2032: "2032-11-02", 2033: "2033-10-22", 2034: "2034-11-10", 2035: "2035-10-30",
    },
  },
  {
    id: "holi", label: "Colours of Holi", words: ["colour", "color", "gulal", "powder"],
    dates: {
      2000: "2000-03-20", 2001: "2001-03-10", 2002: "2002-03-29", 2003: "2003-03-18", 2004: "2004-03-07", 2005: "2005-03-26",
      2006: "2006-03-15", 2007: "2007-03-04", 2008: "2008-03-22", 2009: "2009-03-11", 2010: "2010-03-01", 2011: "2011-03-20",
      2012: "2012-03-08", 2013: "2013-03-27", 2014: "2014-03-17", 2015: "2015-03-06", 2016: "2016-03-24", 2017: "2017-03-13",
      2018: "2018-03-02", 2019: "2019-03-21", 2020: "2020-03-10", 2021: "2021-03-29", 2022: "2022-03-18", 2023: "2023-03-08",
      2024: "2024-03-25", 2025: "2025-03-14", 2026: "2026-03-04", 2027: "2027-03-22", 2028: "2028-03-11", 2029: "2029-03-01",
      2030: "2030-03-20", 2031: "2031-03-09", 2032: "2032-03-27", 2033: "2033-03-16", 2034: "2034-03-05", 2035: "2035-03-24",
    },
  },
];

// --- Choosing the photos ---

export const PICK = {
  minCount: 6, // fewer good photos than this, and the memory isn't made
  cooldownDays: 60, // a photo in a themed memory isn't used in another for this long (unless too few are left)
  burstSeconds: 20, // shots this close together are one moment: only the best is kept
  minGapSeconds: 90, // and picks are at least this far apart
  maxVideoShare: 0.2,
  videoMinMs: 2_000,
  videoMaxMs: 5 * 60_000,
  minMegapixels: 0.3, // smaller ones are thumbnails, stickers, forwards
  preferBonus: 10, // added to the score of a preferred photo (a festival's caption words)
};

// Measured quality: skipped below these, and sharper scores higher. At most perRun measured in one person's day.
export const QUALITY = { perMemory: 120, perRun: 400, blurBelow: 15, sharpGood: 500, darkBelow: 70, blownAbove: 185 };

// Collages, recap videos, animations and cinematic photos Memento made (FILE_PREFIX in creations.constants.ts): never a source photo.
export const CREATION_FILE = /^memento-(collage|recap|animation|cinematic)-/i;

// Copies saved by Adjust and AI edits (uploadCopy in copies.service.ts): never a source photo.
export const SAVED_COPY = /-(edited|ai-edit-[0-9a-f]{8})\.[a-z0-9]+$/i;

// Screenshots and screen recordings by their file name (Android, iOS, Windows, macOS name them so).
export const SCREENSHOT_NAME = /screenshot|screen[ _-]?shot|screen[ _-]?record|scrnli/i;

// Formats cameras don't write: an image in one of these without camera details is a screenshot, sticker or download.
export const NON_CAMERA_TYPES = new Set(["image/png", "image/gif", "image/webp", "image/bmp"]);

// Limits on one person's night.
export const LIMITS = {
  searchPages: 10, // Immich's search, 1,000 at a time: at most 10,000 photos looked at for one memory
  spotlightPeople: 100, // named people counted for Spotlight and the people themes (Immich lists favourites and the biggest first)
  olderMonths: 360, // older months read for big days (30 years)
  plansTried: 6, // things due tried in one night (made or not)
};
