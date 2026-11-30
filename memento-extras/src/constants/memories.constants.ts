import type { Festival, RotationKind, Topic } from "../types/memories.types.ts";

export const KEY_NAME = "Memento memories";

export const KEY_PERMISSIONS = [
  "asset.read", "asset.view", "asset.upload", "person.read", "face.read", "memory.create", "tag.create", "tag.asset",
  "album.read", "album.create", "albumAsset.create",
];

export const KEY_PURPOSE = "memories api-keys";

export const KEY_BROKEN = "Memento's key for themed memories stopped working. Turn themed memories off and on again to fix it.";
export const KEY_OUTDATED = "Themed memories need a new key from Memento. Turn them off and on again to give it.";

export const MEMORIES_OFF = "Themed memories are switched off. An admin can turn them on in Administration → Settings → Memento Features.";

export const MAX_LABEL = 26;

export const RETRY_MINUTES = 60;
export const MAX_NEW_PER_DAY = 2;
export const SHOW_DAYS = {
  trip: 3, month: 3, big_day: 2, spotlight: 2, topic: 2, over_the_years: 2, then_and_now: 2, together: 2, moment: 2, season: 3, year_review: 3, festival: 2,
} as const;
export const CARD_SHOW_DAYS = 3;
export const MANUAL_RUN_MINUTES = 10;

export const SPOTLIGHT = { minPhotos: 50, everyDays: 7, personCooldownDays: 120, birthdayBefore: 10, birthdayAfter: 3, count: 15 };

export const MONTH = { lastDayToMake: 3, minItems: 20, count: 20 };

export const TRIP = { minKm: 100, lookbackDays: 30, gapDays: 1, homeMinDays: 10, minItems: 12, maxCount: 25 };

export const BIG_DAY = { minItems: 30, percentile: 0.9, recentDays: 17, pastEveryDays: 7, pastMinAgeDays: 60, anniversaryDays: 7, count: 12 };

export const EVENT = { activePercentile: 0.75, minActive: 5, quietDays: 1, maxDays: 14 };

export const ROTATION = { everyDays: 2, groupCooldownDays: 10, topicCooldownDays: 30, minPhotos: 24, count: 15, maxIds: 300, plansTried: 3, peopleTried: 2 };

export const ROTATION_KINDS: readonly RotationKind[] = ["topic", "over_the_years", "together", "then_and_now", "moment"];

export const NOT_MEMORIES = ["Document", "Receipt", "Ticket", "Screenshot", "Whiteboard"] as const;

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

export const OVER_THE_YEARS = { minYears: 3, minPhotos: 8, personCooldownDays: 120, birthdayDays: 7, spotlightDays: 30, count: 15 };

export const THEN_AND_NOW = { minYearsApart: 5, perYear: 4, minPerYear: 3, earlyYears: 5, lateYears: 3, maxNamed: 2, personCooldownDays: 365 };

export const TOGETHER = { minPhotos: 20, pairCooldownDays: 60, people: 20, pages: 2, count: 15 };

export const MOMENT = { minAgeDays: 365, everyDays: 7, pages: 2, shortlist: 20, eventRestDays: 365, events: 3 };

export const SEASONS = [
  { name: "Winter", from: 12, to: 2 }, { name: "Summer", from: 3, to: 5 }, { name: "Monsoon", from: 6, to: 9 }, { name: "Autumn", from: 10, to: 11 },
] as const;
export const SEASON = { lastDayToMake: 3, minItems: 30, count: 20 };

export const YEAR_REVIEW = { fromDay: "12-26", count: 25 };

export const FESTIVAL = { minYears: 2, count: 20, maxMentions: 5000 };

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

export const PICK = {
  minCount: 6,
  cooldownDays: 60,
  burstSeconds: 20,
  minGapSeconds: 90,
  maxVideoShare: 0.2,
  videoMinMs: 2_000,
  videoMaxMs: 5 * 60_000,
  minMegapixels: 0.3,
  preferBonus: 10,
};

export const QUALITY = { perMemory: 120, perRun: 400, blurBelow: 15, sharpGood: 500, darkBelow: 70, blownAbove: 185 };

export const CREATION_FILE = /^memento-(collage|recap|animation|cinematic)-/i;

export const SAVED_COPY = /-(edited|ai-edit-[0-9a-f]{8})\.[a-z0-9]+$/i;

export const SCREENSHOT_NAME = /screenshot|screen[ _-]?shot|screen[ _-]?record|scrnli/i;

export const NON_CAMERA_TYPES = new Set(["image/png", "image/gif", "image/webp", "image/bmp"]);

export const LIMITS = {
  searchPages: 10,
  spotlightPeople: 100,
  olderMonths: 360,
  plansTried: 6,
};
