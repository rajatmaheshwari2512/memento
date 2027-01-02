export const PROMPT = [
  "Does this photo show nudity, meaning a person with exposed female breasts, exposed genitals or exposed buttocks?",
  "A shirtless man, swimwear, underwear, a clothed person, or a photo with no person is not nudity.",
  "Answer with one word: yes or no.",
].join(" ");

export const ASK = { temperature: 0, max_tokens: 3, logprobs: true, top_logprobs: 10 } as const;

export const YES_ABOVE = 0.5;

export const FAILED_TRIES = 3;

export const ASK_TIMEOUT_MS = 5 * 60_000;

export const NUDENET_MODELS = "nudenet-3.4 320n+640m";
