import { existsSync, readFileSync } from "node:fs";
import {
  ASK, MAX_REMOVALS_PER_RUN, MEMORY_GUARD_SQL, MEMORY_REMOVE_SQL, PENDING_REMOVE_BEFORE_SHOW_MS, PROMPT, YES_ABOVE,
} from "../constants/nudity.constants.ts";
import { getFlags } from "./flags.service.ts";
import { statesOf } from "./repositories/nudity.repository.ts";
import type { MemoryAsset, MemoryRemovals, NudityAnswer, NudityReply, NudityState, TopLogprob } from "../types/nudity.types.ts";
import { isUuid } from "../utils/http-error.ts";

export function nudityFilterOn(): boolean {
  return getFlags().nudityFilter.enabled;
}

export function splitChecked<T extends { id: string }>(items: T[], neverChecked = new Set<string>()): { kept: T[]; unchecked: number } {
  if (items.length === 0 || !nudityFilterOn()) return { kept: items, unchecked: 0 };
  const states = statesOf(items.map((i) => i.id));
  const state = (i: T) => states.get(i.id);
  const waiting = (i: T) => !neverChecked.has(i.id) && (state(i) === undefined || state(i) === "candidate");
  return { kept: items.filter((i) => state(i) === "clear"), unchecked: items.filter(waiting).length };
}

export function keepChecked<T extends { id: string }>(items: T[]): T[] {
  return splitChecked(items).kept;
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

export function readMemoryAssets(file: string): MemoryAsset[] {
  const rows: MemoryAsset[] = [];
  if (!existsSync(file)) return rows;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const [memoryId, assetId, createdAt, showAt] = line.split("\t").map((s) => s.trim());
    const created = Date.parse(createdAt ?? "");
    if (!isUuid(memoryId) || !isUuid(assetId) || Number.isNaN(created)) continue;
    rows.push({ memoryId, assetId, createdAt: created, showAt: showAt ? Date.parse(showAt) : 0 });
  }
  return rows;
}

export function memoryRemovals(
  rows: MemoryAsset[], now: number, onSince: string, states: Map<string, NudityState>, creations: Set<string>,
): MemoryRemovals {
  const since = Date.parse(onSince);
  const keptOut: MemoryAsset[] = [];
  const unchecked: MemoryAsset[] = [];
  for (const r of rows) {
    if (r.createdAt < since || creations.has(r.assetId)) continue;
    const state = states.get(r.assetId);
    if (state === "kept_out" || state === "failed") keptOut.push(r);
    else if (state !== "clear" && !(r.showAt > now + PENDING_REMOVE_BEFORE_SHOW_MS)) unchecked.push(r);
  }
  const all = [...keptOut, ...unchecked];
  return { listed: rows.length, removing: all.slice(0, MAX_REMOVALS_PER_RUN), left: Math.max(0, all.length - MAX_REMOVALS_PER_RUN) };
}

export function removalScript(removing: MemoryAsset[], dryRun: boolean): string {
  return [
    "BEGIN;",
    MEMORY_GUARD_SQL,
    'CREATE TEMP TABLE memento_remove ("memoryId" uuid, "assetId" uuid) ON COMMIT DROP;',
    "COPY memento_remove FROM STDIN;",
    ...removing.filter((r) => isUuid(r.memoryId) && isUuid(r.assetId)).map((r) => `${r.memoryId}\t${r.assetId}`),
    "\\.",
    MEMORY_REMOVE_SQL,
    dryRun ? "ROLLBACK;" : "COMMIT;",
    "",
  ].join("\n");
}
