export type NudityAnswer = { word: string; pYes: number };

export type TopLogprob = { token?: unknown; logprob?: unknown };

export type NudityReply = {
  choices?: { message?: { content?: unknown }; logprobs?: { content?: { top_logprobs?: TopLogprob[] }[] } }[];
};
