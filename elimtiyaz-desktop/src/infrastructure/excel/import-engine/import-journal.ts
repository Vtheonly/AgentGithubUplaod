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

// Only the evaluated payment cells and findings stay on this workstation.
// Never archive the original workbook, account credentials or contact columns.
async function transact<T>(mode: IDBTransactionMode, run: (tx: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("el-imtiyaz.excel-reviews", 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("runs", { keyPath: ["scope", "id"] }).createIndex("scope", "scope");
      open.result.createObjectStore("evidence");
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(["runs", "evidence"], mode);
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
