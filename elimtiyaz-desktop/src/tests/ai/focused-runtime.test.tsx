import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { mockRepositories, type Repositories } from "../../app/providers/repository-provider";
import { AIAgentRuntime } from "../../ai/agent-runtime";
import { parseToolArtifact, validateChartArtifact } from "../../ai/artifacts";
import { recentMessages, summarizeTool, wireContext } from "../../ai/context-budget";
import { executeOpenAIStream } from "../../ai/streaming/stream-client";
import { FOCUSED_TOOLS, planFocusedRequests } from "../../ai/tools/focused-tools";
import { executeSystemTool } from "../../ai/tools/tool-registry";
import { DEFAULT_AI_PROVIDER_CONFIG, type AIChatMessage } from "../../ai/model";
import { ArtifactRenderer } from "../../ai/ui/artifact-renderer";

const result = <T,>(value: T) => ({ ok: true as const, value });
const repositories = {
  ...mockRepositories,
  dashboard: {
    kpis: async () =>
      result({
        totalStudents: 56,
        totalStaff: 7,
        totalParents: 41,
        outstandingDebt: 900,
        overdueAmount: 300,
        monthlyRevenue: 830,
      }),
    demographics: async () =>
      result({
        grade: [{ label: "A", count: 56 }],
        age: [{ label: "8", count: 56 }],
        gender: [
          { label: "F", count: 32 },
          { label: "M", count: 24 },
        ],
      }),
    revenueLast12Months: async () =>
      result([
        { label: "Sep", amount: 0.1 },
        { label: "Oct", amount: 0.2 },
      ]),
    debtByAging: async () => result([{ bucket: "0_30", amount: 300, debtorCount: 4 }]),
  },
} as unknown as Repositories;

function user(content: string): AIChatMessage {
  return { id: "q", role: "user", timestamp: new Date().toISOString(), content };
}
function ask(query: string, history: AIChatMessage[] = [], key = "") {
  return AIAgentRuntime.runConversationStep({
    config: { ...DEFAULT_AI_PROVIDER_CONFIG, groqApiKey: key },
    repositories,
    conversation: [...history, user(query)],
    onActionProposed: vi.fn(),
    onTextDelta: vi.fn(),
    onToolFinish: vi.fn(),
    onToolStart: vi.fn(),
  });
}
const sse = (delta: unknown) => new Response("data: " + JSON.stringify({ choices: [{ delta }] }));
afterEach(() => vi.unstubAllGlobals());

describe("focused read-only tools", () => {
  it.each<[string, string, number | number[]]>([
    ["Combien d’élèves ?", "count_students", 56],
    ["عدد الأولياء", "count_parents", 41],
    ["Staff count", "count_staff", 7],
    ["Revenus du mois", "current_month_revenue", 830],
    ["Total des créances", "outstanding_balance", 900],
    ["Montant en retard", "past_due_amount", 300],
    ["Graphique des revenus mensuels", "chart_monthly_revenue", [0.1, 0.2]],
    ["Dessine les revenus cumulés", "chart_cumulative_revenue", [0.1, 0.3]],
    ["Students by grade", "chart_students_by_grade", [56]],
    ["Effectifs par âge", "chart_students_by_age", [56]],
    ["التلاميذ حسب الجنس", "chart_students_by_gender", [32, 24]],
    ["Créances par ancienneté", "chart_debt_by_age", [300]],
    ["Débiteurs par ancienneté", "chart_debtors_by_age", [4]],
  ])("%s needs no model", async (q, name, expected) => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const messages = await ask(q);
    expect(fetch).not.toHaveBeenCalled();
    expect(messages[1].name).toBe(name);
    const raw = messages[1].content!;
    if (typeof expected === "number") expect(JSON.parse(raw).value).toBe(expected);
    else expect(parseToolArtifact(raw)).toMatchObject({ series: [{ data: expected }] });
  });

  it("plans complete requests only and refuses unsupported filters", async () => {
    const messages = await ask("Nombre d’élèves et revenus cumulés puis effectifs par âge");
    expect(messages.filter((m) => m.role === "tool").map((m) => m.name)).toEqual([
      "count_students",
      "chart_cumulative_revenue",
      "chart_students_by_age",
    ]);
    for (const q of [
      "Revenus du mois et compare 2023",
      "Revenus mensuels en 2024",
      "Nombre d’élèves sauf A",
    ]) {
      expect(planFocusedRequests(q)).toEqual([]);
    }
    expect(
      JSON.parse(await executeSystemTool("count_students", { grade: "A" }, repositories)),
    ).toHaveProperty("error");
  });

  it("routes every drawer shortcut without a key", () => {
    for (const { function: tool } of FOCUSED_TOOLS) {
      expect(planFocusedRequests(tool.description)).toEqual([tool.name]);
    }
  });

  it("does not fabricate missing values", async () => {
    const bad = {
      ...repositories,
      dashboard: { revenueLast12Months: async () => result([{ label: "Jan", amount: NaN }]) },
    };
    expect(
      JSON.parse(await executeSystemTool("chart_monthly_revenue", {}, bad as unknown as Repositories)),
    ).toHaveProperty("error");
  });

  it("screens the final payment and separates count from the visible sample", async () => {
    const rows = Array.from({ length: 2200 }, (_, i) => ({
      id: String(i),
      parentId: String(i),
      receiptNumber: "R" + i,
      amount: i >= 2150 ? 9000 : 100,
      collectedAt: "2026-01-01",
    }));
    const repos = { ...repositories, payments: { observe: () => ({ get: () => rows }) } };
    const data = JSON.parse(
      await executeSystemTool("detect_anomalies", { scope: "payments" }, repos as unknown as Repositories),
    );
    expect(data).toMatchObject({ screened: 2200, anomaly_count: 50, truncated: true });
    expect(data.artifact.categories).toHaveLength(40);
  });
});

describe("context and stream limits", () => {
  it("breaks repeated work even with a different call ID", async () => {
    const fetch = vi.fn(async () =>
      sse({
        tool_calls: [
          { id: crypto.randomUUID(), index: 0, function: { name: "count_students", arguments: "{}" } },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const messages = await ask("analyse", [], "test");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(messages.filter((m) => m.role === "tool")).toHaveLength(1);
    expect(messages.at(-1)?.content).toContain("répété");
  });

  it("bounds a large history and retries context overflow once with smaller schemas", async () => {
    const history = Array.from({ length: 1000 }, () => user("x".repeat(8000)));
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("context_length_exceeded", { status: 400 }))
      .mockResolvedValueOnce(sse({ content: "OK" }));
    vi.stubGlobal("fetch", fetch);
    const messages = await ask("Analyse mes données", history, "test");
    expect(messages.at(-1)?.content).toBe("OK");
    expect(messages.length).toBeLessThanOrEqual(60);
    expect(JSON.stringify(recentMessages(history)).length).toBeLessThan(600100);
    const bodies = fetch.mock.calls.map(([, init]) => init.body);
    expect(bodies).toHaveLength(2);
    expect(bodies[0].length).toBeLessThan(30000);
    expect(bodies[1].length).toBeLessThan(bodies[0].length);
    expect(JSON.parse(bodies[1]).messages.at(-1).content).toBe("Analyse mes données");
  });
  it("stops on a second overflow and rejects overlong questions before fetching", async () => {
    const fetch = vi.fn(async () => new Response("large", { status: 413 }));
    vi.stubGlobal("fetch", fetch);
    await expect(ask("analyse", [], "test")).rejects.toThrow("Contexte trop long");
    await expect(ask("x".repeat(8001), [], "test")).rejects.toThrow("Question trop longue");
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("marks shortened samples even when the source was complete", () => {
    const raw = JSON.stringify({ truncated: false, rows: Array(200).fill("row") });
    expect(JSON.parse(summarizeTool(raw, 550)).truncated).toBe(true);
  });

  it("keeps complete exchanges only and never replays attachments", () => {
    const raw = JSON.stringify({ artifact: { text: "private" }, rows: Array(500).fill("data") });
    expect(JSON.parse(summarizeTool(raw, 550))).toMatchObject({ rows_count: 500, truncated: true });
    const group: AIChatMessage[] = [
      {
        ...user(""),
        role: "assistant",
        toolCalls: [
          {
            type: "function",
            id: "1",
            function: { name: "export_data", arguments: "{}" },
          },
        ],
      },
      { ...user(raw), role: "tool", toolCallId: "1" },
    ];
    const wire = wireContext("system", [...group, user("now"), ...group, group[0]], true);
    expect(wire.map((m) => m.role)).toEqual(["system", "user", "assistant", "tool"]);
    expect(JSON.stringify(wire)).not.toContain("private");
  });
  it.each([
    {},
    { content: "x".repeat(24001) },
    { tool_calls: [{ index: 4 }] },
    { tool_calls: [{ id: "x", function: { name: "test", arguments: "x".repeat(8193) } }] },
  ])("rejects empty or excessive streams", async (delta) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => sse(delta)),
    );
    await expect(executeOpenAIStream("test", {}, {}, {})).rejects.toThrow();
  });
});

describe("chart fidelity", () => {
  function draw(chartType: string, data: (number | null)[][]) {
    const artifact = validateChartArtifact({
      kind: "chart",
      title: "Test",
      chartType,
      categories: data[0].map((_, i) => String(i)),
      series: data.map((data, i) => ({ name: "S" + i, data })),
    });
    expect(artifact).toBeTruthy();
    const el = document.createElement("div");
    el.innerHTML = renderToStaticMarkup(
      <ArtifactRenderer artifact={artifact!} onDownload={async () => undefined} />,
    );
    return el;
  }
  it("leaves real gaps in lines, fills and exact values", () => {
    const el = draw("area", [[1, 2, null, -1, 2]]);
    expect(el.querySelectorAll("polyline")).toHaveLength(2);
    expect(el.querySelectorAll("polygon")).toHaveLength(2);
    expect(el.querySelectorAll("td")[2].textContent).toBe("—");
  });
  it("shows signed bars for every series", () => {
    const bars = draw("bar", [[-2], [2]]).querySelectorAll("rect[fill-opacity]");
    expect(bars).toHaveLength(2);
    expect(Number(bars[0].getAttribute("height"))).toBeGreaterThan(0);
    expect(Number(bars[0].getAttribute("y"))).toBeGreaterThan(Number(bars[1].getAttribute("y")));
  });
  it("draws a complete ring for one nonzero slice", () => {
    expect(draw("donut", [[0, 8]]).querySelector("circle[stroke-width]")).toBeTruthy();
  });
});

describe("Published timetable shortcuts", () => {
  const first = {
    academicYearId: "y",
    versionId: "v",
    classId: "c",
    teacherId: "t",
    roomId: "r",
    day: "sunday",
    periodIndex: 1,
  };
  const schedule = [
    first,
    { ...first },
    { ...first, classId: "other", teacherId: null, roomId: null, day: "monday", periodIndex: 2 },
  ];
  const source = {
    ...repositories,
    academicYears: { observeAll: () => ({ get: () => [{ id: "y", code: "2026-2027", isCurrent: true }] }) },
    timetable: { readPublishedEntries: async () => result(schedule) },
  } as unknown as Repositories;
  it.each([
    ["timetable_periods", 3],
    ["timetable_classes", 2],
    ["timetable_teachers", 1],
    ["timetable_rooms", 1],
    ["timetable_missing_room", 1],
    ["timetable_missing_teacher", 1],
    ["timetable_teacher_clashes", 1],
    ["timetable_room_clashes", 1],
    ["timetable_class_clashes", 1],
  ] as const)("reports %s for the visible published year", async (name, expected) => {
    const data = JSON.parse(await executeSystemTool(name, {}, source));
    expect(data.value).toBe(expected);
    expect(data.answer).toContain("2026-2027");
  });
  it.each(["chart_timetable_days", "chart_timetable_slots"])(
    "groups %s in chronological order",
    async (name) => {
      const data = JSON.parse(await executeSystemTool(name, {}, source));
      expect(data.artifact.series[0].data).toEqual([2, 1]);
      expect(data.artifact.categories).toEqual(
        name === "chart_timetable_days" ? ["Dimanche", "Lundi"] : ["P1", "P2"],
      );
    },
  );
  it("routes all dashboard enum operations exactly and rejects unrelated tools", async () => {
    const { dashboardSchemas } = await import("../../ai/tools/focused-tools");
    for (const schema of dashboardSchemas) {
      for (const operation of schema.function.parameters.properties.operation.enum!) {
        expect(await executeSystemTool(schema.function.name, { operation }, repositories)).toEqual(
          await executeSystemTool(operation, {}, repositories),
        );
      }
      expect(
        JSON.parse(
          await executeSystemTool(
            schema.function.name,
            { operation: "propose_payment_reminder" },
            repositories,
          ),
        ),
      ).toHaveProperty("error");
    }
  });
});

it("compacts parallel tool requests without losing the latest question or mutating arguments", () => {
  const args = JSON.stringify({ rows: Array(700).fill("montant") });
  const calls = ["a", "b", "c", "d"].map(id => ({
    type: "function" as const, id, function: { name: "export_data", arguments: args },
  }));
  const prompt = "تحليل".repeat(1000);
  const messages = wireContext("system", [
    user(prompt),
    { ...user(""), role: "assistant", toolCalls: calls },
    ...calls.map(call => ({ ...user(args), role: "tool" as const, toolCallId: call.id })),
  ], true);
  expect(messages[1].content).toBe(prompt);
  expect(messages.slice(3).map(m => m.tool_call_id)).toEqual(["a", "b", "c", "d"]);
  expect(JSON.parse(messages[2].tool_calls![0].function.arguments).truncated).toBe(true);
  expect(calls[0].function.arguments).toBe(args);
  expect(JSON.stringify(messages.slice(2)).length).toBeLessThan(3500);
});
