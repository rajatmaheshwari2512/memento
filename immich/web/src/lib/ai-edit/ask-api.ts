import { request } from '#lib/ai-edit/ai-edit-api.ts';
import type { AssetResponseDto } from '@immich/sdk';

export type AskUnderstood = {
  text: string;
  people: Array<{ id: string; name: string }>;
  dates: { label: string } | null;
  place: { name: string; kind: 'city' | 'state' | 'country' } | null;
  type: 'IMAGE' | 'VIDEO' | null;
  favorite: boolean;
  order: 'newest' | 'oldest' | null;
  hints: string[];
};

export type AskResult = { understood: AskUnderstood; assets: AssetResponseDto[]; nextCursor: string | null };

// "Last December" and "today" are read in this browser's time zone.
export const askPhotos = (question: string, language: string, cursor?: string) =>
  request<AskResult>('POST', '/ask', {
    question,
    language,
    timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...(cursor && { cursor }),
  });
