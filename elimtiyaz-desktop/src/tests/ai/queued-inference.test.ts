import { afterEach, expect, it, vi } from "vitest";
import { executeOpenAIStream } from "../../ai/streaming/stream-client";
const ok = () => new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n');
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("queues settings behind chat, including a full Retry-After minute", async () => {
  vi.useFakeTimers();
  const post = vi.fn().mockResolvedValueOnce(new Response("", {status:429, headers:{"Retry-After":"60"}})).mockImplementation(ok);
  vi.stubGlobal("fetch", post);
  const chat = executeOpenAIStream("minute", {}, {model:"chat"}, {});
  const test = executeOpenAIStream("minute", {}, {model:"probe"}, {probe:true});
  await vi.advanceTimersByTimeAsync(59999);
  expect(post).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await Promise.all([chat, test]);
  expect(post.mock.calls.map(([,init]) => JSON.parse(init.body).model)).toEqual(["chat","chat","probe"]);
});

it("cancels queued work before it reaches the network", async () => {
  let end!: (r:Response) => void;
  const post = vi.fn(() => new Promise<Response>(r => { end = r; }));
  vi.stubGlobal("fetch", post);
  const first = executeOpenAIStream("cancel", {}, {}, {});
  const stop = new AbortController();
  const second = executeOpenAIStream("cancel", {}, {}, {}, stop.signal);
  stop.abort();
  await expect(second).rejects.toMatchObject({name:"AbortError"});
  end(ok());
  await first;
  expect(post).toHaveBeenCalledTimes(1);
});

it("distinguishes reasoning-only connectivity from a usable chat answer", async () => {
  vi.stubGlobal("fetch", () => new Response('data: {"choices":[{"delta":{"reasoning":"work"}}]}\ndata: {"choices":[{"delta":{},"finish_reason":"length"}]}\n'));
  await expect(executeOpenAIStream("probe", {}, {}, {probe:true})).resolves.toMatchObject({fullContent:""});
  await expect(executeOpenAIStream("probe", {}, {}, {})).rejects.toThrow("Limite de sortie");
});

it("never replays a stream that already emitted text", async () => {
  const post = vi.fn(() => new Response('data: {"choices":[{"delta":{"content":"first"}}]}\ndata: {"error":{"code":429}}\n'));
  vi.stubGlobal("fetch", post);
  const onDelta = vi.fn();
  await expect(executeOpenAIStream("partial", {}, {}, {onDelta})).rejects.toThrow("HTTP 429");
  expect(onDelta).toHaveBeenCalledWith("first");
  expect(post).toHaveBeenCalledTimes(1);
});

it("queues a retry for a provider quota error inside HTTP 200 before any output", async () => {
  vi.useFakeTimers();
  const post = vi.fn().mockResolvedValueOnce(new Response('data: {"error":{"code":429}}\n')).mockImplementation(ok);
  vi.stubGlobal("fetch", post);
  const response = executeOpenAIStream("early", {}, {}, {});
  await vi.advanceTimersByTimeAsync(59999);
  expect(post).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await expect(response).resolves.toMatchObject({fullContent: "OK"});
  expect(post).toHaveBeenCalledTimes(2);
});

it("accepts a completed reasoning-only Qwen stream only for settings", async () => {
  vi.stubGlobal("fetch", () => new Response('data: {"choices":[{"delta":{"reasoning_content":"thinking"}}]}\ndata: [DONE]\n'));
  await expect(executeOpenAIStream("qwen", {}, {}, {probe:true})).resolves.toMatchObject({fullContent:""});
  await expect(executeOpenAIStream("qwen", {}, {}, {})).rejects.toThrow("incomplète");
});
