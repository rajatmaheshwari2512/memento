import { request } from '#lib/ai-edit/ai-edit-api.ts';

export type MemoryLabel = { memoryId: string; label: string };

export type MemorySettings = { enabled: boolean; creations: boolean; pausedReason: string | null };

export const getMemoryLabels = () => request<{ memories: MemoryLabel[] }>('GET', '/memories/labels', undefined, 10_000);

export const getMemorySettings = () => request<MemorySettings>('GET', '/memories/settings');

// Turning `enabled` on makes a key in the person's name in Immich.
export const updateMemorySettings = (change: Partial<Pick<MemorySettings, 'enabled' | 'creations'>>) =>
  request<MemorySettings>('PUT', '/memories/settings', change);
