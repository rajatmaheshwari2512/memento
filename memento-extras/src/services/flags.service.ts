import { config } from "../config.ts";
import { NUDITY_SWITCH } from "../constants/flags.constants.ts";
import { immediately } from "../db/database.ts";
import { RULES, valid } from "../schemas/flags.schema.ts";
import { removeFlag, saveFlag, storedFlags } from "./repositories/flags.repository.ts";
import { recordNuditySwitch } from "./repositories/nudity.repository.ts";
import type { FlagChange, Flags, FlagsAndDefaults, FlagUpdate } from "../types/flags.types.ts";

export function defaultFlags(): Flags {
  return {
    gemini: {
      enabled: true,
      tools: true,
      allow4k: true,
      dailyLimitPerUser: config.dailyLimitPerUser,
      monthlyLimitTotal: config.monthlyLimitTotal,
    },
    themedMemories: { enabled: true, topics: false, peopleAndCalendar: false },
    creations: { enabled: true },
    nudityFilter: { enabled: false },
    liveAlbums: { enabled: true },
    askPhotos: { enabled: true, trainedReader: true, places: true },
    captions: { enabled: true },
    adjust: { enabled: true },
    reduceNoise: { enabled: true },
    storageSaver: { enabled: false },
  };
}

function read(flags: Flags, key: string): unknown {
  const [group, name] = key.split(".") as [string, string];
  return (flags as unknown as Record<string, Record<string, unknown>>)[group]![name];
}

function write(flags: Flags, key: string, value: unknown): void {
  const [group, name] = key.split(".") as [string, string];
  (flags as unknown as Record<string, Record<string, unknown>>)[group]![name] = value;
}

export function getFlags(): Flags {
  const flags = defaultFlags();
  for (const row of storedFlags()) {
    const rule = RULES[row.key];
    if (!rule) continue;
    let value: unknown;
    try {
      value = JSON.parse(row.value);
    } catch {
      continue;
    }
    if (valid(rule, value)) write(flags, row.key, value);
  }
  return flags;
}

export function flagsAndDefaults(): FlagsAndDefaults {
  return { flags: getFlags(), defaults: defaultFlags() };
}

export function setFlags(updates: FlagUpdate[], adminUserId: string): FlagChange[] {
  const before = getFlags();
  const defaults = defaultFlags();
  const changes: FlagChange[] = [];
  immediately(() => {
    for (const { key, value } of updates) {
      if (read(before, key) !== value) {
        changes.push({ key, from: read(before, key), to: value });
        if (key === NUDITY_SWITCH) recordNuditySwitch(value === true);
      }
      if (read(defaults, key) === value) removeFlag(key);
      else saveFlag(key, value, adminUserId);
    }
  });
  return changes;
}
