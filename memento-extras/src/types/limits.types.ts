export type Usage = {
  today: { used: number; limit: number };
  thisMonth: { used: number; limit: number; estimatedCostUsd: number };
};

export type PersonUsage = { userId: string; today: number; thisMonth: number; costUsd: number; dailyLimit: number; ownDailyLimit: number | null };

export type EveryonesUsage = { users: PersonUsage[]; month: { used: number; limit: number; costUsd: number }; defaultDailyLimit: number };

export type EditTotals = { count: number; costUsd: number };

export type PersonEditTotals = { userId: string; today: number; thisMonth: number; costUsd: number };

export type NewEdit = { id: string; userId: string; assetId: string; day: string; model: string; promptChars: number };
