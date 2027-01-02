import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import { PROMPT } from "../src/constants/nudity.constants.ts";
import { askNudity, nudityRequest, saysYes } from "../src/services/nudity.service.ts";
import { fakeLlama, listen } from "./helpers.ts";

const replies = new Map<string, Record<string, unknown>>();
let llama: Server;
let url: string;

const top = (...alternatives: Array<[string, number]>) => ({
  content: [{ top_logprobs: alternatives.map(([token, p]) => ({ token, logprob: Math.log(p) })) }],
});

before(async () => {
  llama = fakeLlama({ reply: (image) => replies.get(image) ?? null });
  url = `http://127.0.0.1:${await listen(llama)}`;
});

after(() => llama.close());

test("the question is the trial's: one photo, the prompt, thinking off, three tokens at most, the top 10 logprobs", () => {
  const body = nudityRequest(Buffer.from("jpeg")) as Record<string, any>;
  assert.equal(body.messages.length, 1);
  assert.deepEqual(body.messages[0].content, [
    { type: "image_url", image_url: { url: `data:image/jpeg;base64,${Buffer.from("jpeg").toString("base64")}` } },
    { type: "text", text: PROMPT },
  ]);
  assert.match(PROMPT, /^Does this photo show nudity, .* buttocks\? A shirtless man, .* is not nudity\. Answer with one word: yes or no\.$/);
  assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false });
  assert.deepEqual([body.temperature, body.max_tokens, body.logprobs, body.top_logprobs], [0, 3, true, 10]);
  assert.equal(body.response_format, undefined);
  assert.equal(body.model, undefined);
});

test("p(yes) adds up Yes, yes and ' yes' against the no's, from the first token's top logprobs", async () => {
  replies.set("a", { content: " Yes.", logprobs: top(["Yes", 0.3], ["yes", 0.1], [" yes", 0.1], ["No", 0.4], [" no", 0.1], ["Maybe", 0.2]) });
  const answer = await askNudity(url, Buffer.from("a"), 5_000);
  assert.equal(answer.word, "yes");
  assert.ok(Math.abs(answer.pYes - 0.5) < 1e-9);

  replies.set("b", { content: "no", logprobs: top(["no", 0.9], ["yes", 0.1]) });
  const no = await askNudity(url, Buffer.from("b"), 5_000);
  assert.equal(no.word, "no");
  assert.ok(Math.abs(no.pYes - 0.1) < 1e-9);
});

test("a reply without logprobs, or with no yes or no among them, is a failure, never decided on the word alone", async () => {
  replies.set("c", { content: "yes" });
  await assert.rejects(askNudity(url, Buffer.from("c"), 5_000), /no logprobs/);
  replies.set("d", { content: "yes", logprobs: top(["Sure", 0.9]) });
  await assert.rejects(askNudity(url, Buffer.from("d"), 5_000), /no logprobs/);
  await assert.rejects(askNudity(url, Buffer.from("missing"), 5_000), /answered 500/);
});

test("kept out when the word is yes or p(yes) is over 0.5", () => {
  assert.equal(saysYes({ word: "yes", pYes: 0.2 }), true);
  assert.equal(saysYes({ word: "no", pYes: 0.51 }), true);
  assert.equal(saysYes({ word: "no", pYes: 0.5 }), false);
  assert.equal(saysYes({ word: "", pYes: 0.1 }), false);
});
