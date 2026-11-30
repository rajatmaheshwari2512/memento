import { config } from "../config.ts";
import { immediately } from "../db/database.ts";
import { getFlags } from "./flags.service.ts";
import {
  addReservedEdit, editsBetween, editsByPerson, editsOn, finishEdit, ownDailyLimit, ownDailyLimits, removeOwnDailyLimit,
  saveOwnDailyLimit,
} from "./repositories/limits.repository.ts";
import type { EveryonesUsage, Usage } from "../types/limits.types.ts";
import { dayIn } from "../utils/local-date.ts";

function today(): { day: string; monthFrom: string; monthTo: string } {
  const day = dayIn(new Date(), config.timeZone);
  return { day, monthFrom: `${day.slice(0, 7)}-01`, monthTo: `${day.slice(0, 7)}-31` };
}

const usd = (amount: number) => Math.round(amount * 100) / 100;

export function usage(userId: string): Usage {
  const { day, monthFrom, monthTo } = today();
  const month = editsBetween(monthFrom, monthTo);
  const { dailyLimitPerUser, monthlyLimitTotal } = getFlags().gemini;
  return {
    today: { used: editsOn(userId, day), limit: ownDailyLimit(userId) ?? dailyLimitPerUser },
    thisMonth: { used: month.count, limit: monthlyLimitTotal, estimatedCostUsd: usd(month.costUsd) },
  };
}

export function everyonesUsage(): EveryonesUsage {
  const { day, monthFrom, monthTo } = today();
  const rows = editsByPerson(day, monthFrom, monthTo);
  const own = ownDailyLimits();
  const { dailyLimitPerUser, monthlyLimitTotal } = getFlags().gemini;
  const byUser = new Map(rows.map((r) => [r.userId, r]));
  const users = [...new Set([...byUser.keys(), ...own.keys()])].map((userId) => {
    const row = byUser.get(userId);
    return {
      userId, today: row?.today ?? 0, thisMonth: row?.thisMonth ?? 0, costUsd: usd(row?.costUsd ?? 0),
      dailyLimit: own.get(userId) ?? dailyLimitPerUser, ownDailyLimit: own.get(userId) ?? null,
    };
  });
  const total = rows.reduce((sum, r) => ({ used: sum.used + r.thisMonth, cost: sum.cost + r.costUsd }), { used: 0, cost: 0 });
  return { users, month: { used: total.used, limit: monthlyLimitTotal, costUsd: usd(total.cost) }, defaultDailyLimit: dailyLimitPerUser };
}

export function setOwnDailyLimit(userId: string, dailyEdits: number | null, adminUserId: string): void {
  if (dailyEdits === null) removeOwnDailyLimit(userId);
  else saveOwnDailyLimit(userId, dailyEdits, adminUserId);
}

// Returns null if a slot was reserved, or the reason it wasn't. `model`: the provider's, recorded
// with the edit.
export function reserve(id: string, userId: string, assetId: string, promptChars: number, model: string): string | null {
  const { day } = today();
  return immediately(() => {
    const now = usage(userId);
    if (now.today.used >= now.today.limit) return `You've reached today's limit of ${now.today.limit} AI edits. It resets at midnight.`;
    if (now.thisMonth.used >= now.thisMonth.limit) return `This server's monthly limit of ${now.thisMonth.limit} AI edits is used up.`;
    addReservedEdit({ id, userId, assetId, day, model, promptChars });
    return null;
  });
}

export function finish(id: string, ok: boolean, durationMs: number, costUsd: number): void {
  finishEdit(id, ok ? "done" : "failed", ok ? costUsd : 0, durationMs);
}
