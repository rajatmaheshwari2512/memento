import { request } from '#lib/ai-edit/ai-edit-api.ts';
import type { searchSmartQuery } from '#lib/queries/search.query.ts';
import type { AssetResponseDto, SearchResponseDto } from '@immich/sdk';
import { infiniteQueryOptions } from '@tanstack/svelte-query';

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

export type AskPage = SearchResponseDto & { understood: AskUnderstood };

// Typed as Immich's smart search query, so the search page can use it in that one's place.
export const askPhotosQuery = (question: string, language: string) =>
  infiniteQueryOptions({
    queryKey: ['search', 'ask', { question, language }],
    queryFn: async ({ pageParam }): Promise<AskPage> => {
      const { understood, assets, nextCursor } = await askPhotos(question, language, pageParam);
      return { understood, assets: { count: assets.length, items: assets, nextCursor, nextPage: null } };
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ assets }) => assets.nextCursor ?? undefined,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    meta: { error: { toast: 'loading_search_results_failed' } },
  }) as unknown as ReturnType<typeof searchSmartQuery>;
