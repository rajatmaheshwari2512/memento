//   sudo docker exec memento_extras node --disable-warning=ExperimentalWarning \
//     src/scripts/import-captions.ts /data/import/captions.jsonl

import { closeDatabase } from "../db/database.ts";
import { importCaptions } from "../services/caption-records.service.ts";

const file = process.argv[2];
if (!file) {
  console.error("Usage: node src/scripts/import-captions.ts <results.jsonl>");
  process.exit(2);
}

const result = importCaptions(file);
closeDatabase();
console.log(JSON.stringify({ event: "captions_imported", file, ...result }));
