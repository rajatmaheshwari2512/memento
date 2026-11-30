import { config } from "../config.ts";
import { dayIn, minutesIn } from "../utils/local-date.ts";

export function today(): string {
  return config.memoriesToday || dayIn(new Date(), config.timeZone);
}

export function runTimeReached(now = new Date()): boolean {
  return Boolean(config.memoriesToday) || minutesIn(now, config.timeZone) >= config.memoriesRunAt;
}

export function inQuietHours(now = new Date()): boolean {
  const quiet = config.renderQuietHours;
  if (!quiet) return false;
  const m = minutesIn(now, config.timeZone);
  return quiet.from <= quiet.to ? m >= quiet.from && m < quiet.to : m >= quiet.from || m < quiet.to;
}

export function fitsBeforeQuiet(ms: number, now = new Date()): boolean {
  const quiet = config.renderQuietHours;
  if (!quiet) return true;
  if (inQuietHours(now)) return false;
  const until = (quiet.from - minutesIn(now, config.timeZone) + 24 * 60) % (24 * 60);
  return ms <= until * 60_000;
}

let running = false;
let runDoneOn: string | null = null;

export function memoriesRunning(): boolean {
  return running;
}

export function markRunDone(day: string): void {
  runDoneOn = day;
}

export function rendersMayStart(now = new Date()): boolean {
  if (running || inQuietHours(now)) return false;
  const quiet = config.renderQuietHours;
  const m = minutesIn(now, config.timeZone);
  if (quiet && m >= quiet.to && m < config.memoriesRunAt) return false;
  return config.memoriesCheckSeconds === 0 || !runTimeReached(now) || runDoneOn === today();
}

export async function withRunLock<T>(work: () => Promise<T>): Promise<T | null> {
  if (running) return null;
  running = true;
  try {
    return await work();
  } finally {
    running = false;
  }
}
