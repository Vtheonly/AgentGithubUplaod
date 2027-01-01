/**
 * ExcelImportModal — 5-step desktop-only bulk import pipeline (plan §14).
 *
 *   1. Select .xlsx file
 *   2. Engine-driven parse + validate (dry-run preview)
 *   3. Review stats + errors + per-sheet detail
 *   4. Atomic bulk insert — single transaction wraps all sheets
 *   5. Download JSON + Excel reports
 *
 * Iteration 11: NOW USES the integrated `ImportEngine` (ported from the
 * standalone `excel-import-engine` package). The new engine brings:
 *   - Multi-schema support (ETAT clients + BON receipts + Devis + REF tables).
 *   - Idempotent upsert (re-importing the same file skips unchanged records).
 *   - Per-run audit trail (run ID, file checksum, errors, warnings, status).
 *   - JSON + Excel report generation for human review.
 *   - Robust validation: French-locale numbers, Algerian phone regex,
 *     monthlyArray aggregation, `#REF!` formula tolerance.
 *
 * Audit integration: every run emits `import.run_started` and
 * `import.run_completed` audit actions via `repos.audit.log()` — the
 * audit log becomes the canonical system of record for import activity.
 *
 * Built on UnifiedModal so the visual language matches every other modal
 * in the application.
 */
import { ImportJournalPanel } from "./import-journal-panel";
import { startJournal, recordJournal, type JournalRun } from "../../infrastructure/excel/import-engine/import-journal";
import { tableLabel } from "../../shared/ui/table-label";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Upload, FileSpreadsheet, CheckCircle2, AlertTriangle,
  Loader2, FileUp, X, Download, FileJson, FileText,
} from "lucide-react";
import { useRepositories } from "../../app/providers/repository-provider";
import { useToast } from "../../app/providers/toast-provider";
import { useAuth } from "../../app/providers/auth-provider";
import { useSyncActions } from "../../app/providers/sync-provider";
import { workbookReviewFinance, readWorkbookCheckpoint, reserveWorkbook, type WorkbookCheckpoint, type WorkbookReservation } from "../../infrastructure/supabase/workbook-admission";
import { isSupabaseConfigured, useSupabase, supabaseUrl } from "../../infrastructure/supabase/backend-access";
import {
  pauseFinancialRealtime,
  resumeFinancialRealtime,
} from "../../infrastructure/supabase/financial-realtime";
import { UnifiedModal, ConfirmModal, type UnifiedModalProps } from "../../shared/ui/unified-modal";
import { Button } from "../../shared/ui/button";
import { Badge } from "../../shared/ui/badge";
import { checkedEtatYear, etatPeriodAnchorDate } from "../../infrastructure/excel/import-engine/etat-preflight";
import { previewVersion } from "../../infrastructure/excel/import-engine/preview-version";
import { getSeedDiagnostics, getSeedHealth } from "../../infrastructure/supabase/repositories/supabase-shared-repositories";
import { ImportEngine } from "../../infrastructure/excel/import-engine";
import { RepositoryStorageAdapter } from "../../infrastructure/excel/import-engine/storage/repository-adapter";
import type { ImportContext } from "../../infrastructure/excel/import-engine";
import { downloadBlob } from "../../infrastructure/excel/export-engine";
// T-438 (issues #15/#16 / ADR-032): the ER-PMAE import-time review flow.
// When the experimental flag is ON, the dry-run analysis proposes identity
// matches; the user confirms each BEFORE the import binds anything (INV-50).
import {
  EXPERIMENTAL_ER_PMAE_KEY,
  isExperimentalEnabled,
} from "../../infrastructure/experimental/experimental-flags";
import {
  runErImportAnalysis,
  ConfirmedEntityMatcher,
  buildCurrentRunBindings,
  erImportRowObservationId,
  type ErImportAnalysisOutput,
} from "../../infrastructure/excel/import-engine/er-matcher";
import type { ImportRecord } from "../../infrastructure/excel/import-engine/types";
import type { ErMatchProposal } from "../../domain/identity/types";
// T-638 (FIN-115 / ADR-038): the dry-run financial conflict analysis —
// the preview shows new/existing/duplicate/conflicting/missing payments
// and the tranche-total changes BEFORE anything is committed, and the
// commit is gated on an explicit review acknowledgment.
import {
  analyzeImportPaymentConflicts,
  importCommitGate,
  type ImportPaymentConflictReport,
} from "../../infrastructure/excel/import-engine/payment-conflict-preview";
import {
  PAYMENT_CONFLICT_CLASS_LABELS_FR,
  type PaymentConflictClass,
} from "../../domain/calc/payment/payment-conflict";
import { paymentCategoryLabelFr, type PaymentCategory } from "../../domain/model/payment";
import { formatDzd } from "../../core/format/currency";
// T-640 workstation continuation (Session 77 / SYNC-305): the mock-mode
// enqueue loop lives in the sync layer now — the EXACT production loop,
// testable without React, with the queued schedule snapshots reconciled
// against the STORE's post-refresh coverage (never the pre-refresh
// workbook amounts).
import { buildImportSyncBatchInputs } from "../../infrastructure/sync/import-sync-enqueue";

/**
 * Trigger a browser download for an in-memory report. The bytes were
 * generated by the import engine and stashed in component state — the
 * download only fires when the user clicks a "Download" button.
 */
function downloadReport(
  report: { fileName: string; bytes: Uint8Array },
  mime: string,
): void {
  downloadBlob(report.bytes, report.fileName, mime);
}

type Stage = "select" | "preview" | "committing" | "done";
type Alert = NonNullable<UnifiedModalProps["alert"]>;

export function ExcelImportModal({
  open,
  onOpenChange,
  onImported,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onImported?: (insertedCount: number) => void;
}) {
  const repos = useRepositories();
  const toast = useToast();
  const { session } = useAuth();
  const sync = useSyncActions();
  const scope = session?.tenantId ? JSON.stringify([supabaseUrl, session.tenantId, session.userId]) : "";
  const [journal, setJournal] = useState<JournalRun>();
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set());
  const published = useRef(false);
  useEffect(() => {
    if (open) {
      published.current = false;
      return () => {
        window.dispatchEvent(new CustomEvent("workbook-closed", { detail: { published: published.current } }));
      };
    }
  }, [open]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const engineRef = useRef<ImportEngine | null>(null);
  /** T-438: whether the memoized engine carries an ER matcher (see getEngine). */
  // T-439 (IDENT-103): the matcher instance the memoized engine was built
  // with — identity-compared on every getEngine call so a matcher change in
  // EITHER direction rebuilds the engine (the old render-local boolean
  // could never REMOVE a matcher).
  const engineMatcherRef = useRef<ConstructorParameters<typeof RepositoryStorageAdapter>[0]["entityMatcher"]>(undefined);

  const [stage, setStage] = useState<Stage>("select");
  const [fileName, setFileName] = useState<string | null>(null);
  // Keep the File object in component state so the commit() step can re-read
  // the bytes without relying on the <input type="file"> ref. The ref is
  // unreliable across React re-renders: when the modal transitions from the
  // "select" stage to the "preview" stage, the input element is unmounted,
  // which empties `fileInputRef.current.files` and causes the
  // "Fichier introuvable" error reported in production.
  const [fileBytes, setFileBytes] = useState<Uint8Array | null>(null);
  const [previewCtx, setPreviewCtx] = useState<ImportContext | null>(null);
  const [parsing, setParsing] = useState(false);
  const [commitCtx, setCommitCtx] = useState<ImportContext | null>(null);
  const [reports, setReports] = useState<{
    json?: { fileName: string; bytes: Uint8Array };
    excel?: { fileName: string; bytes: Uint8Array };
  } | null>(null);
  const [alert, setAlert] = useState<Alert | null>(null);
  /** T-438: the ER-PMAE analysis of THIS file against the existing roster
   * (null when the flag is OFF — zero ER work, INV-40). */
  const [erAnalysis, setErAnalysis] = useState<ErImportAnalysisOutput | null>(null);
  /** The collected ETAT rows from the dry-run (the review surface's join data). */
  const [erRows, setErRows] = useState<ReadonlyArray<{ record: ImportRecord; rowIndex: number }>>([]);
  const [erBusy, setErBusy] = useState(false);
  const [checkpoint, setCheckpoint] = useState<WorkbookCheckpoint | null>(null);
  const [recoveryReviewed, setRecoveryReviewed] = useState(false);
  const activeWriter = useRef<WorkbookReservation | null>(null);
  const [canStop, setCanStop] = useState(false);
  const reviewedVersion = useRef<string | null>(null);
  const [inspection, setInspection] = useState("");
  const [conflictReport, setConflictReport] = useState<ImportPaymentConflictReport | null>(null);
  /** T-638: the explicit review acknowledgment gating the commit when the
   * analysis found anything requiring a human decision. */
  const [conflictAcknowledged, setConflictAcknowledged] = useState(false);
  /** T-660: the explicitly confirmed historical period awaiting the final
   * confirmation dialog. Null = no historical posting in progress. */
  const [historicalConfirm, setHistoricalConfirm] = useState<string | null>(null);
  /** Per-row errors collected during the commit (parent/student creation failures). */
  const [skipErrors, setSkipErrors] = useState<Array<{ rowIndex: number; identity: string; error: string }>>([]);
  /** Progress feedback during the commit step — shows phase + current/total. */
  const [commitProgress, setCommitProgress] = useState<{
    phase: "importing" | "flushing" | "reports" | "done";
    current: number;
    total: number;
    label: string;
  } | null>(null);

  function reset() {
    setHistoricalConfirm(null);
    setCheckpoint(null);
    setRecoveryReviewed(false);
    setJournal(undefined);
    setConfirmed(new Set());
    reviewedVersion.current = null;
    setStage("select");
    setFileName(null);
    setFileBytes(null);
    setPreviewCtx(null);
    setCommitCtx(null);
    setReports(null);
    setAlert(null);
    setSkipErrors([]);
    setCommitProgress(null);
    setConflictReport(null);
    setConflictAcknowledged(false);
    // Clear the underlying input so re-opening the modal lets the user pick
    // the same file again (the input's `change` event won't fire otherwise).
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  /**
   * Build (or reuse) an ImportEngine wired to the project's audit log + real
   * repositories.
   *
   * T-438: an optional `entityMatcher` (carrying the HUMAN-CONFIRMED ER-PMAE
   * bindings) wires the T-414 seam into the storage adapter. Rebuilding the
   * engine when a matcher is present keeps the memoized flag-OFF path
   * byte-identical to pre-T-438 (INV-40).
   */
  function getEngine(entityMatcher?: ConstructorParameters<typeof RepositoryStorageAdapter>[0]["entityMatcher"], reservation?: WorkbookReservation): ImportEngine {
    // T-439 (IDENT-103): rebuild whenever the matcher INSTANCE changes —
    // ADD *or REMOVE*. The old additive-only condition
    // (entityMatcher && !engineHasMatcher) could never REMOVE a matcher:
    // once a commit ran with one, turning the experimental flag OFF still
    // routed the import through the stale ConfirmedEntityMatcher (INV-40
    // false within a modal's lifetime).
    const matcherChanged = engineMatcherRef.current !== entityMatcher;
    if (reservation || !engineRef.current || matcherChanged) {
      // The bridge adapter delegates ETAT upserts to ParentRepository +
      // StudentRepository — this is the fix that makes Excel imports
      // actually persist students into the CRM. Iteration 21 also wires
      // the LedgerRepository so each row's financial data (DEVIS ANNUEL,
      // DETTES, REMISE, REMBOURSEMENT, REGLEMENTS DETTES) is written as
      // ledger entries linked to the imported student.
      //
      // BULK IMPORT FIX: also wires PaymentRepository + InstallmentRepository
      // so the importer creates `payments` rows (for the student payments
      // tab) AND `installments` rows (for the installment schedule tab).
      // Without these, the tabs showed "no payment history" / "no tranches"
      // even though the ledger entries existed.
      const finance = reservation?.finance() ?? repos;
      const storage = new RepositoryStorageAdapter({
        parents: reservation?.bind(repos.parents) ?? repos.parents,
        students: reservation?.bind(repos.students) ?? repos.students,
        ledger: finance.ledger,
        payments: finance.payments,
        installments: finance.installments,
        tenantId: session?.tenantId ?? "default",
        actorId: session?.userId ?? "system",
        actorName: session?.displayName ?? "System",
        // T-439 (IDENT-103): the workbook identity the binding keys are
        // qualified with (the SAME sourceSystem the analysis used).
        entityMatchSourceSystem: fileName ? `xlsx:${fileName}` : undefined,
        entityMatcher,
        // T-640 (the multi-version workbook reconciliation): surfaced
        // same-identity-different-amount conflicts are recorded in the
        // EXISTING review workflow (payment_conflict_reviews, origin
        // `import`) so workers find them in-app, not only in report files.
        conflictReviews: repos.paymentConflictReviews,
      });
      engineMatcherRef.current = entityMatcher;
      const engine = new ImportEngine({
        storage,
        auditSink: {
          async logAction(action, entityType, entityId, diff, note) {
            await repos.audit.log({
              action,
              entityType,
              entityId,
              actorId: session?.userId ?? "system",
              actorName: session?.displayName ?? "System",
              tenantId: session?.tenantId ?? "default",
              diff: diff ? { after: diff } : null,
              note: note ?? null,
            });
          },
        },
      });
      if (reservation) return engine;
      engineRef.current = engine;
    }
    return engineRef.current;
  }

  async function snapshot(period?: string | null, review: WorkbookCheckpoint | null = checkpoint) {
    const isolated = workbookReviewFinance(review);
    const finance = isolated ?? repos;
    const started = Date.now();
    const sources = isolated ? ["parents", "students"] : ["parents", "students", "payments", "installments"];
    await Promise.all([repos.parents.refresh?.(), repos.students.refresh?.(),
      finance.payments.refresh?.(), finance.installments.refresh?.()]);
    const [parents, students] = await Promise.all([repos.parents.search(""), repos.students.search("")]);
    const failed = isSupabaseConfigured() && (
      getSeedDiagnostics().some(d => d.at >= started && sources.includes(d.source)) ||
      sources.some(source => getSeedHealth(source)?.state === "degraded")
    );
    if (!parents.ok || !students.ok || failed || (isolated && !isolated.snapshotReady())) {
      throw new Error("Données indisponibles");
    }
    const payments = finance.payments.observe().get();
    const installments = finance.installments.observe().get();
    const anchor = period ? etatPeriodAnchorDate(period) : new Date();
    const year = await checkedEtatYear(
      date => finance.installments.resolveImportAcademicYearId?.(date) ?? Promise.resolve(null),
      anchor,
    );
    const ledger = await finance.ledger.listImportLedgerSourceAmounts?.();
    const version = await previewVersion([session?.tenantId ?? "", session?.userId ?? "", year],
      parents.value, students.value, payments, installments,
      Array.from(ledger ?? [], ([id, amount]) => ({ id, amount })));
    return { parents: parents.value, students: students.value, payments, installments, version, year, anchor };
  }

  async function handleFile(file: File) {
    if (parsing || stage === "committing") return;
    reset();
    engineRef.current = null;
    setInspection("Lecture du fichier…");
    setParsing(true);
    let entry: JournalRun | undefined;
    setAlert(null);
    try {
      // Read the bytes ONCE here and stash them in component state so the
      // commit() step can re-use them without depending on the file input.
      // The File object itself is also fine to keep, but Uint8Array is
      // plain serializable memory that survives any React re-render.
      if (!/\.xls[xm]$/i.test(file.name) || !file.size) throw new Error("Choisissez un classeur Excel .xlsx ou .xlsm non vide.");
      const buf = new Uint8Array(await file.arrayBuffer());
      try { entry = await startJournal(scope, file.name, buf); }
      catch { throw Error("Journal local indisponible. Aucun import autorisé."); }
      setFileBytes(buf);
      setFileName(file.name);

      const engine = getEngine();

      // T-438 + T-638: collect the ETAT rows the dry-run parses (the
      // "sheet:row" events carry them). The ER analysis uses them when the
      // experimental flag is ON; the T-638 financial conflict analysis uses
      // them ALWAYS — the preview must show the payment conflicts before
      // anything is committed.
      const erEnabled = isExperimentalEnabled(EXPERIMENTAL_ER_PMAE_KEY);
      const collectedRows: Array<{ record: ImportRecord; rowIndex: number; sheet: string }> = [];
      const collectRow = (payload: { sheet: string; row: ImportRecord; rowIndex: number; action: string }) => {
        // ETAT rows carry the family identity fields (NOM / NEM).
        if (payload.row && (payload.row.nom !== undefined || payload.row.nem !== undefined)) {
          collectedRows.push({ record: payload.row, rowIndex: payload.rowIndex, sheet: payload.sheet });
        }
      };
      const stopCollecting = engine.on("sheet:row", collectRow);

      const stopProgress = engine.on("sheet:progress", ({ sheet, read, total }) =>
        setInspection(`Vérification · ${sheet} · ${read}/${total}`));
      const ctx = await engine.importFile(buf, file.name, {
        checkEtat: true,
        dryRun: true,
        source: { user: session?.email ?? "unknown" },
      }).finally(() => { stopCollecting(); stopProgress(); });
      entry = { ...entry, previewId: ctx.runId, rows: ctx.stats.rowsRead, errors: ctx.errors.length };
      const issues = [...ctx.errors, ...ctx.warnings].map(i => ({ sheet: i.sheet ?? "", rowIndex: i.rowIndex ?? 0, message: i.message }));
      setPreviewCtx(ctx);
      setErRows(collectedRows);
      if (ctx.errors.length || !ctx.stats.rowsImported) {
        await recordJournal({ ...entry, status: "Refusé" }, { issues, report: null });
        setJournal({ ...entry, status: "Refusé" });
        setStage("preview");
        setAlert({ tone: "error", title: "Import bloqué",
          description: "Vérifiez les feuilles, les colonnes et les lignes signalées avant de réessayer." });
        return;
      }
      const current = useSupabase ? await readWorkbookCheckpoint(ctx.fileChecksum) : null;
      setCheckpoint(current);
      let report: ImportPaymentConflictReport | null = null;
      if (collectedRows.length) {
        setInspection("Comparaison des familles et des paiements…");
        try {
          const data = await snapshot(ctx.historicalPreview, current);
          report = analyzeImportPaymentConflicts({
            records: collectedRows, parents: data.parents, students: data.students,
            now: data.anchor, importAcademicYearId: data.year, existingPayments: data.payments, installments: data.installments, sourceFile: file.name,
          });
          setConflictReport(report);
          entry = { ...entry, year: data.year, version: data.version };
          reviewedVersion.current = data.version;
        } catch (error) {
          if (ctx.historicalPreview) {
            await recordJournal({ ...entry, status: "Refusé" }, { issues, report: null });
            setStage("preview");
            setAlert({ tone: "warning", title: "Lecture seule",
              description: error instanceof Error && error.message.startsWith("L’année scolaire")
                ? error.message : "Comparaison impossible. Vérifiez la connexion et rechargez le fichier." });
            return;
          }
          if (error instanceof Error && error.message.startsWith("L’année scolaire")) throw error;
          throw new Error("Comparaison impossible. Vérifiez la connexion et rechargez le fichier.");
        }
      }

      entry = { ...entry, status: importCommitGate(report, ctx.stats.rowsRead, true, ctx.historicalPreview).canCommit ? "Aperçu" : "Suspendu" };
      try { await recordJournal(entry, { report, issues }); }
      catch { throw Error("Journal local indisponible. Aucun import autorisé."); }
      setJournal(entry);
      // T-438: the ER-PMAE analysis — the dedicated review/confirmation flow
      // (identity-rules §7.2). Proposals are PERSISTED for review; NOTHING is
      // bound yet (INV-50).
      if (erEnabled && !ctx.historicalPreview) {
        setErAnalysis(null);
        try {
          const parents = repos.parents.observe().get();
          const analysis = await runErImportAnalysis({
            records: collectedRows,
            parents,
            repo: repos.identityResolution,
            sourceSystem: `xlsx:${file.name}`,
            academicYear: null,
          });
          setErAnalysis(analysis);
        } catch (erErr) {
          // The ER analysis is an ENHANCEMENT of the import — a failure must
          // never block the import itself (the honest degradation).
          console.warn("[ExcelImportModal] ER-PMAE analysis failed — continuing without it:", erErr);
          setErAnalysis(null);
        }
      } else {
        setErAnalysis(null);
        setErRows([]);
      }

      setStage("preview");
      setAlert({
        tone: "info",
        title: `${ctx.stats.rowsImported} ligne(s) à examiner · ${ctx.stats.rowsSkipped} ignorée(s)`,
        description: "Vérifiez les montants et les avertissements avant de confirmer.",
      });
    } catch (e) {
      if (entry) await recordJournal({ ...entry, status: "Refusé" }).catch(() => undefined);
      setJournal(undefined);
      setAlert({
        tone: "error",
        title: "Échec de la lecture",
        description: e instanceof Error && /^(Journal local|Colonnes ETAT|L’année|Choisissez|Comparaison)/.test(e.message)
          ? e.message : "Classeur illisible. Vérifiez le format Excel et ouvrez le fichier pour contrôler son contenu.",
      });
    } finally {
      setParsing(false);
    }
  }

  async function commit(historicalPeriod?: string) {
    if (!previewCtx || !session) return;
    if (!canCommit || (historicalPeriod ?? null) !== previewCtx.historicalPreview) return;
    if (historicalPeriod && !reviewedVersion.current) return;
    if (!fileBytes || !fileName) {
      // Should never happen — handleFile() populates both before enabling
      // commit — but guard anyway so the user sees a clear message instead
      // of a generic crash.
      setStage("preview");
      setAlert({
        tone: "error",
        title: "Fichier introuvable",
        description:
          "Le fichier source n'est plus en mémoire. Veuillez fermer cette fenêtre, rouvrir l'import et recharger le fichier .xlsx.",
      });
      return;
    }
    if (stage === "committing") return;
    setStage("committing");
    setAlert(null);
    if (!useSupabase) return executeImport(fileBytes, fileName, undefined, historicalPeriod);
    let reservation;
    try {
      reservation = await reserveWorkbook();
    } catch {
      reset();
      setAlert({ tone: "error", title: "Vérification impossible",
        description: "Aucune ligne importée. Vérifiez vos droits et la connexion." });
      return;
    }
    if (!reservation) {
      reset();
      setAlert({ tone: "warning", title: "Un import est déjà en cours",
        description: "Aucune ligne importée. Rechargez le fichier après la fin de l’autre import." });
      return;
    }
    let result: boolean | undefined;
    let released = false;
    try {
      result = await executeImport(fileBytes, fileName, reservation, historicalPeriod);
    } finally {
      try {
        await reservation.release();
        released = true;
      } catch {
        toast.showWarning("Fin d’import non confirmée",
          "Vérifiez les données. Les modifications peuvent rester bloquées pendant 15 minutes.");
      }
    }
    // Ordinary queue entries must never inherit or contend with our reservation.
    // Closing can lead to a renderer reload. Finish the reservation first.
    if (result !== undefined) setStage("done");
    if (result && released) await drainSyncQueue();
  }

  async function drainSyncQueue() {
    try {
      await sync.syncNow();
    } catch (syncErr) {
      console.warn("[ExcelImportModal] Éléments en attente de synchronisation.", syncErr);
    }
  }

  async function executeImport(
    fileBytes: Uint8Array,
    fileName: string,
    reservation?: WorkbookReservation,
    historicalPeriod?: string,
  ) {
    if (!session || !previewCtx || !journal || journal.scope !== scope) {
      reset();
      setAlert({ tone: "warning", title: "Aperçu expiré", description: "Vérifiez votre session et rechargez le fichier." });
      return;
    }
    if (reviewedVersion.current) {
      setCommitProgress({ phase: "importing", current: 0, total: 0, label: "Vérification des modifications récentes…" });
      const latest = await snapshot(historicalPeriod).catch(() => null);
      if (!latest || latest.version !== reviewedVersion.current) {
        reset();
        setAlert({ tone: "warning", title: latest ? "Les données ont changé" : "Vérification impossible",
          description: "Aucune ligne importée. Rechargez le fichier pour actualiser l’aperçu." });
        return;
      }
    }
    // T-638 (FIN-115): the review acknowledgment is itself an audited
    // decision — the worker CONFIRMED seeing the financial findings before
    // the commit ran. The record preserves the summary + the finding keys;
    // resolving each finding happens afterwards in the financial auditor.
    if (conflictReport && conflictReport.summary.requiresReview > 0) {
      try {
        await repos.audit.log({
          action: "import.payment_conflicts_reviewed",
          entityType: "import_payment_conflicts",
          entityId: fileName ?? "unknown",
          actorId: session?.userId ?? "system",
          actorName: session?.displayName ?? "System",
          tenantId: session?.tenantId ?? "default",
          diff: {
            after: {
              sourceFile: conflictReport.sourceFile,
              summary: conflictReport.summary,
              digest: journal.digest, journalId: journal.id, confirmations: [...confirmed],
              findingKeys: conflictReport.findings.map((f) => f.id),
            },
          },
          note: `Avertissements financiers examinés avant l'import : ${conflictReport.summary.requiresReview} point(s) à examiner, ${conflictReport.summary.existingMatches} paiement(s) déjà importés à l'identique.`,
        });
      } catch (auditErr) {
        // The audit trail must never block the import — warn and continue.
        console.warn("[ExcelImportModal] conflict-review audit log failed:", auditErr);
      }
    }
    setCommitProgress({ phase: "importing", current: 0, total: previewCtx.stats.rowsRead, label: "Lecture du fichier Excel..." });
    // PERF-504 (T-420, issue #20): the financial realtime bridge re-seeds
    // EIGHT full collections on every debounced realtime event — during a
    // bulk import (≈1,400 INSERT events) that storm competes with the
    // import's own writes for the connection pool and exhausted it live
    // (159 statement timeouts + 166 gateway 504s → the financial flush
    // died mid-flight). Pause the bridge for the whole commit; ONE refresh
    // runs at resume, from a healthy pool. try/finally guarantees the
    // resume even when the import throws.
    pauseFinancialRealtime();
    try {
      // T-438: the confirmed-bindings matcher — built EXCLUSIVELY from the
      // proposals the user APPROVED in the review flow (INV-50). Unapproved
      // rows follow the legacy resolution (INV-45); flag OFF ⇒ no matcher ⇒
      // the byte-identical legacy path (INV-40).
      let erMatcher: ConfirmedEntityMatcher | undefined;
      if (isExperimentalEnabled(EXPERIMENTAL_ER_PMAE_KEY)) {
        // T-439 (IDENT-103): the bindings are scoped to THIS import — the
        // CURRENT run's proposals AND the current file's observation ids.
        // The old unscoped filter (every approved/executed proposal in the
        // repository) leaked approvals ACROSS FILES (the unqualified
        // import:row:N ids collide) and, on Supabase, across
        // operators/desktops: an approval of row 42 in file A silently
        // bound row 42 of file B (a different family) to file A's target.
        const bindings = buildCurrentRunBindings(
          repos.identityResolution.observeProposals().get(),
          erAnalysis?.runId,
          erAnalysis?.rowObservationIds.values() ?? [],
        );
        if (bindings.size > 0) erMatcher = new ConfirmedEntityMatcher(bindings);
      }
      if (reservation) {
        if (!checkpoint || checkpoint.digest !== previewCtx.fileChecksum) throw new Error("Rechargez le fichier.");
        await reservation.track(checkpoint);
      }
      const engine = getEngine(erMatcher, reservation);
      const stop = engine.on("sheet:progress", ({ sheet, read, total, writing }) =>
        setCommitProgress({ phase: "importing", current: read, total,
          label: `${writing ? "Enregistrement" : "Lecture"} · ${sheet}` }));
      const flushing = engine.on("import:flush", () => setCommitProgress({
        phase: "flushing", current: 0, total: 0, label: "Enregistrement des opérations financières…",
      }));
      if (reservation) {
        activeWriter.current = reservation;
        setCanStop(true);
      }
      if (!journal || journal.scope !== scope || journal.digest !== previewCtx.fileChecksum) throw Error("Rechargez le fichier.");
      await recordJournal({ ...journal, confirmed: [...confirmed], status: "En cours" });
      const ctx = await engine.importFile(fileBytes, fileName, {
        checkEtat: true,
        dryRun: false,
        source: { user: session?.email ?? "unknown" },
        // T-660: the historical lane is explicit; the engine refuses any
        // sheet whose own period is not exactly this confirmed value.
        ...(historicalPeriod ? { historicalPeriod } : {}),
      }).finally(() => {
        activeWriter.current = null;
        setCanStop(false);
        stop();
        flushing();
      });
      if (reservation?.cancelled) throw new Error("Import arrêté");
      setCommitProgress({ phase: "reports", current: 0, total: 0, label: "Synchronisation…" });

      // SYNC QUEUE FIX: When Supabase IS configured, the importer's
      // RepositoryStorageAdapter has ALREADY written all data to Supabase
      // via the bulk methods (bulkAppend / bulkCollect / bulkImportInstallments)
      // or via the createParent / createStudent RPCs. Enqueuing 1,170 sync
      // entries that redundantly call the same upsert RPCs is wasteful and
      // fills the sync queue with no-op entries.
      //
      // The sync queue is now ONLY used when Supabase is NOT configured
      // (mock mode) — in that case the importer wrote to the mock store
      // and the queue is drained later when Supabase becomes available.
      const isSupabaseMode = isSupabaseConfigured();
      let enqueuedForSync = 0;
      if (!isSupabaseMode) {
        // Mock mode — enqueue sync entries so they're pushed when Supabase
        // comes online later. SYNC-305: the seam (extracted from this
        // component) appends the run's COVERAGE-REFRESHED schedule
        // snapshots read back from the store, so the queue's last write
        // per tranche is the refreshed stored coverage — never the
        // workbook's pre-refresh amounts.
        const batchInputs = await buildImportSyncBatchInputs(
          engine.getStorage(),
          ctx.runId,
          fileName,
        );
        if (batchInputs.length > 0) {
          await sync.enqueueBatch(batchInputs);
          enqueuedForSync = batchInputs.length;
        }
      }

      setCommitProgress({ phase: "reports", current: ctx.stats.rowsRead, total: ctx.stats.rowsRead, label: "Génération des rapports..." });

      // Capture report bytes from the engine. The engine generates the
      // bytes in-memory and does NOT auto-download them — the user must
      // click a "Download" button below. This fixes the "every Excel
      // upload generates another Excel + JSON file at the beginning and
      // at the end" bug where files were auto-downloaded on every commit.
      setReports(ctx.reports ?? null);
      setCommitCtx(ctx);
      const inserted = ctx.stats.rowsImported;
      const updated = ctx.stats.rowsUpdated;
      const skipped = ctx.stats.rowsSkipped;

      // Collect the per-row errors from the storage adapter so we can show
      // the user WHY rows were skipped (instead of the previous opaque
      // "X ignoré(s)" message). The adapter logs every parent/student
      // creation failure with the actual RPC error message.
      const storage = engine.getStorage();
      const skipErrors = storage instanceof RepositoryStorageAdapter
        ? storage.getErrorsForRun(ctx.runId)
        : [];
      if (skipErrors.length > 0) {
        setSkipErrors(skipErrors);
      }

      if (reservation && (ctx.errors.length || ctx.stats.rowsRejected)) {
        throw new Error("Des lignes n’ont pas été enregistrées. Rechargez le fichier et vérifiez l’aperçu.");
      }
      if (reservation && !skipErrors.length) {
        await reservation.complete();
        published.current = true;
      }
      await recordJournal({ ...journal, confirmed: [...confirmed], commitId: ctx.runId,
        status: skipErrors.length || ctx.errors.length || ctx.stats.rowsRejected ? "Partiel" : "Importé" });
      setCommitProgress({ phase: "done", current: ctx.stats.rowsRead, total: ctx.stats.rowsRead, label: "Import terminé" });
      if (!reservation) setStage("done");

      if (skipErrors.length > 0) {
        // Show a WARNING (not success) because rows were silently dropped.
        const firstErr = skipErrors[0];
        toast.showWarning(
          "Import partiel — lignes ignorées",
          `${inserted} inséré(s), ${updated} mis à jour, ${skipped} ignoré(s). ` +
          `Première erreur (ligne ${firstErr.rowIndex}, "${firstErr.identity}"): ${firstErr.error}. ` +
          `Voir la liste complète ci-dessous et la console (Ctrl+Shift+I).`,
        );
      } else {
        toast.showSuccess(
          "Import terminé",
          `${inserted} inséré(s), ${updated} mis à jour, ${skipped} ignoré(s) en ${ctx.durationMs ?? 0} ms. ${enqueuedForSync} enregistrement(s) en file d'attente de synchronisation.`,
        );
      }
      onImported?.(inserted);

      if (!reservation) await drainSyncQueue();
      return skipErrors.length === 0;
    } catch (e) {
      if (published.current) {
        // The server already committed. Do not classify a local journal failure
        // as a failed import or encourage a second upload of the same workbook.
        setAlert({ tone: "warning", title: "Import enregistré sur le serveur",
          description: "La finalisation locale a échoué. Vérifiez le stockage de ce poste avant de créer une copie. Ne réimportez pas le fichier." });
        return true;
      }
      if (journal) await recordJournal({ ...journal, confirmed: [...confirmed], status: "Interrompu" }).catch(() => undefined);
      reset();
      setAlert({
        tone: "error",
        title: "Import interrompu · Vérifiez les opérations déjà enregistrées",
        description: reservation?.cancelled
          ? "Import arrêté. Rechargez le fichier pour vérifier l’aperçu avant de reprendre."
          : e instanceof Error ? e.message : String(e),
      });
    } finally {
      // PERF-504 (T-420): always resume the bridge — ONE refreshAll from a
      // healthy pool replaces the storm the import's ~1,400 realtime events
      // would otherwise have triggered. Runs on success AND on failure.
      await resumeFinancialRealtime().catch(() => {
        /* the bridge is an enhancement — never surface its failure */
      });
    }
  }

  // ── T-438: the ER-PMAE review flow's derived data + decision handler ──
  const erPendingProposals = erAnalysis?.proposals.filter((p) => p.status === "proposed") ?? [];
  const parentsById = useMemo(() => {
    const m = new Map<string, { displayName: string | null; code: string; phone: string }>();
    for (const p of repos.parents.observe().get()) {
      m.set(p.id, { displayName: p.displayName, code: p.code, phone: p.phone });
    }
    return m;
  }, [repos.parents]);
  const rowsByObservationId = useMemo(() => {
    // T-439 (IDENT-103): source-qualified keys — the same convention the
    // analysis persisted (an unqualified key collides across files).
    const m = new Map<string, { record: ImportRecord; rowIndex: number }>();
    const sourceSystem = fileName ? `xlsx:${fileName}` : undefined;
    for (const r of erRows) m.set(erImportRowObservationId(r.rowIndex, sourceSystem), r);
    return m;
  }, [erRows, fileName]);

  async function decideErProposal(proposal: ErMatchProposal, decision: "approve" | "reject"): Promise<void> {
    if (!session) return;
    setErBusy(true);
    try {
      const res = await repos.identityResolution.decideProposal({
        proposalId: proposal.id,
        decision,
        actorId: session.userId,
        actorName: session.displayName,
        rationale:
          decision === "approve"
            ? `Import ${fileName ?? ""} — rapprochement confirmé`
            : `Import ${fileName ?? ""} — rapprochement rejeté`,
      });
      if (res.ok) {
        // Refresh the analysis view from the repository (the decision landed).
        setErAnalysis((prev) =>
          prev
            ? {
                ...prev,
                proposals: prev.proposals.map((p) =>
                  p.id === proposal.id
                    ? { ...p, status: decision === "approve" ? ("approved" as const) : ("rejected" as const) }
                    : p,
                ),
              }
            : prev,
        );
        toast.showSuccess(
          decision === "approve"
            ? "Rapprochement approuvé — la ligne sera rattachée à la famille existante lors de l'import."
            : "Rapprochement rejeté — la paire ne sera plus proposée (contrainte négative).",
        );
      } else {
        toast.showError("Décision impossible", res.error.message);
      }
    } finally {
      setErBusy(false);
    }
  }

  const showFooter = stage === "preview" || stage === "done";
  const totalRows = previewCtx?.stats.rowsRead ?? 0;
  const totalErrors = previewCtx?.errors.length ?? 0;
  const canCommit = journal?.scope === scope && journal?.previewId === previewCtx?.runId && (!useSupabase || (!!checkpoint && (!checkpoint.incomplete || recoveryReviewed))) &&
    !parsing && !erBusy && !totalErrors && !!previewCtx?.stats.rowsImported &&
    importCommitGate(conflictReport, totalRows, conflictAcknowledged, previewCtx.historicalPreview, confirmed).canCommit;

  return (
    <>
    <UnifiedModal
      open={open}
      onOpenChange={(o) => {
        if (!o && (parsing || stage === "committing")) return; // don't close while committing
        onOpenChange(o);
        if (!o) setTimeout(reset, 200);
      }}
      size="lg"
      variant="dialog"
      icon={FileSpreadsheet}
      iconTone="primary"
      title="Import Excel — Suivis clients"
      description="Choisissez un classeur et vérifiez l’aperçu avant de confirmer."
      alert={alert}
      onDismissAlert={() => setAlert(null)}
      footer={
        showFooter ? (
          <>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {stage === "done" ? "Fermer" : "Annuler"}
            </Button>
            {stage === "preview" && !previewCtx?.historicalPreview && (
              <Button onClick={() => void commit()} disabled={!canCommit}>
                <FileUp className="h-4 w-4" /> Importer ({previewCtx?.stats.rowsImported})
              </Button>
            )}
            {stage === "done" && (
              <Button onClick={() => onOpenChange(false)}>
                <CheckCircle2 className="h-4 w-4" /> Terminé
              </Button>
            )}
          </>
        ) : null
      }
    >
      {/* Hidden file input — rendered at ALL stages (not only "select")
          so the preview stage's "Changer" button can trigger it.
          FIX: previously the input only mounted during the select stage,
          so `fileInputRef.current` was null in the preview stage and the
          "Changer" button did nothing. */}
      <input
        ref={fileInputRef}
        data-workbook-dialog={open || undefined}
        id="excel-import-file-input"
        type="file"
        accept=".xlsx,.xlsm"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            // Switching files restarts the pipeline from a clean preview.
            setStage("select");
            void handleFile(f);
          }
        }}
      />

      {open && !parsing && session && scope && (stage === "select" || stage === "preview") &&
        <ImportJournalPanel key={scope + (journal?.id ?? "")} scope={scope} session={session} current={journal?.id} />}
      {/* Stage: select file */}
      {stage === "select" && (
        <div className="space-y-4">
          <label
            htmlFor="excel-import-file-input"
            className="flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed border-border p-8 cursor-pointer hover:bg-accent/5 transition-colors"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              {parsing ? <Loader2 className="h-6 w-6 animate-spin" /> : <Upload className="h-6 w-6" />}
            </div>
            <div className="text-center">
              <p className="text-sm font-medium">
                {parsing ? inspection : "Cliquez ou déposez un fichier .xlsx"}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Format attendu : Suivis clients — feuilles ETAT / BON / Devis / REF.
              </p>
            </div>
          </label>
          <div className="rounded-md bg-muted/30 p-3 text-xs text-muted-foreground">
            Feuilles acceptées · ETAT, BON, Devis et REF. Conservez les en-têtes du modèle.
          </div>
        </div>
      )}

      {/* Stage: preview */}
      {stage === "preview" && previewCtx && (
        <div className="space-y-4">
          {conflictReport?.suspended && <p role="alert" className="text-sm text-status-warning">
            {importCommitGate(conflictReport, totalRows, true).reason}
          </p>}
          {conflictReport && !conflictReport.suspended && conflictReport.confirmations.map(c =>
            <label key={c.id} className="flex items-start gap-2 border p-2 text-sm">
              <input type="checkbox" data-cell-confirm data-row={c.row} checked={confirmed.has(c.id)}
                onChange={event => {
                  const next = new Set(confirmed);
                  if (event.target.checked) next.add(c.id); else next.delete(c.id);
                  setConfirmed(next);
                }} />
              <span>{c.sheet} · Ligne {c.row} · {c.student} · {c.label}
                {c.retained != null && c.alternative != null &&
                  ` · Je confirme le montant de la ligne ${c.earlierRow} (${formatDzd(c.retained)}). La ligne ${c.row} (${formatDzd(c.alternative)}) ne sera pas ajoutée pour cette rubrique.`}
              </span>
            </label>)}
          {checkpoint?.otherPending && (
            <p className="text-sm text-status-warning">Un autre fichier reste à vérifier après un import interrompu.</p>
          )}
          {checkpoint?.incomplete && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={recoveryReviewed}
                onChange={event => setRecoveryReviewed(event.target.checked)} />
              Import interrompu. J’ai vérifié les opérations déjà enregistrées avant de reprendre.
            </label>
          )}
          <div className="flex items-center justify-between rounded-md border border-border p-3">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-primary" />
              <span className="text-sm font-medium">{fileName}{previewCtx.historicalPreview ? ` · ${previewCtx.historicalPreview}` : ""}</span>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={previewCtx.historicalPreview ? "secondary" : canCommit ? "default" : "destructive"}>
                {previewCtx.stats.rowsRead} ligne(s)
              </Badge>
              {totalErrors > 0 && (
                <Badge variant="destructive">{totalErrors} erreur(s)</Badge>
              )}
              {previewCtx.stats.warnings > 0 && (
                <Badge variant="secondary">{previewCtx.stats.warnings} avertissement(s)</Badge>
              )}
              <Button size="sm" variant="ghost" onClick={() => fileInputRef.current?.click()}>
                <X className="h-3 w-3" /> Changer
              </Button>
              {previewCtx.historicalPreview && (
                <Button
                  size="sm"
                  variant="default"
                  disabled={!canCommit}
                  onClick={() => setHistoricalConfirm(previewCtx.historicalPreview ?? null)}
                >
                  <FileUp className="h-3 w-3" /> Enregistrer pour {previewCtx.historicalPreview}
                </Button>
              )}
            </div>
          </div>

          {/* T-438 (issues #15/#16): the ER-PMAE review/confirmation flow.
              NOTHING below renders when the experimental flag is OFF (INV-40),
              and NOTHING binds until each proposal is explicitly confirmed
              (INV-50) — the commit then routes the approved rows to the
              EXISTING families through the canonical write path. */}
          {erAnalysis && erAnalysis.proposals.length > 0 && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Résolution d'identité (ER-PMAE) — {erPendingProposals.length} rapprochement(s) à confirmer
                </p>
                <Badge variant="secondary" className="font-mono text-[10px]">
                  expérimental
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Le moteur détecte que certaines lignes correspondent probablement à des familles
                déjà enregistrées. Approuvez chaque rapprochement pour rattacher la ligne à la
                famille existante lors de l'import ; sans décision, la ligne suit le chemin
                standard. Aucune donnée n'est fusionnée sans votre confirmation.
              </p>
              <ul className="space-y-2 max-h-64 overflow-y-auto">
                {erAnalysis.proposals.map((p) => {
                  const row = rowsByObservationId.get(p.aObservationId);
                  const targetId = p.bObservationId.startsWith("canonical:")
                    ? p.bObservationId.slice("canonical:".length)
                    : null;
                  const target = targetId ? parentsById.get(targetId) : undefined;
                  const decided = p.status !== "proposed";
                  return (
                    <li key={p.id} className="rounded-md border border-border bg-background p-3 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="font-mono text-[10px]">
                          Ligne {row?.rowIndex ?? "?"}
                        </Badge>
                        <span className="text-xs font-medium truncate max-w-[180px]">
                          {String(row?.record.nom ?? "(sans nom)")}
                        </span>
                        <span className="text-xs text-muted-foreground">→</span>
                        <span className="text-xs font-medium truncate max-w-[220px]">
                          {target?.displayName ?? target?.code ?? p.bObservationId}
                          {target ? ` (${target.code})` : ""}
                        </span>
                        <Badge
                          variant={p.score.band === "definite" ? "default" : p.score.band === "probable" ? "secondary" : "outline"}
                          className="font-mono text-[10px]"
                        >
                          {p.score.band} · {(p.score.confidence * 100).toFixed(0)} %
                        </Badge>
                        {decided && (
                          <Badge variant={p.status === "approved" || p.status === "executed" ? "default" : "destructive"} className="text-[10px]">
                            {p.status === "approved" || p.status === "executed" ? "approuvé" : p.status === "rejected" ? "rejeté" : p.status}
                          </Badge>
                        )}
                      </div>
                      <ul className="space-y-0.5">
                        {p.score.evidence.slice(0, 3).map((ev, i) => (
                          <li key={i} className="text-[11px] text-muted-foreground">• {ev.detail}</li>
                        ))}
                      </ul>
                      {!decided && (
                        <div className="flex gap-2 pt-1">
                          <Button size="sm" disabled={erBusy} onClick={() => void decideErProposal(p, "approve")}>
                            Approuver
                          </Button>
                          <Button size="sm" variant="outline" disabled={erBusy} onClick={() => void decideErProposal(p, "reject")}>
                            Rejeter
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {erAnalysis && erAnalysis.proposals.length === 0 && (
            <div className="rounded-md border border-border p-3">
              <p className="text-xs text-muted-foreground">
                Résolution d'identité (ER-PMAE, expérimental) : aucun rapprochement détecté pour ce
                fichier — {erAnalysis.stats.unbound} nouvelle(s) famille(s) seront créées par le
                chemin standard.
              </p>
            </div>
          )}

          {/* T-638 (FIN-115): the financial conflict analysis — what the
              commit would write, compared against the registered books
              BEFORE anything is committed. The panel is quiet when the
              projection is clean; every ambiguous class names its evidence
              and gates the commit on an explicit review acknowledgment. */}
          {conflictReport && conflictReport.summary.projectedPayments > 0 && (
            <div
              className={`rounded-md border p-3 space-y-2 ${
                conflictReport.summary.requiresReview > 0
                  ? "border-amber-500/40 bg-amber-500/5"
                  : "border-border"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium flex items-center gap-2">
                  {conflictReport.summary.requiresReview > 0 ? (
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  )}
                  Analyse financière — {conflictReport.summary.projectedPayments} paiement(s) projeté(s)
                </p>
                {conflictReport.pureReimport && (
                  <Badge variant="secondary">ré-import sans changement</Badge>
                )}
              </div>

              <p className="text-xs text-muted-foreground">
                {conflictReport.summary.newPayments} nouveau(x) ·{" "}
                {conflictReport.summary.existingMatches} déjà importé(s) à l'identique
                {conflictReport.summary.requiresReview > 0
                  ? ` · ${conflictReport.summary.requiresReview} point(s) à examiner (${[
                      conflictReport.summary.potentialDuplicates > 0
                        ? `${conflictReport.summary.potentialDuplicates} doublon(s) possible(s)`
                        : null,
                      conflictReport.summary.conflicts > 0
                        ? `${conflictReport.summary.conflicts} conflit(s)`
                        : null,
                      conflictReport.summary.partialOrCorrections > 0
                        ? `${conflictReport.summary.partialOrCorrections} partiel(s)/correction(s)`
                        : null,
                      conflictReport.summary.insufficientInfo > 0
                        ? `${conflictReport.summary.insufficientInfo} information(s) insuffisante(s)`
                        : null,
                      conflictReport.summary.overpayments > 0
                        ? `${conflictReport.summary.overpayments} surpaiement(s)`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(", ")})`
                  : " — aucun conflit détecté"}
                .{" "}
                {conflictReport.summary.trancheChanges > 0
                  ? `${conflictReport.summary.trancheChanges} total(s) de tranche modifié(s) — voir le détail ci-dessous.`
                  : ""}
              </p>

              {conflictReport.overlaps.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer font-medium">
                    {conflictReport.overlaps.length} paiement(s) déjà compté(s) · aucun ajout au total
                  </summary>
                  <ul className="mt-2 max-h-48 space-y-2 overflow-auto">
                    {conflictReport.overlaps.map((item, index) => (
                      <li key={index}>
                        <strong>{item.student}</strong> · {item.label} · ligne {item.rowIndex}
                        <p>
                          {item.previousRow ? `Déjà compté ligne ${item.previousRow}` : "Déjà enregistré"} · {formatDzd(item.retained)}
                          {item.changed && ` · Fichier ${formatDzd(item.incoming)}. Vérifiez le reçu avant toute correction.`}
                        </p>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {conflictReport.findings.length > 0 && (
                <ul className="space-y-2 max-h-64 overflow-y-auto">
                  {conflictReport.findings.map((f) => (
                    <li key={f.id} className="rounded-md border border-border bg-background p-2.5 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            f.class === "conflicting_information" || f.class === "confirmed_duplicate"
                              ? "destructive"
                              : f.class === "distinct"
                                ? "outline"
                                : "secondary"
                          }
                          className="text-[10px]"
                        >
                          {PAYMENT_CONFLICT_CLASS_LABELS_FR[f.class as PaymentConflictClass]}
                        </Badge>
                        {f.rowIndex !== null && (
                          <Badge variant="outline" className="font-mono text-[10px]">
                            Ligne {f.rowIndex}
                          </Badge>
                        )}
                        <span className="text-xs font-medium truncate max-w-[200px]">
                          {f.parentLabel}
                        </span>
                        {f.studentLabel && (
                          <span className="text-xs text-muted-foreground truncate max-w-[160px]">
                            · {f.studentLabel}
                          </span>
                        )}
                        {f.incomingAmount !== null && (
                          <span className="text-xs font-mono">
                            {formatDzd(f.incomingAmount)}
                            {f.existingAmount !== null && (
                              <span className="text-muted-foreground">
                                {" "}vs {formatDzd(f.existingAmount)}
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground">{f.reason}</p>
                      {(f.matchingEvidence.length > 0 || f.missingEvidence.length > 0) && (
                        <details className="text-[11px] text-muted-foreground">
                          <summary className="cursor-pointer select-none">Détails de la comparaison</summary>
                          <ul className="mt-1 space-y-0.5">
                            {f.matchingEvidence.map((e, i) => (
                              <li key={`m${i}`}>✓ {e}</li>
                            ))}
                            {f.differingEvidence.map((e, i) => (
                              <li key={`d${i}`}>✗ {e}</li>
                            ))}
                            {f.missingEvidence.map((e, i) => (
                              <li key={`x${i}`}>? {e}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {conflictReport.families.length > 0 && (
                <details className="text-[11px] text-muted-foreground">
                  <summary className="cursor-pointer select-none">
                    Situation par famille — {conflictReport.families.length} groupe(s) concerné(s)
                  </summary>
                  <div role="region" aria-label={tableLabel("familyTotals")} tabIndex={0}
                    className="mt-2 max-h-56 max-w-full overflow-auto rounded-sm border border-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                    <table className="w-full border-collapse text-xs leading-5 tabular-nums [&_tbody_tr]:border-t [&_tbody_tr]:border-border/60 [&_tbody_tr:hover]:bg-muted/40 [&_th]:whitespace-nowrap [&_th]:font-medium">
                      <thead className="sticky top-0 bg-background">
                        <tr className="bg-muted/50 text-left text-muted-foreground">
                          <th scope="col" className="p-2 font-medium">Famille / élève</th>
                          <th scope="col" className="p-2 font-medium">Objet</th>
                          <th scope="col" className="p-2 font-medium text-right">Actuel</th>
                          <th scope="col" className="p-2 font-medium text-right">Import</th>
                          <th scope="col" className="p-2 font-medium text-right">Projeté</th>
                          <th scope="col" className="p-2 font-medium text-right">Attendu</th>
                        </tr>
                      </thead>
                      <tbody>
                        {conflictReport.families.map((r, i) => (
                          <tr key={i} className={r.overpaid ? "text-amber-700 dark:text-amber-400" : undefined}>
                            <td className="p-2 min-w-40 break-words [overflow-wrap:anywhere]">
                              {r.parentLabel}
                              {r.studentLabel ? ` · ${r.studentLabel}` : ""}
                            </td>
                            <td className="p-2">
                              {r.category ? paymentCategoryLabelFr(r.category as PaymentCategory) : "—"}
                            </td>
                            <td className="p-2 text-right whitespace-nowrap">{formatDzd(r.currentPaid)}</td>
                            <td className="p-2 text-right whitespace-nowrap">{formatDzd(r.incoming)}</td>
                            <td className="p-2 text-right whitespace-nowrap font-medium">{formatDzd(r.projectedPaid)}</td>
                            <td className="p-2 text-right whitespace-nowrap">
                              {r.expectedTotal !== null ? formatDzd(r.expectedTotal) : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}

              {!conflictReport.suspended && conflictReport.summary.requiresReview > 0 && (
                <label className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-background p-2 cursor-pointer">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={conflictAcknowledged}
                    onChange={(e) => setConflictAcknowledged(e.target.checked)}
                  />
                  <span className="text-xs">
                    J'ai examiné les {conflictReport.summary.requiresReview} avertissement(s)
                    financier(s) ci-dessus. Cette case ne tranche aucune alerte. En cas de désaccord,
                    consignez votre décision dans le journal puis corrigez la source avant de la recharger.
                  </span>
                </label>
              )}
            </div>
          )}

          {/* Per-sheet stats */}
          {previewCtx.sheetResults.length > 0 && (
            <div role="region" aria-label={tableLabel("sheets")} tabIndex={0}
              className="max-w-full overflow-auto rounded-sm border border-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <table className="w-full border-collapse text-xs leading-5 tabular-nums [&_tbody_tr]:border-t [&_tbody_tr]:border-border/60 [&_tbody_tr:hover]:bg-muted/40 [&_th]:whitespace-nowrap [&_th]:font-medium">
                <thead className="bg-muted/50 text-muted-foreground">
                  <tr>
                    <th scope="col" className="text-left p-2">Feuille</th>
                    <th scope="col" className="text-right p-2">Lues</th>
                    <th scope="col" className="text-right p-2">À examiner</th>
                    <th scope="col" className="text-right p-2">Ignorées</th>
                    <th scope="col" className="text-right p-2">Rejetées</th>
                  </tr>
                </thead>
                <tbody>
                  {previewCtx.sheetResults.map((s, i) => (
                    <tr key={i}>
                      <td className="p-2 font-medium">{s.sheet}</td>
                      <td className="p-2 text-right whitespace-nowrap">{s.rowsRead}</td>
                      <td className="p-2 text-right whitespace-nowrap text-status-success">{s.rowsImported}</td>
                      <td className="p-2 text-right whitespace-nowrap text-muted-foreground">{s.rowsSkipped}</td>
                      <td className="p-2 text-right whitespace-nowrap text-status-danger">{s.rowsRejected}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Error list */}
          {previewCtx.errors.length > 0 && (
            <div className="rounded-md border border-status-danger/30 bg-status-danger/5 p-3 max-h-32 overflow-y-auto">
              <p className="text-xs font-medium text-status-danger mb-1">
                Erreurs de validation ({previewCtx.errors.length}) :
              </p>
              <ul className="space-y-0.5 text-xs">
                {previewCtx.errors.slice(0, 20).map((e, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="font-mono text-status-danger shrink-0">
                      {e.sheet ?? "Feuille"} · ligne {e.rowIndex ?? "?"}
                    </span>
                    <span className="text-muted-foreground">{e.message}</span>
                  </li>
                ))}
                {previewCtx.errors.length > 20 && (
                  <li className="text-muted-foreground italic">
                    + {previewCtx.errors.length - 20} autre(s) erreur(s)…
                  </li>
                )}
              </ul>
            </div>
          )}

          <details className="text-xs text-muted-foreground">
            <summary>Diagnostic technique</summary>
            <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 font-mono">
              <span>Run ID :</span><span className="text-foreground">{previewCtx.runId}</span>
              <span>Checksum :</span><span className="text-foreground truncate">{previewCtx.fileChecksum?.slice(0, 24)}…</span>
              <span>Taille :</span><span className="text-foreground">{previewCtx.fileSize} octets</span>
              <span>Durée :</span><span className="text-foreground">{previewCtx.durationMs ?? 0} ms</span>
            </div>
          </details>
        </div>
      )}

      {/* Stage: committing */}
      {stage === "committing" && (
        <div className="flex flex-col items-center justify-center gap-4 py-8">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p role="status" className="text-sm font-medium">{commitProgress?.label ?? "Préparation…"}</p>
          {canStop && (
            <Button variant="outline" onClick={() => {
              activeWriter.current?.cancel();
              setCanStop(false);
            }}>
              Arrêter l’import
            </Button>
          )}
          {commitProgress && commitProgress.total > 0 && (
            <span className="text-xs tabular-nums">{commitProgress.current} / {commitProgress.total} lignes</span>
          )}
        </div>
      )}

      {/* Stage: done */}
      {stage === "done" && commitCtx && (
        <div className="space-y-4">
          <div className={`rounded-md border p-4 text-center ${skipErrors.length > 0 ? "border-status-warning/40 bg-status-warning/5" : "border-status-success/40 bg-status-success/5"}`}>
            {skipErrors.length > 0 ? (
              <AlertTriangle className="h-10 w-10 text-status-warning mx-auto mb-2" />
            ) : (
              <CheckCircle2 className="h-10 w-10 text-status-success mx-auto mb-2" />
            )}
            <p className={`text-base font-medium ${skipErrors.length > 0 ? "text-status-warning" : "text-status-success"}`}>
              {skipErrors.length > 0 ? "Import partiel" : "Import réussi"}
            </p>
            <p className="text-sm text-muted-foreground mt-1">
              {commitCtx.stats.rowsImported} inséré(s), {commitCtx.stats.rowsUpdated} mis à jour, {commitCtx.stats.rowsSkipped} ignoré(s) en {commitCtx.durationMs ?? 0} ms.
            </p>
            {!!commitCtx.reconciliation?.existingSame && (
              <p className="text-sm text-muted-foreground">
                {commitCtx.reconciliation.existingSame} opération(s) financière(s) déjà enregistrée(s) à l’identique.
              </p>
            )}
            {commitCtx.reconciliation && commitCtx.reconciliation.conflicts > 0 && (
              <p className="text-sm text-status-warning mt-2">
                {commitCtx.reconciliation.conflicts} montant(s) différent(s) entre ce classeur et le
                registre conservé — à examiner (détail dans les avertissements du rapport).
              </p>
            )}
          </div>

          {published.current && <p role="status" className="text-sm">
            Import enregistré sur le serveur. Fermez cette fenêtre pour actualiser les dossiers ou créer une copie chiffrée sur ce poste. Ne réimportez pas le fichier.
          </p>}

          {/* Skip errors — the actual reason rows were dropped */}
          {skipErrors.length > 0 && (
            <div className="rounded-md border border-status-danger/30 bg-status-danger/5 p-3 max-h-48 overflow-y-auto">
              <p className="text-xs font-medium text-status-danger">
                {skipErrors.length} ligne(s) non enregistrée(s). Vérifiez les lignes concernées avant de reprendre.
              </p>
              <details className="mt-2 text-xs">
                <summary className="cursor-pointer">Détails pour l’assistance (20 premières erreurs)</summary>
                <ul className="mt-2 space-y-1 break-words">
                  {skipErrors.slice(0, 20).map((e, i) => (
                    <li key={i}>
                      Ligne {e.rowIndex} ({e.identity}) — {typeof e.error === "object" ? JSON.stringify(e.error) : String(e.error)}
                    </li>
                  ))}
                </ul>
              </details>
            </div>
          )}

          {/* Report downloads — opt-in via buttons (no auto-download) */}
          {reports && (reports.json || reports.excel) && (
            <div className="rounded-md border border-border p-3">
              <p className="text-xs font-medium text-foreground mb-2 flex items-center gap-1.5">
                <Download className="h-3.5 w-3.5" /> Rapports disponibles
              </p>
              <p className="text-[10px] text-muted-foreground mb-2">
                Cliquez sur un bouton pour télécharger le rapport. Les fichiers ne sont plus générés automatiquement.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {reports.json && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadReport(reports.json!, "application/json")}
                  >
                    <FileJson className="h-3.5 w-3.5" /> JSON
                  </Button>
                )}
                {reports.excel && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadReport(
                        reports.excel!,
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                      )
                    }
                  >
                    <FileText className="h-3.5 w-3.5" /> Excel
                  </Button>
                )}
              </div>
              <p className="text-[10px] text-muted-foreground mt-2">
                Le rapport Excel contient 3 feuilles : Résumé, Lignes rejetées, Avertissements.
              </p>
            </div>
          )}

          {/* Audit log entry confirmation */}
          <div className="rounded-md bg-muted/30 p-3 text-xs text-muted-foreground">
            Historique disponible dans Paramètres → Audit.
          </div>

          {commitCtx.errors.length > 0 && (
            <div className="rounded-md border border-status-warning/30 bg-status-warning/5 p-3 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-status-warning mt-0.5 shrink-0" />
              <p className="text-xs text-muted-foreground">
                Note: {commitCtx.errors.length} ligne(s) avec erreurs ont été ignorées.
              </p>
            </div>
          )}
        </div>
      )}
    </UnifiedModal>

      {/* T-660: the historical posting confirmation. The preview is
          read-only until the clerk explicitly confirms the exact period;
          the engine then refuses any sheet whose own period differs. */}
      <ConfirmModal
        open={historicalConfirm !== null}
        onOpenChange={(open) => { if (!open) setHistoricalConfirm(null); }}
        title={`Enregistrer l'année ${historicalConfirm ?? ""} ?`}
        description={
          <>
            Ce classeur sera enregistré pour l'année scolaire{" "}
            <strong>{historicalConfirm}</strong>. Les dossiers, inscriptions et
            paiements de l'année en cours ne sont pas modifiés. Les reçus existants
            sont conservés et chaque écriture reste rattachée à cette année
            historique. Vérifiez l'aperçu avant de confirmer.
          </>
        }
        confirmLabel={`Enregistrer pour ${historicalConfirm ?? ""}`}
        cancelLabel="Annuler"
        onConfirm={async () => {
          const period = historicalConfirm;
          setHistoricalConfirm(null);
          if (period) await commit(period);
        }}
      />
    </>
  );
}
