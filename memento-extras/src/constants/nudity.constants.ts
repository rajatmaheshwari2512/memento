export const PROMPT = [
  "Does this photo show nudity, meaning a person with exposed female breasts, exposed genitals or exposed buttocks?",
  "A shirtless man, swimwear, underwear, a clothed person, or a photo with no person is not nudity.",
  "Answer with one word: yes or no.",
].join(" ");

export const ASK = { temperature: 0, max_tokens: 3, logprobs: true, top_logprobs: 10 } as const;

export const YES_ABOVE = 0.5;

export const FAILED_TRIES = 3;

export const ASK_TIMEOUT_MS = 5 * 60_000;

export const SCAN_STOPPED = "the scanner stopped during this photo";

export const NUDENET_MODELS = "nudenet-3.4 320n+640m";

export const WORK_FILES = {
  todo: "scan/todo.tsv", scans: "scan/scans.jsonl", frames: "scan/frames", memoryAssets: "filter/memory-assets.tsv", removals: "filter/removals.sql",
} as const;

export const PENDING_REMOVE_BEFORE_SHOW_MS = 2 * 3_600_000;

export const MAX_REMOVALS_PER_RUN = 100;

export const REMOVALS_LEFT_EXIT = 3;

export const MEMORY_GUARD_SQL = `DO $$
BEGIN
  IF (SELECT count(*) FROM information_schema.columns WHERE table_schema = current_schema() AND (table_name, column_name) IN (
        ('memory', 'id'), ('memory', 'ownerId'), ('memory', 'createdAt'), ('memory', 'updatedAt'), ('memory', 'deletedAt'),
        ('memory', 'showAt'), ('memory', 'hideAt'), ('memory_asset', 'memoriesId'), ('memory_asset', 'assetId'),
        ('memory_asset_audit', 'memoryId'), ('memory_asset_audit', 'assetId'), ('memory_asset_audit', 'deletedAt'))) <> 12
    OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
        WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND c.relnamespace = current_schema()::regnamespace
          AND ((c.relname = 'memory_asset' AND t.tgname = 'memory_asset_delete_audit') OR (c.relname = 'memory' AND t.tgname = 'memory_updatedAt'))) <> 2
    OR position('memory_asset_audit' IN pg_get_functiondef('memory_asset_delete_audit'::regproc)) = 0
  THEN
    RAISE EXCEPTION 'memento: Immich''s memory tables are not as expected; nothing changed';
  END IF;
END $$;`;

export const MEMORY_LIST_SQL = `SELECT m.id, ma."assetId",
  to_char(m."createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  coalesce(to_char(m."showAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), '')
FROM memory m JOIN memory_asset ma ON ma."memoriesId" = m.id
WHERE m."deletedAt" IS NULL AND (m."hideAt" IS NULL OR m."hideAt" > now()) AND m."createdAt" > now() - interval '30 days';`;

export const MEMORY_REMOVE_SQL = `DO $$
DECLARE removed int; recorded int;
BEGIN
  DELETE FROM memory_asset ma USING memento_remove r WHERE ma."memoriesId" = r."memoryId" AND ma."assetId" = r."assetId";
  GET DIAGNOSTICS removed = ROW_COUNT;
  SELECT count(*) INTO recorded FROM memory_asset_audit a JOIN memento_remove r USING ("memoryId", "assetId") WHERE a."deletedAt" >= now();
  IF recorded < removed THEN
    RAISE EXCEPTION 'memento: % of % removals recorded for the apps; undone', recorded, removed;
  END IF;
  UPDATE memory SET "updatedAt" = clock_timestamp() WHERE id IN (SELECT "memoryId" FROM memento_remove);
  RAISE NOTICE 'memento: took % photos out of memories', removed;
END $$;`;

export const TRIAL_QWEN = "Qwen3.5-2B-Q4_K_M";

export const TRIAL_MIN_SCORE = 0.3;

export const TRIAL_CHECKED_AT = "2027-01-02T03:37:00Z";

export const TRIAL_MIN_ROWS = 100_000;

export const IMPORT_BATCH = 5_000;
