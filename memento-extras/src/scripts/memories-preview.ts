// What each "more themes" topic would show for one person, without making anything: no memory, no skip, no cooldown. Measured photo quality is kept, as the morning run would.
//
//   node src/scripts/memories-preview.ts --user <Immich user id>
//       one line of JSON per topic: its title, how many photos are tagged, how many Immich shows, and the photos a memory would get (or why none)
// Needs themed memories turned on for that person (their key).

import { NOT_MEMORIES, ROTATION, TOPICS } from "../constants/memories.constants.ts";
import { candidatesForIds } from "../services/memory-library.service.ts";
import { readKey } from "../services/memory-key.service.ts";
import { pickPhotos } from "../services/memory-picks.service.ts";
import { qualityFor, runBudget } from "../services/memory-quality.service.ts";
import { taggedAssetIds } from "../services/repositories/captions.repository.ts";
import { creationAssetIds } from "../services/repositories/creations.repository.ts";

const at = process.argv.indexOf("--user");
const userId = at > 0 ? process.argv[at + 1] : undefined;
if (!userId) {
  console.error("Usage: node src/scripts/memories-preview.ts --user <Immich user id>");
  process.exit(2);
}
const read = readKey(userId);
if ("reason" in read) {
  console.error(`No key for that person (${read.reason}): turn themed memories on first.`);
  process.exit(1);
}

const never = creationAssetIds(userId);
const budget = runBudget();
for (const topic of TOPICS) {
  const ids = taggedAssetIds(userId, topic.tags, topic.words, NOT_MEMORIES, ROTATION.maxIds);
  const line = { topic: topic.id, group: topic.group, title: topic.titles[0], tagged: ids.length };
  if (ids.length < ROTATION.minPhotos) {
    console.log(JSON.stringify({ ...line, picked: [], reason: "too few tagged photos" }));
    continue;
  }
  const all = (await candidatesForIds(read.cred, userId, ids)).filter((c) => !c.stacked);
  const quality = await qualityFor(read.cred, all, { avoid: new Set(), never }, budget);
  const start = all.reduce((t, c) => Math.min(t, c.takenAt), Infinity);
  const end = all.reduce((t, c) => Math.max(t, c.takenAt), -Infinity) + 1;
  const chosen = pickPhotos(all, { count: ROTATION.count, start, end, avoid: new Set(), never, quality });
  console.log(JSON.stringify({ ...line, shown: all.length, picked: chosen.map((c) => c.id), ...(chosen.length === 0 ? { reason: "too few good photos" } : {}) }));
}
