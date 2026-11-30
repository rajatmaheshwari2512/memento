// What each "more themes" topic, and each people and calendar theme, would show for one person, without making anything: no memory, no skip, no cooldown. Measured photo quality is kept, as the morning run would.
//
//   node src/scripts/memories-preview.ts --user <Immich user id> [--day YYYY-MM-DD]
//       one line of JSON per topic: its first title, how many photos are tagged (at most ROTATION.maxIds), and the photos a memory would get (none: too few good ones)
//       then a line with the day and whether the rotation is due that morning (the people themes take turns with topics only then)
//       then one line per people and calendar theme on that day (default today): its label, who or what it's about, the days it covers and the photos it would get, or why not
// Needs themed memories turned on for that person (their key). Each theme is shown by its own rules, whether its switch is on or not.

import { previewThemes, previewTopics } from "../services/memories.service.ts";
import { today } from "../services/schedule.service.ts";

const arg = (name: string) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const userId = arg("--user");
const day = arg("--day") ?? today();
if (!userId || !/^\d{4}-\d\d-\d\d$/.test(day)) {
  console.error("Usage: node src/scripts/memories-preview.ts --user <Immich user id> [--day YYYY-MM-DD]");
  process.exit(2);
}
for (const preview of await previewTopics(userId)) console.log(JSON.stringify(preview));
const { previews, ...when } = await previewThemes(userId, day);
console.log(JSON.stringify(when));
for (const preview of previews) console.log(JSON.stringify(preview));
