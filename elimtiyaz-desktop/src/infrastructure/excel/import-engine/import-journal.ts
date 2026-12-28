import type { PaymentConflictReview } from "../../../domain/repository/payment-conflict-review-repository";
import type { ImportPaymentConflictReport } from "./payment-conflict-preview";
import { fileChecksum } from "./utils/checksum";

export type JournalStatus = "Lecture" | "Refusé" | "Aperçu" | "Suspendu" | "En cours" | "Interrompu" | "Partiel" | "Importé";
export interface JournalRun {
  scope: string;
  id: string;
  at: string;
  file: string;
  digest: string;
  status: JournalStatus;
  rows?: number;
  errors?: number;
  year?: string;
  version?: string;
  commitId?: string;
  previewId?: string;
  confirmed?: string[];
}
export interface JournalEvidence {
  report: ImportPaymentConflictReport | null;
  issues: { sheet: string; rowIndex: number; message: string }[];
}

// Private to the current workstation profile. Contains personal and financial
// evidence, never the workbook bytes, authentication data or service secrets.
async function transact<T>(mode: IDBTransactionMode, run: (tx: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("el-imtiyaz.excel-reviews", 2);
    open.onupgradeneeded = event => {
      open.result.createObjectStore("decisions", { autoIncrement: true }).createIndex("run", ["scope", "id"]);
      if (event.oldVersion >= 1) return;
      open.result.createObjectStore("runs", { keyPath: ["scope", "id"] }).createIndex("scope", "scope");
      open.result.createObjectStore("evidence");
    };
    let blocked = false;
    open.onblocked = () => { blocked = true; reject(Error("Journal ouvert sur un autre onglet")); };
    open.onsuccess = () => {
      if (blocked) open.result.close();
      else resolve(open.result);
    };
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(["runs", "evidence", "decisions"], mode);
      tx.onabort = () => reject(tx.error);
      try {
        const request = run(tx);
        tx.oncomplete = () => resolve(request.result);
      } catch (err) {
        tx.abort();
        reject(err);
      }
    });
  } finally {
    db.close();
  }
}

export async function startJournal(scope: string, file: string, bytes: Uint8Array): Promise<JournalRun> {
  if (!scope) throw Error("Session absente");
  const run: JournalRun = {
    scope, file, id: crypto.randomUUID(), at: new Date().toISOString(),
    digest: await fileChecksum(bytes), status: "Lecture",
  };
  await transact("readwrite", tx => tx.objectStore("runs").add(run));
  return run;
}

export async function recordJournal(run: JournalRun, evidence?: JournalEvidence) {
  await transact("readwrite", tx => {
    if (evidence) tx.objectStore("evidence").add(evidence, [run.scope, run.id]);
    return tx.objectStore("runs").put(run);
  });
}

export async function listJournal(scope: string): Promise<JournalRun[]> {
  const rows = await transact<JournalRun[]>("readonly", tx => tx.objectStore("runs").index("scope").getAll(scope));
  return rows.sort((a,b) => b.at.localeCompare(a.at));
}

export function readEvidence(scope: string, id: string): Promise<JournalEvidence | undefined> {
  return transact("readonly", tx => tx.objectStore("evidence").get([scope, id]));
}

// Preserve each acknowledged revision even if the current-review repository
// replaces its row or an offline process restarts with an empty repository.
export async function appendDecision(run: JournalRun, review: PaymentConflictReview) {
  if (review.origin !== "import" || !review.findingKey.startsWith(`excel:${run.id}:`)) {
    throw Error("Décision sans lien avec cette lecture");
  }
  await transact("readwrite", tx => tx.objectStore("decisions").add({ scope: run.scope, id: run.id, review }));
}

export async function decisionHistory(run: JournalRun): Promise<PaymentConflictReview[]> {
  const rows = await transact<{ review: PaymentConflictReview }[]>("readonly",
    tx => tx.objectStore("decisions").index("run").getAll([run.scope, run.id]));
  return rows.map(row => row.review);
}
