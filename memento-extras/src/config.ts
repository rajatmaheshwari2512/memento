function str(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === "") throw new Error(`Missing setting: ${name}`);
  return value;
}

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a whole number, got "${raw}"`);
  return value;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a number, got "${raw}"`);
  return value;
}

function oneOf<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
  const value = str(name, fallback);
  if (!(allowed as readonly string[]).includes(value)) throw new Error(`${name} must be one of ${allowed.join(", ")}`);
  return value as T;
}

function secret(): Buffer {
  const raw = process.env.MEMENTO_SECRET;
  if (!raw || raw.length < 44) throw new Error("MEMENTO_SECRET is missing or too short: set it to what `openssl rand -base64 32` prints (44 characters).");
  return Buffer.from(raw, "base64");
}

function minutesOf(name: string, value: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!m) throw new Error(`${name}: "${value}" isn't a time like 07:05`);
  return Number(m[1]) * 60 + Number(m[2]);
}

function clock(name: string, fallback: string): number {
  return minutesOf(name, process.env[name] || fallback);
}

function hours(name: string, fallback: string): { from: number; to: number } | null {
  const raw = process.env[name] ?? fallback;
  if (raw === "") return null;
  const [from, to, extra] = raw.split("-");
  if (to === undefined || extra !== undefined) throw new Error(`${name} must look like 00:30-07:00, got "${raw}"`);
  return { from: minutesOf(name, from!), to: minutesOf(name, to) };
}

export const config = {
  secret: secret(),
  liveAlbumsIntervalSeconds: int("LIVE_ALBUMS_INTERVAL_SECONDS", 300),
  maxLiveAlbumsPerUser: 20,
  memoriesCheckSeconds: int("MEMORIES_CHECK_SECONDS", 300),
  memoriesRunAt: clock("MEMORIES_RUN_AT", "07:05"),
  memoriesToday: process.env.MEMORIES_TODAY ?? "",
  creationsUrl: str("CREATIONS_URL", "http://memento-creations:8000").replace(/\/+$/, ""),
  creationsWorkDir: str("CREATIONS_WORK_DIR", "/work"),
  creationsCheckSeconds: int("CREATIONS_CHECK_SECONDS", 60),
  renderQuietHours: hours("RENDER_QUIET_HOURS", "00:30-07:00"),
  reduceNoiseWaitSeconds: int("REDUCE_NOISE_WAIT_SECONDS", 45 * 60),
  reduceNoiseMinFreeBytes: int("REDUCE_NOISE_MIN_FREE_BYTES", 4 * 1024 ** 3),
  snapshotFirstSeconds: int("SNAPSHOT_FIRST_SECONDS", 60),
  port: int("PORT", 3005),
  readerUrl: str("READER_URL", "http://memento-reader:8000"),
  readerTimeoutMs: int("READER_TIMEOUT_MS", 1500),
  immichUrl: str("IMMICH_URL", "http://immich-server:2283").replace(/\/+$/, ""),
  dataDir: str("DATA_DIR", "/data"),
  adjustMinFreeBytes: int("ADJUST_MIN_FREE_BYTES", 2 * 1024 ** 3),
  timeZone: str("LIMITS_TIMEZONE", "UTC"),

  geminiApiKey: str("GEMINI_API_KEY"),
  geminiUrl: str("GEMINI_URL", "https://generativelanguage.googleapis.com/v1beta/interactions"),
  geminiModel: str("GEMINI_MODEL", "gemini-nano-banana-2.1"),
  imageSize: oneOf("IMAGE_SIZE", ["auto", "1K", "2K", "4K"] as const, "auto"),
  costUsd: { "1K": num("COST_USD_1K", 0.0336), "2K": num("COST_USD_2K", 0.0504), "4K": num("COST_USD_4K", 0.113) },

  source: oneOf("SOURCE", ["auto", "preview"] as const, "auto"),
  maxOriginalBytes: int("MAX_ORIGINAL_BYTES", 14 * 1024 * 1024),

  dailyLimitPerUser: int("DAILY_LIMIT_PER_USER", 20),
  monthlyLimitTotal: int("MONTHLY_LIMIT_TOTAL", 150),
  maxPromptChars: int("MAX_PROMPT_CHARS", 1500),
  maxInputBytes: 20 * 1024 * 1024,
  resultTtlMinutes: int("RESULT_TTL_MINUTES", 60),
};
