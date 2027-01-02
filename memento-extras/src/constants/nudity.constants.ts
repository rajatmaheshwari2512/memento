export const PROMPT = [
  "Does this photo show nudity, meaning a person with exposed female breasts, exposed genitals or exposed buttocks?",
  "A shirtless man, swimwear, underwear, a clothed person, or a photo with no person is not nudity.",
  "Answer with one word: yes or no.",
].join(" ");

export const ASK = { temperature: 0, max_tokens: 3, logprobs: true, top_logprobs: 10 } as const;

export const YES_ABOVE = 0.5;

export const FAILED_TRIES = 3;

export const ASK_TIMEOUT_MS = 5 * 60_000;

export const NUDENET_MODELS = "nudenet-3.4 320n+640m";

export const WORK_FILES = { todo: "todo.tsv", scans: "scans.jsonl", frames: "frames", memoryAssets: "memory-assets.tsv" } as const;

export const TRIAL_QWEN = "Qwen3.5-2B-Q4_K_M";

export const TRIAL_MIN_SCORE = 0.3;

export const TRIAL_CHECKED_AT = "2027-01-02T03:37:00Z";

export const TRIAL_MIN_ROWS = 100_000;

export const IMPORT_BATCH = 5_000;
