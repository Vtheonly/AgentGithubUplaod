import type { AIChatMessage } from "./model";

export const QUERY_LIMIT = 8_000;
export const RESPONSE_LIMIT = 24_000;
export const TOOL_ARGUMENT_LIMIT = 8_192;
export const CALL_LIMIT = 4;
export const SHORTEN_QUERY =
  "Question trop longue. Envoyez une question à la fois, avec les filtres nécessaires (8 000 caractères maximum).";

// Bound the renderer and disk separately from what the provider sees. Keep
// complete artifacts for the UI, never a partial JSON export.
export function recentMessages(messages: readonly AIChatMessage[]): AIChatMessage[] {
  const kept: AIChatMessage[] = [];
  let left = 600_000;
  for (const m of messages.slice(-60).reverse()) {
    if (
      !m ||
      typeof m.id !== "string" ||
      !["user", "assistant", "tool"].includes(m.role) ||
      !(m.content === null || typeof m.content === "string")
    )
      continue;
    const cost = JSON.stringify(m).length;
    // One oversized attachment must not evict the question it answers.
    if (cost > left) {
      if (m.role === "tool") continue;
      break;
    }
    kept.push(m);
    left -= cost;
  }
  return kept.reverse();
}

// Tool JSON can include hundreds of spreadsheet rows and a duplicate SVG
// dataset. Never send the attachment. Preserve valid JSON and mark samples.
export function summarizeTool(raw: string, limit: number): string {
  const omitted = '{"truncated":true,"message":"Résultat volumineux. Affinez la demande."}';
  if (raw.length > 1_000_000) return omitted;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object") return raw.length <= limit ? raw : omitted;
    if (!Array.isArray(value)) delete value.artifact;
    const exact = JSON.stringify(value);
    if (exact.length <= limit) return exact;
    const summary: Record<string, unknown> = { truncated: true };
    const entries = Array.isArray(value) ? [["rows", value] as const] : Object.entries(value);
    for (const [key, item] of entries.slice(0, 40)) {
      if (key === "truncated") continue;
      if (Array.isArray(item)) summary[key + "_count"] = item.length;
      else if (typeof item !== "object" && String(item).length <= 250) summary[key] = item;
      if (JSON.stringify(summary).length > limit) return omitted;
    }
    for (const [key, item] of entries.slice(0, 40)) {
      if (!Array.isArray(item)) continue;
      const sample: unknown[] = [];
      summary[key] = sample;
      for (const row of item.slice(0, 5)) {
        sample.push(row);
        if (JSON.stringify(summary).length > limit) {
          sample.pop();
          break;
        }
      }
      if (!sample.length) delete summary[key];
    }
    return JSON.stringify(summary).length <= limit ? JSON.stringify(summary) : omitted;
  } catch {
    return omitted;
  }
}

export function wireContext(system: string, conversation: readonly AIChatMessage[], small: boolean) {
  // Retain the full current request. Older turns are text only, never
  // orphaned tool results, stale approvals or old provider errors.
  let start = conversation.length - 1;
  while (start >= 0 && conversation[start].role !== "user") start--;
  if (start < 0) throw Error("Posez une question pour commencer.");
  const question = conversation[start].content ?? "";
  if (question.length > QUERY_LIMIT) throw Error(SHORTEN_QUERY);
  const previous = conversation
    .slice(Math.max(0, start - 30), start)
    .filter(
      (m) =>
        (m.role === "user" || m.role === "assistant") &&
        m.content &&
        !m.toolCalls &&
        !m.id.startsWith("ast-error-"),
    )
    .slice(small ? -2 : -6)
    .map((m) => {
      const text = m.content!;
      const limit = small ? 180 : 600;
      // Keep trailing filters and conclusions, marking any omission.
      return { role: m.role, content: text.length <= limit ? text :
        text.slice(0, limit / 2) + " […] " + text.slice(-limit / 2) };
    });
  const messages: {
    role: string;
    content: string | null;
    tool_calls?: AIChatMessage["toolCalls"];
    tool_call_id?: string;
    name?: string;
  }[] = [{ role: "system", content: system }, ...previous, { role: "user", content: question }];
  // Drop complete exchanges only. A tool response and its assistant call
  // must travel together, including when there are parallel calls.
  const groups: (typeof messages)[] = [];
  for (const m of conversation.slice(start + 1)) {
    if (m.role === "assistant" && m.toolCalls?.length) {
      groups.push([{ role: "assistant", content: null, tool_calls: m.toolCalls }]);
    } else if (m.role === "tool" && groups.length) {
      groups[groups.length - 1].push({
        role: "tool",
        content: summarizeTool(m.content ?? "", small ? 550 : 1800),
        name: m.name,
        tool_call_id: m.toolCallId,
      });
    }
  }
  // Budget serialized messages together. Leave room for schemas and output
  // separately in the runtime. The latest question is never shortened.
  const encoder = new TextEncoder();
  const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length;
  let budget = Math.max(small ? 3500 : 6000, (small ? 8500 : 17500) - bytes(messages));
  const kept: typeof messages = [];
  for (const group of groups.reverse()) {
    if (group.length !== (group[0].tool_calls?.length ?? 0) + 1) continue;
    const ids = new Set(group[0].tool_calls?.map(call => call.id));
    if (group.slice(1).some(m => !m.tool_call_id || !ids.delete(m.tool_call_id)) || ids.size) continue;
    let size = bytes(group);
    if (size > budget && !kept.length) {
      // Preserve call IDs and all parallel results. Only compact the outbound
      // copy after execution. Original arguments and exports stay local.
      group[0].tool_calls = group[0].tool_calls?.map(call => ({
        ...call, function: { ...call.function,
          arguments: summarizeTool(call.function.arguments || "{}", 200) },
      }));
      for (const result of group.slice(1)) {
        result.content = summarizeTool(result.content ?? "", small ? 240 : 480);
      }
      size = bytes(group);
    }
    if (size > budget) {
      if (!kept.length) throw Error("Résultat trop volumineux. Précisez un filtre ou une période.");
      break;
    }
    budget -= size;
    kept.unshift(...group);
    if (small) break;
  }
  return messages.concat(kept);
}
