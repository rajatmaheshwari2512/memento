// Every setting an admin may change, its allowed values, and how it's shown.

import { GEMINI_SECTION } from "../constants/flags.constants.ts";
import type { FlagUpdate, Rule, Setting } from "../types/flags.types.ts";
import { HttpError } from "../utils/http-error.ts";

// Every setting an admin may change, as "group.name". Anything else is refused.
export const RULES: Record<string, Rule> = {
  "gemini.enabled": {
    kind: "boolean", section: GEMINI_SECTION, title: "Enable Gemini AI edits",
    subtitle: "AI Edit on the web and in the app. Off hides it; saved edits stay.",
  },
  "gemini.tools": {
    kind: "boolean", section: GEMINI_SECTION, title: "Enable AI tools: presets and highlighting",
    subtitle: "Preset edits (Unblur, Enhance, Better sky…) and brushing over an area to edit just that part. Each costs like an AI edit.",
  },
  "gemini.allow4k": {
    kind: "boolean", section: GEMINI_SECTION, title: "Allow full quality (4K)",
    subtitle: "Edits phone photos at 4K (about ₹12 each). Off: 2K (about ₹5).",
  },
  "gemini.dailyLimitPerUser": {
    kind: "int", min: 0, max: 1000, section: GEMINI_SECTION, title: "AI edits per person per day",
    subtitle: "Resets at midnight. Memento admin can set a different limit for one person.",
  },
  "gemini.monthlyLimitTotal": {
    kind: "int", min: 0, max: 10000, section: GEMINI_SECTION, title: "AI edits per month, everyone together",
    subtitle: "Caps the monthly Gemini bill.",
  },
  "liveAlbums.enabled": {
    kind: "boolean", section: "Live Albums", title: "Enable live albums",
    subtitle: "Albums that fill themselves with photos of chosen people. Off: they stay as normal albums.",
  },
  "askPhotos.enabled": {
    kind: "boolean", section: "Ask Photos", title: "Enable Ask Photos",
    subtitle: "Search by asking a question. Nothing leaves our servers.",
  },
  "askPhotos.trainedReader": {
    kind: "boolean", section: "Ask Photos", title: "Read questions with the trained model",
    subtitle: "A small model picks out people, dates and places in English and Hinglish questions. Off: Immich's own search.",
  },
  "askPhotos.places": {
    kind: "boolean", section: "Ask Photos", title: "Understand places",
    subtitle: "\"Last time in Goa\" shows photos taken in Goa first. Needs the trained model.",
  },
  "themedMemories.enabled": {
    kind: "boolean", section: "Memories", title: "Make themed memories",
    subtitle: "Spotlights, Best of last month, trips and big days, each morning, for people who turn them on.",
  },
  "themedMemories.topics": {
    kind: "boolean", section: "Memories", title: "More memory themes",
    subtitle: "Memories from what's in the photos (food, pets, scenery and more), at least every 2 days.",
  },
  "themedMemories.peopleAndCalendar": {
    kind: "boolean", section: "Memories", title: "People and calendar memories",
    subtitle: "People over the years and together, best moments, seasons, the year, Diwali and Holi.",
  },
  "creations.enabled": {
    kind: "boolean", section: "Memories", title: "Make collages, recap videos, animations and cinematic photos",
    subtitle: "Once a week, from the week's best memory, saved to the person's library.",
  },
  "captions.enabled": {
    kind: "boolean", section: "Captions for new photos", title: "Caption new photos at night",
    subtitle: "A small model on this server describes new photos, so Ask can find them. Captions stay when off.",
  },
  "adjust.enabled": {
    kind: "boolean", section: "Editing", title: "Enable Adjust: sliders, filters and straighten",
    subtitle: "Edits on your own device, saved as a copy next to the original.",
  },
  "reduceNoise.enabled": {
    kind: "boolean", section: "Videos", title: "Reduce noise for videos",
    subtitle: "Cleans up wind, traffic and hum in your videos' sound, saved as a copy.",
  },
  "storageSaver.enabled": {
    kind: "boolean", section: "Backup", title: "Enable Storage saver",
    subtitle: "Lets each person back up smaller copies from the phone app: 1080p, or 2K with Storage saver, high.",
  },
};

// The settings an admin may change, in display order, with their labels and limits.
export function settingsList(): Setting[] {
  return Object.entries(RULES).map(([key, rule]) => ({ key, ...rule }));
}

export function valid(rule: Rule, value: unknown): boolean {
  if (rule.kind === "boolean") return typeof value === "boolean";
  return typeof value === "number" && Number.isInteger(value) && value >= rule.min && value <= rule.max;
}

// Whether `value` is allowed for the setting `key`.
export function validSetting(key: string, value: unknown): boolean {
  const rule = RULES[key];
  return rule !== undefined && valid(rule, value);
}

// An admin's changes, e.g. { gemini: { enabled: false } }: every setting known and every value in range, or nothing is changed.
export function parseFlagChanges(patch: Record<string, unknown>): FlagUpdate[] {
  const updates: FlagUpdate[] = [];
  for (const [group, values] of Object.entries(patch)) {
    if (typeof values !== "object" || values === null || Array.isArray(values)) {
      throw new HttpError(400, `Unknown setting: ${group}.`);
    }
    for (const [name, value] of Object.entries(values)) {
      const key = `${group}.${name}`;
      const rule = RULES[key];
      if (!rule) throw new HttpError(400, `Unknown setting: ${key}.`);
      if (!valid(rule, value)) {
        throw new HttpError(
          400,
          rule.kind === "boolean" ? `${key} must be on or off.` : `${key} must be a whole number from ${rule.min} to ${rule.max}.`,
        );
      }
      updates.push({ key, value });
    }
  }
  return updates;
}
