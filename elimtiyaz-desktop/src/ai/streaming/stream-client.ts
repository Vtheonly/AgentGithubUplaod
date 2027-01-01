// ============================================================================
// FILE: elimtiyaz-desktop/src/ai/streaming/stream-client.ts
// ============================================================================
/**
 * Streaming SSE client for OpenAI-compatible chat completions
 * (T-260, 39th session — the Agentic AI Architecture).
 *
 * A low-latency, browser-native Server-Sent-Events consumer that adheres to
 * the Groq / OpenAI streaming format (`stream: true`): it reconstitutes
 * chunked text deltas into the full assistant message AND reassembles
 * fragmented `tool_calls` (Groq streams tool-call arguments as many small
 * `function.arguments` fragments indexed by `tc.index`) into complete
 * `AIToolCall[]` objects.
 *
 * Used by:
 *   - the agent runtime loop (./agent-runtime.ts) — multi-turn reasoning;
 *   - the BYOK LLM adapter (src/ai/llm-adapter.ts) —
 *     single-shot feature requests upgraded to streaming;
 *   - the settings tab inference test (latency probe).
 *
 * jsdom note: fetch streams are unavailable in tests — the test suite feeds
 * a mocked `Response` whose `body` is a ReadableStream built from string
 * chunks, which exercises the exact same parser path.
 */
import { queued } from "./request-queue";
import type { AIToolCall } from "../model";

import { CALL_LIMIT, RESPONSE_LIMIT, TOOL_ARGUMENT_LIMIT } from "../context-budget";

export interface StreamCallbacks {
  onWait?: (text: string) => void;
  /** An inference probe can establish connectivity even if reasoning used the token allowance. */
  probe?: boolean;
  /** Fired for every content delta chunk (the live typing effect). */
  onDelta?: (deltaText: string) => void;
  /** Fired whenever tool-call fragments are (re-)aggregated. */
  onToolCallDelta?: (toolCalls: AIToolCall[]) => void;
}

export interface StreamResult {
  fullContent: string;
  toolCalls: AIToolCall[];
}

/**
 * POST `{ ...body, stream: true }` to `url` and consume the SSE response.
 *
 * T-281 (AI-312, 43rd session): the initial POST now RETRIES transient
 * failures automatically — HTTP 429 (rate limit) and 5xx — with
 * exponential backoff (800ms → 1.6s → …, capped) and `Retry-After`
 * header honouring (both the seconds form and the HTTP-date form).
 * The owner's console showed 5 consecutive Groq 429s with every copilot
 * turn failing: the free-tier limits are per-minute, so an IMMEDIATE
 * retry (the old behavior — none) could never succeed. Retries are
 * aborted instantly when the caller's AbortSignal fires (the copilot's
 * stop button). Non-retryable statuses (400/401/403/404…) still throw
 * immediately, and the exhausted case throws the SAME
 * `HTTP <status>: <body>` shape the runtime's 429 detection reads.
 *
 * `STREAM_RETRY` is exported so tests can shorten/disable the delays
 * (module-import mutation — the same pattern the repo uses for injectable
 * test seams).
 *
 * @param url     chat-completions endpoint
 * @param headers auth headers (Authorization: Bearer …)
 * @param body    request payload (messages/model/temperature/…)
 * @param callbacks live-delta handlers
 * @param signal  optional AbortSignal (user cancels a running stream)
 */
export const STREAM_RETRY = {
  /** Total attempts per call (1 = no retry). */
  maxAttempts: 3,
  rateDelayMs: 60_000,
  /** First backoff delay (ms) — doubled per subsequent attempt. */
  baseDelayMs: 800,
  /** Hard ceiling for one backoff delay (ms). */
  maxDelayMs: 10_000,
  /** Upper jitter bound added to every delay (ms) — desynchronizes bursts. */
  jitterMs: 250,
};

/** Statuses that indicate a TRANSIENT condition worth retrying. */
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

/** Parse a `Retry-After` header (seconds or HTTP-date) into a delay in ms. */
function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const asSeconds = Number(headerValue);
  if (Number.isFinite(asSeconds) && asSeconds >= 0) return asSeconds * 1000;
  const asDate = Date.parse(headerValue);
  if (!Number.isNaN(asDate)) return Math.max(0, asDate - Date.now());
  return null;
}

/** Compute the backoff delay for attempt N (1-based). */
function backoffDelayMs(attempt: number, retryAfterMs: number | null): number {
  const raw =
    retryAfterMs ?? STREAM_RETRY.baseDelayMs * 2 ** (attempt - 1);
  const jitter = STREAM_RETRY.jitterMs > 0 ? Math.random() * STREAM_RETRY.jitterMs : 0;
  return retryAfterMs == null ? Math.min(STREAM_RETRY.maxDelayMs, raw + jitter) : raw;
}

/** setTimeout-based sleep that rejects as soon as `signal` aborts. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  if (!signal) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort(): void {
      clearTimeout(timer);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Read the error body defensively (a consumed/locked body must not mask the status). */
async function readErrorText(response: Response): Promise<string> {
  try {
    const reader = response.body?.getReader();
    if (!reader) return "";
    try {
      const chunk = await reader.read();
      return new TextDecoder().decode(chunk.value?.subarray(0, 2048));
    } finally { void reader.cancel().catch(() => undefined); }
  } catch {
    return "";
  }
}

export async function executeOpenAIStream(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  callbacks: StreamCallbacks,
  signal?: AbortSignal,
): Promise<StreamResult> {
  return queued(url, signal, callbacks.onWait, async lane => {
    const wait = async (delay: number) => {
      if (delay <= 0) return;
      const seconds = Math.ceil(delay / 1000);
      if (delay > 120_000) throw Error("HTTP 429: Réessayez dans " + seconds + " s.");
      callbacks.onWait?.("Nouvelle tentative dans environ " + seconds + " s…");
      await sleep(delay, signal);
    };
    if (lane.resumeAt > Date.now()) await wait(lane.resumeAt - Date.now());
    const attempts = { count: 0 };
    for (;;) {
      try {
        return await runStream(url, headers, body, callbacks, signal, wait, lane, attempts);
      } catch (error) {
        // Some routers return HTTP 200 with an SSE quota error. Retry only
        // before the first text or tool fragment and within the same budget.
        if (!(error instanceof EarlyQuotaError) || attempts.count >= STREAM_RETRY.maxAttempts) throw error;
        await wait(lane.resumeAt - Date.now());
      }
    }
  });
}

class EarlyQuotaError extends Error {}

async function runStream(
  url: string, headers: Record<string, string>, body: Record<string, unknown>,
  callbacks: StreamCallbacks, signal: AbortSignal | undefined,
  wait: (delay: number) => Promise<void>, lane: { resumeAt: number }, attempts: { count: number },
): Promise<StreamResult> {
  let response: Response;
  const payload = JSON.stringify({ ...body, stream: true });


  // T-281 (AI-312): transient-retry loop around the INITIAL POST only —
  // once a 200 stream begins, failures are not retryable (partial content
  // was already delivered to the caller's callbacks).
  for (;;) {
    signal?.throwIfAborted();
    callbacks.onWait?.("");
    const attempt = ++attempts.count;
    // T-585 (BUG-056): every connection attempt carries a HARD 120 s cap
    // (AbortSignal.any composes the caller's stop-streaming signal with
    // the per-attempt timeout — Chromium 116+/Node 20+, both satisfied by
    // the Electron 33 runtime). A hung provider never blocks the copilot
    // forever; a legitimately long generation still has its two minutes.
    const timeoutSignal = AbortSignal.timeout(120_000);
    const attemptSignal = signal
      ? AbortSignal.any([signal, timeoutSignal])
      : timeoutSignal;
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: payload,
      signal: attemptSignal,
    });

    if (response.ok || !RETRYABLE_STATUSES.has(response.status)) break;
    const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
    const limited = response.status === 429;
    const delay = backoffDelayMs(attempt, retryAfterMs ?? (limited ? STREAM_RETRY.rateDelayMs : null));
    if (limited && (retryAfterMs !== null || attempt < STREAM_RETRY.maxAttempts)) {
      lane.resumeAt = Date.now() + Math.min(delay, 2_147_483_000);
    }
    if (attempt >= STREAM_RETRY.maxAttempts || delay > 120_000) {
      if (limited && retryAfterMs !== null) {
        void response.body?.cancel().catch(() => undefined);
        throw Error("HTTP 429: Réessayez dans " + Math.ceil(delay / 1000) + " s.");
      }
      break;
    }
    void response.body?.cancel().catch(() => undefined);
    await wait(delay);
  }

  if (!response.ok) {
    const errorText = await readErrorText(response);
    throw new Error(`HTTP ${response.status}: ${errorText}`);
  }

  if (!response.body) {
    throw new Error("Réponse de flux vide du serveur.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let fullContent = "";
  const toolCallsMap = new Map<number, { id: string; name: string; args: string }>();

  let received = 0;
  let argumentSize = 0;
  let finished = false;
  let malformed = false;
  let reasoning = false;
  const oversized = "Réponse trop volumineuse. Demandez un indicateur ou une période plus courte.";
  try {
    while (!finished) {
      const { done, value } = await reader.read();
      received += value?.byteLength ?? 0;
      if (received > 2_000_000) throw Error(oversized);
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop() ?? "";
      if (buffer.length > 65536) throw Error(oversized);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (data === "[DONE]") { finished = true; break; }
        let parsed;
        try { parsed = JSON.parse(data); } catch { malformed = true; continue; }
        if (parsed?.error) {
          if (Number(parsed.error.code) === 429) {
            lane.resumeAt = Date.now() + STREAM_RETRY.rateDelayMs;
            if (!fullContent && !toolCallsMap.size) throw new EarlyQuotaError("HTTP 429: Débit limité.");
            throw Error("HTTP 429: Débit limité pendant la réponse.");
          }
          throw Error("Le fournisseur a interrompu la réponse.");
        }
        const choice = parsed?.choices?.[0];

        const delta = choice?.delta;
        if (typeof delta?.content === "string" && delta.content) {
          if (fullContent.length + delta.content.length > RESPONSE_LIMIT) throw Error(oversized);
          fullContent += delta.content;
          callbacks.onDelta?.(delta.content);
        }
        if (callbacks.probe && (delta?.reasoning || delta?.reasoning_content)) reasoning = true;
        if (choice?.finish_reason === "length") {
          if (callbacks.probe && (fullContent.trim() || reasoning)) return { fullContent, toolCalls: [] };
          throw Error("Limite de sortie du modèle atteinte. Demandez la suite de la réponse.");
        }
        if (!Array.isArray(delta?.tool_calls)) continue;
        for (const tc of delta.tool_calls) {
          const index = tc?.index ?? 0;
          if (!Number.isInteger(index) || index < 0 || index >= CALL_LIMIT) throw Error(oversized);
          const current = toolCallsMap.get(index) ?? { id: "", name: "", args: "" };
          const fragment = tc?.function?.arguments ?? "";
          if (typeof fragment !== "string" || (argumentSize += fragment.length) > TOOL_ARGUMENT_LIMIT) throw Error(oversized);
          if (tc?.id) current.id = tc.id;
          if (tc?.function?.name) current.name = tc.function.name;
          if (typeof current.name !== "string" || typeof current.id !== "string" ||
              current.name.length > 100 || current.id.length > 256) throw Error(oversized);
          current.args += fragment;
          toolCallsMap.set(index, current);
        }
        callbacks.onToolCallDelta?.(Array.from(toolCallsMap.values(), tc => ({
          id: tc.id, type: "function", function: { name: tc.name, arguments: tc.args },
        })));
      }
      if (done) break;
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  if (callbacks.probe && finished && reasoning && !malformed && !toolCallsMap.size) {
    return { fullContent, toolCalls: [] };
  }
  const calls = [...toolCallsMap.values()];
  if ((calls.length && (malformed || calls.some(c => !c.id || !c.name) ||
      new Set(calls.map(c => c.id)).size !== calls.length)) || (!calls.length && !fullContent.trim())) {
    throw Error("Réponse incomplète. Réessayez avec une demande plus précise.");
  }

  const finalToolCalls: AIToolCall[] = Array.from(toolCallsMap.values()).map((tc) => ({
    id: tc.id,
    type: "function",
    function: { name: tc.name, arguments: tc.args },
  }));

  return { fullContent, toolCalls: finalToolCalls };
}
