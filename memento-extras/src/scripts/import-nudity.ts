//   sudo docker exec memento_extras node --disable-warning=ExperimentalWarning src/scripts/import-nudity.ts \
//     --nudenet /data/import/nudity/friend.tsv --nudenet /data/import/nudity/friend2.tsv \
//     --qwen /data/import/nudity/qwen-batch1-friend.tsv --qwen … [--min-rows N]

import { parseArgs } from "node:util";
import { TRIAL_MIN_ROWS } from "../constants/nudity.constants.ts";
import { closeDatabase } from "../db/database.ts";
import { importTrialVerdicts } from "../services/nudity-records.service.ts";

const { values: args } = parseArgs({
  options: {
    nudenet: { type: "string", multiple: true },
    qwen: { type: "string", multiple: true },
    "min-rows": { type: "string" },
  },
});
const minRows = args["min-rows"] === undefined ? TRIAL_MIN_ROWS : Number(args["min-rows"]);
if (!args.nudenet?.length || !args.qwen?.length || !Number.isInteger(minRows) || minRows < 0) {
  console.error("Usage: node src/scripts/import-nudity.ts --nudenet <tsv> [--nudenet <tsv>…] --qwen <tsv> [--qwen <tsv>…] [--min-rows N]");
  process.exit(2);
}

try {
  const result = importTrialVerdicts(args.nudenet, args.qwen, minRows);
  console.log(JSON.stringify({ event: "nudity_imported", ...result }));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  closeDatabase();
}
