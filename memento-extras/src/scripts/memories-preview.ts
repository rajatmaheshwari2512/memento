//   node src/scripts/memories-preview.ts --user <Immich user id> [--day YYYY-MM-DD]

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
