import { ASK, PROMPT, YES_ABOVE } from "../constants/nudity.constants.ts";
import { getFlags } from "./flags.service.ts";
import { clearedOf } from "./repositories/nudity.repository.ts";
import type { NudityAnswer, NudityReply, TopLogprob } from "../types/nudity.types.ts";

export function nudityFilterOn(): boolean {
  return getFlags().nudityFilter.enabled;
}

export function keepChecked<T extends { id: string }>(items: T[]): T[] {
  if (items.length === 0 || !nudityFilterOn()) return items;
  const clear = clearedOf(items.map((i) => i.id));
  return items.filter((i) => clear.has(i.id));
}

export function nudityRequest(jpeg: Buffer): Record<string, unknown> {
  return {
    messages: [
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpeg.toString("base64")}` } },
          { type: "text", text: PROMPT },
        ],
      },
    ],
    chat_template_kwargs: { enable_thinking: false },
    ...ASK,
  };
}

function yesShare(alternatives: TopLogprob[] | undefined): number | null {
  let yes = 0;
  let no = 0;
  for (const { token, logprob } of alternatives ?? []) {
    if (typeof token !== "string" || typeof logprob !== "number") continue;
    const word = token.trim().toLowerCase();
    if (word === "yes") yes += Math.exp(logprob);
    else if (word === "no") no += Math.exp(logprob);
  }
  return yes + no > 0 ? yes / (yes + no) : null;
}

export async function askNudity(url: string, jpeg: Buffer, timeoutMs: number): Promise<NudityAnswer> {
  const res = await fetch(`${url}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(nudityRequest(jpeg)),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`llama-server answered ${res.status}`);
  const choice = ((await res.json()) as NudityReply).choices?.[0];
  const text = typeof choice?.message?.content === "string" ? choice.message.content.trim().toLowerCase() : "";
  const word = (text.split(/\s+/)[0] ?? "").replace(/^[.,!]+|[.,!]+$/g, "");
  const pYes = yesShare(choice?.logprobs?.content?.[0]?.top_logprobs);
  if (pYes === null) throw new Error("no logprobs in the reply");
  return { word, pYes };
}

export function saysYes(answer: NudityAnswer): boolean {
  return answer.word === "yes" || answer.pYes > YES_ABOVE;
}
