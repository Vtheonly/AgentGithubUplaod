import { expect, it } from "vitest";
import { buildImportSyncBatchInputs, type ImportSyncStorage } from "../../infrastructure/sync/import-sync-enqueue";

it("keeps unaffected rows and the last position and amount of each refreshed tranche", async () => {
  const row = (label: string, amountDue: number) => ({
    kind: "installment" as const,
    entity: { parentId: "P", studentId: "S", category: "tuition", label, amountDue },
  });
  const initial = [row("FI", 1), row("Tranche 1", 2), row("Tranche 3", 3), row("Tranche 1", 4)];
  const updates = [row("Tranche 1", 5), row("FI", 6), row("Tranche 2", 7), row("Tranche 1", 8)];
  const storage = {
    listInsertedForRun: async () => [{ entities: initial }],
    listCoverageRefreshedForRun: async () => updates,
  } as unknown as ImportSyncStorage;
  const batch = await buildImportSyncBatchInputs(storage, "run", "book");
  expect(batch.map(r => r.payload.amountDue)).toEqual([1, 3, 7, 8]);
});
