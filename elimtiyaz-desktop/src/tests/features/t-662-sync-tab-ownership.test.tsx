import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SyncTab } from "../../features/settings/sync-tab";
import { SyncProvider, _resetSyncProviderForTests } from "../../app/providers/sync-provider";
import { RepositoryProvider, mockRepositories } from "../../app/providers/repository-provider";
import { ToastProvider } from "../../app/providers/toast-provider";
import { TooltipProvider } from "../../shared/ui/tooltip";
import {
  getSyncQueueStore,
  _resetSyncQueueStoreForTests,
} from "../../infrastructure/sync/sync-queue-store";
import type { SyncQueueEntry } from "../../infrastructure/sync/sync-types";

const auth = vi.hoisted(() => ({
  session: { userId: "alpha", tenantId: "one", permissions: new Set<string>() },
}));
vi.mock("../../app/providers/auth-provider", () => ({ useAuth: () => auth }));

function Settings() {
  return (
    <RepositoryProvider repositories={mockRepositories}>
      <SyncProvider>
        <TooltipProvider>
          <ToastProvider><SyncTab /></ToastProvider>
        </TooltipProvider>
      </SyncProvider>
    </RepositoryProvider>
  );
}

function failedEntry(actorId: string, tenantId: string): SyncQueueEntry {
  const id = actorId + "-" + tenantId;
  return {
    id, actorId, tenantId, sourceFile: id + ".xlsx",
    entity: "parent", operation: "insert", status: "failed",
    payload: {}, isMock: false, attempts: 5, queuedAt: new Date().toISOString(),
    lastAttemptAt: null, lastError: null,
  };
}

it("T-662 closes a pending clear on account change and keeps other operators and schools intact", async () => {
  auth.session = { ...auth.session, userId: "alpha" };
  const store = getSyncQueueStore();
  await store.init();
  await store.addBatch([
    failedEntry("alpha", "one"), failedEntry("beta", "one"), failedEntry("alpha", "two"),
  ]);
  const view = render(<Settings />);
  try {
    await screen.findByText("alpha-one.xlsx");
    expect(screen.queryByText("beta-one.xlsx")).toBeNull();
    expect(screen.queryByText("alpha-two.xlsx")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Vider ma file" }));
    await screen.findByRole("button", { name: "Vider" });

    auth.session = { ...auth.session, userId: "beta" };
    view.rerender(<Settings />);
    await screen.findByText("beta-one.xlsx");
    expect(screen.queryByText("alpha-one.xlsx")).toBeNull();
    expect(screen.queryByRole("button", { name: "Vider" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Vider ma file" }));
    fireEvent.click(await screen.findByRole("button", { name: "Vider" }));
    await waitFor(async () => expect(await store.get("beta-one")).toBeNull());
    expect((await store.listAll()).map(row => row.id).sort()).toEqual(["alpha-one", "alpha-two"]);
  } finally {
    view.unmount();
    _resetSyncProviderForTests();
    await _resetSyncQueueStoreForTests();
  }
});
