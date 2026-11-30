// Themed memories (services/memories.service.ts): the key they use in Immich, when they're made, how photos are chosen, and the messages people see.

import type { Topic } from "../types/memories.types.ts";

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
export const SHOW_DAYS = { trip: 3, month: 3, big_day: 2, spotlight: 2, topic: 2 } as const;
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
export const ROTATION = { everyDays: 2, groupCooldownDays: 10, topicCooldownDays: 30, minPhotos: 24, count: 15, maxIds: 300, plansTried: 3 };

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
  spotlightPeople: 100, // named people counted for Spotlight (Immich lists favourites and the biggest first)
  olderMonths: 360, // older months read for big days (30 years)
  plansTried: 6, // things due tried in one night (made or not)
};
