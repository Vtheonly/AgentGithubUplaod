import { useEffect, useMemo, useState } from "react";
import { useRepositories } from "../../app/providers/repository-provider";
import { useToast } from "../../app/providers/toast-provider";
import { useObservable } from "../../shared/hooks/use-observable";
import { Button } from "../../shared/ui/button";
import { parentDisplayName, type Parent } from "../../domain/model/parent";
import { paymentCategoryLabelFr } from "../../domain/model/payment";
import {
  familyHistory,
  receiptDate,
  unknownKey,
  type HistoryFilters,
} from "../../domain/calc/payment/family-history";
import { resolveAllocationsForPayments } from "../../domain/calc/payment/payment-coverage";
import { generateHistoryPdf } from "../../infrastructure/receipt-pdf/history";
import { downloadPdf } from "../../infrastructure/receipt-pdf";
import { formatDate } from "../../core/format/date";
import { formatDzd } from "../../core/format/currency";
import { receiptLabel } from "./receipt-label";

function Choices({
  label,
  options,
  value = [],
  change,
}: {
  label: string;
  options: Map<string, string>;
  value?: string[];
  change: (v: string[]) => void;
}) {
  const [q, search] = useState("");
  if (!options.size) return null;
  return (
    <details className="min-w-0 rounded-md border p-2">
      <summary className="cursor-pointer font-medium">
        {label} · {value.length || "Tous"}
      </summary>
      <button
        type="button"
        className="my-2 text-primary underline"
        onClick={() => {
          change([]);
          search("");
        }}
      >
        Tout inclure
      </button>
      {options.size > 8 && (
        <input
          aria-label={"Rechercher dans " + label}
          className="w-full border p-1"
          placeholder="Rechercher…"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <div className="max-h-52 overflow-y-auto">
        {[...options]
          .filter(([, s]) => s.toLowerCase().includes(q.toLowerCase()))
          .map(([id, s]) => (
            <label
              key={id}
              className="flex gap-2 py-1 [overflow-wrap:anywhere]"
            >
              <input
                type="checkbox"
                checked={value.includes(id)}
                onChange={(e) =>
                  change(
                    e.target.checked
                      ? [...value, id]
                      : value.filter((x) => x !== id),
                  )
                }
              />
              {s}
            </label>
          ))}
      </div>
    </details>
  );
}
export function HistoryExport({ parent }: { parent: Parent }) {
  const repos = useRepositories(),
    toast = useToast(),
    id = parent.id;
  const payments = useObservable(
    () => repos.payments.observeByParent(id),
    [id],
  );
  const installments = useObservable(
    () => repos.installments.observeByParent(id),
    [id],
  );
  const students = useObservable(
    () => repos.students.observeByParent(id),
    [id],
  );
  const years = useObservable(() => repos.academicYears.observeAll(), []);
  const ledger = useObservable(() => repos.ledger.observeByParent(id), [id]);
  const pricing = useObservable(() => repos.pricing.observe(), []);
  const profile = useObservable(
    () => repos.debt.observeParentProfile(id),
    [id],
  );
  const [f, set] = useState<HistoryFilters>({});
  const [busy, working] = useState(false);
  const [error, fail] = useState(false);
  const [retry, reload] = useState(0);
  const [resolved, save] = useState<{
    payments: typeof payments;
    allocations: Awaited<ReturnType<typeof resolveAllocationsForPayments>>;
  }>();
  useEffect(() => {
    let stale = false;
    fail(false);
    const preloaded = repos.payments.observeAllocations?.().get() ?? [];
    async function load() {
      const map = new Map();
      for (let j = 0; j < payments.length && !stale; j += 32) {
        const part = await resolveAllocationsForPayments(
          repos,
          payments.slice(j, j + 32),
          preloaded,
        );
        for (const [key, value] of part) map.set(key, value);
      }
      if (!stale) save({ payments, allocations: map });
    }
    void load().catch(() => {
      if (!stale) fail(true);
    });
    return () => {
      stale = true;
    };
  }, [payments, repos, ledger, retry]);
  const source = useMemo(
    () => ({
      parentId: id,
      payments,
      installments,
      students,
      years,
      ledger,
      pricing,
      profile,
      allocations: resolved?.allocations ?? new Map(),
    }),
    [
      id,
      payments,
      installments,
      students,
      years,
      ledger,
      pricing,
      profile,
      resolved,
    ],
  );
  const all = useMemo(() => familyHistory(source), [source]);
  const invalid = !!(f.from && f.to && f.from > f.to);
  const selection = useMemo(
    () => (invalid ? null : familyHistory(source, f)),
    [source, f, invalid],
  );
  if (error)
    return (
      <Button onClick={() => reload(retry + 1)}>
        Réessayer le chargement des affectations
      </Button>
    );
  if (resolved?.payments !== payments)
    return <p>Chargement des affectations…</p>;
  const lines = all.transactions.flatMap((t) => t.lines);
  const choices = {
    children: new Map(
      lines.map((l) => [l.studentId ?? unknownKey, all.child(l.studentId)]),
    ),
    years: new Map(
      lines.map((l) => [
        l.academicYearId ?? unknownKey,
        all.year(l.academicYearId),
      ]),
    ),
    services: new Map(
      lines.map((l) => [
        l.category ?? unknownKey,
        paymentCategoryLabelFr(l.category),
      ]),
    ),
    installments: new Map(
      lines.map((l) => [
        l.installmentId ?? unknownKey,
        l.installment
          ? [
              all.child(l.studentId),
              all.year(l.academicYearId),
              paymentCategoryLabelFr(l.category),
              l.installment.label,
              receiptDate(l.installment.dueDate),
            ].join(" · ")
          : "Échéance non identifiée",
      ]),
    ),
    payments: new Map(
      all.transactions.map(({ payment: p, lines }) => [
        p.id,
        [
          receiptLabel(p.receiptNumber),
          [...new Set(lines.map((l) => all.child(l.studentId)))].join(", "),
          receiptDate(p.collectedAt),
          formatDzd(p.amount),
        ].join(" · "),
      ]),
    ),
  };
  const labels = {
    children: "Enfants",
    years: "Années scolaires",
    services: "Services et frais",
    installments: "Échéances",
    payments: "Paiements",
  };
  async function run() {
    working(true);
    try {
      const pdf = await generateHistoryPdf(
        source,
        f,
        parentDisplayName(parent) + " · " + parent.code,
      );
      downloadPdf(
        pdf,
        "historique-" +
          parent.code +
          "-" +
          formatDate(new Date(), "yyyy-MM-dd") +
          ".pdf",
      );
      toast.showSuccess(
        "Historique téléchargé",
        selection?.transactions.length + " transaction(s)",
      );
    } catch (e) {
      toast.showError("Échec de la génération", String(e));
    } finally {
      working(false);
    }
  }
  return (
    <fieldset
      disabled={busy}
      className="w-full min-w-0 space-y-3 border-t pt-3 text-sm"
    >
      <p>
        Sans sélection, tout est inclus. Les filtres se cumulent et ne
        retiennent que les parts correspondantes.
      </p>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
        {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => (
          <Choices
            key={key}
            label={labels[key]}
            options={choices[key]}
            value={f[key]}
            change={(v) => set({ ...f, [key]: v })}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        {(["from", "to"] as const).map((key) => (
          <label key={key}>
            {key === "from" ? "Du" : "Au"}
            <input
              className="block rounded-md border bg-background p-2"
              type="date"
              value={f[key] || ""}
              onChange={(e) => set({ ...f, [key]: e.target.value })}
            />
          </label>
        ))}
        <label>
          Niveau de détail
          <select
            className="block rounded-md border bg-background p-2"
            value={f.detail || "standard"}
            onChange={(e) =>
              set({ ...f, detail: e.target.value as HistoryFilters["detail"] })
            }
          >
            <option value="summary">Synthèse</option>
            <option value="standard">Paiements et échéances</option>
            <option value="audit">Détail comptable</option>
          </select>
        </label>
        <Button variant="outline" onClick={() => set({})}>
          Réinitialiser
        </Button>
      </div>
      {f.detail === "audit" && (
        <p>
          {selection?.filtered
            ? "Les extraits excluent le grand livre et le catalogue familial."
            : "Comprend les réductions négociées, les notes et le grand livre. Vérifiez le destinataire."}
        </p>
      )}
      <p aria-live="polite">
        {invalid
          ? "Dates inversées"
          : selection?.transactions.length +
            " transaction(s) · Encaissé " +
            formatDzd(selection?.totals.paid ?? 0)}
      </p>
      <Button disabled={busy || !selection?.transactions.length} onClick={run}>
        {busy ? "Génération…" : "Télécharger l’historique PDF"}
      </Button>
    </fieldset>
  );
}
