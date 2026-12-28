import { timetableCommands, executeTimetableTool } from "./timetable-tools";
import type { Repositories } from "../../../app/providers/repository-provider";
import { AGING_BUCKET_LABELS_FR } from "../../../domain/model/payment";
import type { ToolDefinition } from "../agent-types";
import { validateChartArtifact, withArtifact, type ChartType } from "../artifacts";

// Closed, read-only operations. Each accepts exactly one scope (the current
// dashboard), so the model never supplies amounts, buckets or student IDs.
const metrics = {
  count_students: ["totalStudents", "Nombre d’élèves"],
  count_parents: ["totalParents", "Nombre de parents"],
  count_staff: ["totalStaff", "Effectif du personnel"],
  current_month_revenue: ["monthlyRevenue", "Revenus du mois"],
  outstanding_balance: ["outstandingDebt", "Solde total restant, échéances futures comprises"],
  past_due_amount: ["overdueAmount", "Montant en retard uniquement"],
} as const;
const plots = {
  chart_monthly_revenue: "Revenus mensuels",
  chart_cumulative_revenue: "Revenus cumulés par mois",
  chart_students_by_grade: "Effectifs par niveau",
  chart_students_by_age: "Effectifs par âge",
  chart_students_by_gender: "Effectifs par sexe",
  chart_debt_by_age: "Créances par ancienneté",
  chart_debtors_by_age: "Débiteurs par ancienneté",
} as const;
type Name = keyof typeof metrics | keyof typeof plots | keyof typeof timetableCommands;

// Two enum schemas keep all 13 dashboard operations in the proxy budget.
function dashboardSchema(name: string, description: string, operations: string[]): ToolDefinition {
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: {
        type: "object",
        properties: { operation: { type: "string", description: "Opération exacte", enum: operations } },
        required: ["operation"],
      },
    },
  };
}
export const dashboardSchemas = [
  dashboardSchema("dashboard_metric", "Indicateur global du tableau de bord", Object.keys(metrics)),
  dashboardSchema("dashboard_chart", "Graphique du tableau de bord sans filtre", Object.keys(plots)),
];

export const FOCUSED_TOOLS: ToolDefinition[] = [
  ...Object.entries(metrics).map(([name, [, title]]) => [name, title]),
  ...Object.entries(plots),
  ...Object.entries(timetableCommands),
].map(([name, description]) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties: {} } },
}));

// Exact phrases only. Do not drop a school year, a specific family, an
// exclusion, or the second half of a compound question to make it fit.
const commands: [Name, RegExp][] = [
  ["count_students", /^(combien d eleves|nombre d eleves|student count|how many students|عدد التلاميذ)$/],
  ["count_parents", /^(nombre de parents|combien de parents|parent count|عدد الاولياء)$/],
  ["count_staff", /^(effectif du personnel|nombre d employes|staff count|عدد الموظفين)$/],
  ["current_month_revenue", /^(revenus du mois|this month s revenue|ايرادات الشهر)$/],
  [
    "outstanding_balance",
    /^(solde total restant(, echeances futures comprises)?|total outstanding balance|total des creances)$/,
  ],
  [
    "past_due_amount",
    /^(montant en retard( uniquement)?|total des impayes en retard|past due amount|overdue amount)$/,
  ],
  ["chart_monthly_revenue", /^(revenus mensuels|monthly revenue|الايرادات الشهرية)$/],
  ["chart_cumulative_revenue", /^(revenus cumules( par mois)?|cumulative revenue|الايرادات التراكمية)$/],
  [
    "chart_students_by_grade",
    /^(effectifs? par niveau|eleves par niveau|students by grade|التلاميذ حسب المستوى)$/,
  ],
  ["chart_students_by_age", /^(effectifs? par age|eleves par age|students by age|التلاميذ حسب العمر)$/],
  [
    "chart_students_by_gender",
    /^(effectifs? par sexe|eleves par sexe|students by gender|التلاميذ حسب الجنس)$/,
  ],
  ["chart_debt_by_age", /^(creances par anciennete|debt by age|debt aging)$/],
  ["chart_debtors_by_age", /^(debiteurs par anciennete|debtors by age)$/],
];

export function matchFocusedRequest(input: string): Name | undefined {
  if (input.length > 180 || /[;\n]/.test(input)) return;
  const text = input
    .trim()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, " ")
    .replace(/[?؟!.]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:montre[- ]moi |affiche |trace |dessine |show me |draw |ارسم )/, "")
    .replace(
      /^(?:(?:un |le )?graphique (?:des |de |pour |sur )?|(?:a )?(?:chart|graph) (?:of |for )?|رسم بياني )/,
      "",
    )
    .replace(/^les /, "")
    .replace(/ (?:chart|graph)$/, "");
  for (const [name, label] of Object.entries(timetableCommands)) {
    if (text === label.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()) return name as Name;
  }
  return commands.find(([, pattern]) => pattern.test(text))?.[0];
}

// Every part must match. Never answer half a request or silently discard a filter.
export function planFocusedRequests(input: string): Name[] {
  if (input.length > 720) return [];
  const single = matchFocusedRequest(input);
  if (single) return [single];
  const parts = input.split(/\s+(?:et|and|puis)\s+|[;,\n]/i);
  if (parts.length > 4) return [];
  const plan = new Set<Name>();
  for (const part of parts) {
    const name = matchFocusedRequest(part);
    if (!name) return [];
    plan.add(name);
  }
  return [...plan];
}

const unavailable = () =>
  JSON.stringify({ error: "Données indisponibles ou incohérentes. Vérifiez le tableau de bord." });
export async function executeFocusedTool(
  name: string,
  args: Record<string, unknown>,
  repos: Repositories,
): Promise<string> {
  const group = dashboardSchemas.find((s) => s.function.name === name);
  if (group) {
    if (
      Object.keys(args).length !== 1 ||
      typeof args.operation !== "string" ||
      !group.function.parameters.properties.operation.enum?.includes(args.operation)
    )
      return unavailable();
    return executeFocusedTool(args.operation, {}, repos);
  }
  if (Object.keys(args).length)
    return JSON.stringify({
      error: "Cet outil ne prend aucun filtre. Précisez la portée avant de continuer.",
    });
  try {
    if (Object.hasOwn(timetableCommands, name))
      return await executeTimetableTool(name as keyof typeof timetableCommands, repos);
    if (Object.hasOwn(metrics, name)) {
      const [key, label] = metrics[name as keyof typeof metrics];
      const result = await repos.dashboard.kpis();
      if (!result.ok) return unavailable();
      const value = result.value[key];
      const money = ["monthlyRevenue", "outstandingDebt", "overdueAmount"].includes(key);
      if (!Number.isFinite(value) || (!money && (!Number.isSafeInteger(value) || value < 0)))
        return unavailable();
      return JSON.stringify({
        label,
        value,
        unit: money ? "DZD" : "count",
        answer: `${label} — ${value.toLocaleString("fr-FR")}${money ? " DZD" : ""}.`,
      });
    }

    if (!Object.hasOwn(plots, name)) return unavailable();
    const title = plots[name as keyof typeof plots];
    let chartType: ChartType = "bar";
    let unit: "DZD" | "count" = "count";
    let points: [string, number][];
    if (name === "chart_monthly_revenue" || name === "chart_cumulative_revenue") {
      const result = await repos.dashboard.revenueLast12Months();
      if (!result.ok || result.value.length > 12) return unavailable();
      chartType = "line";
      unit = "DZD";
      let cents = 0;
      points = result.value.map(({ label, amount }) => {
        if (!Number.isFinite(amount)) throw Error();
        cents += Math.round(amount * 100);
        if (!Number.isSafeInteger(cents)) throw Error();
        return [label, name === "chart_monthly_revenue" ? amount : cents / 100];
      });
    } else if (name === "chart_debt_by_age" || name === "chart_debtors_by_age") {
      const result = await repos.dashboard.debtByAging();
      if (!result.ok) return unavailable();
      if (name === "chart_debt_by_age") unit = "DZD";
      points = result.value.map((p) => [
        AGING_BUCKET_LABELS_FR[p.bucket],
        unit === "DZD" ? p.amount : p.debtorCount,
      ]);
    } else {
      const result = await repos.dashboard.demographics();
      if (!result.ok) return unavailable();
      const key =
        name === "chart_students_by_grade" ? "grade" : name === "chart_students_by_age" ? "age" : "gender";
      points = result.value[key].map((p) => [p.label, p.count]);
      if (key === "gender" && points.some(([, n]) => n > 0)) chartType = "donut";
    }
    if (
      !points.length ||
      points.some(
        ([label, n]) =>
          !label?.trim() || !Number.isFinite(n) || (unit === "count" && (n < 0 || !Number.isSafeInteger(n))),
      )
    )
      return unavailable();
    const chart = validateChartArtifact({
      kind: "chart",
      chartType,
      title,
      unit,
      categories: points.map(([label]) => label),
      series: [{ name: title, data: points.map(([, n]) => n) }],
      caption:
        "Tableau de bord · " +
        (chartType === "line" ? `${points.length} mois disponibles` : "Répartition actuelle"),
    });
    if (!chart) return unavailable();
    const last = points[points.length - 1];
    const answer =
      chartType === "line"
        ? `${title} — ${last[0]} · ${last[1].toLocaleString("fr-FR")} DZD (${points.length} mois affichés).`
        : `${title} — ${points.length} catégories. Les valeurs exactes figurent sous le graphique.`;
    return withArtifact({ answer, points, unit }, chart);
  } catch {
    return unavailable();
  }
}
