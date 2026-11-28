// What each "more themes" topic would show for one person, without making anything: no memory, no skip, no cooldown. Measured photo quality is kept, as the morning run would.
//
//   node src/scripts/memories-preview.ts --user <Immich user id>
//       one line of JSON per topic: its first title, how many photos are tagged (at most ROTATION.maxIds), and the photos a memory would get (none: too few good ones)
// Needs themed memories turned on for that person (their key).

import { previewTopics } from "../services/memories.service.ts";

const at = process.argv.indexOf("--user");
const userId = at > 0 ? process.argv[at + 1] : undefined;
if (!userId) {
  console.error("Usage: node src/scripts/memories-preview.ts --user <Immich user id>");
  process.exit(2);
}
for (const preview of await previewTopics(userId)) console.log(JSON.stringify(preview));
