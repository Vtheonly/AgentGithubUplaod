/**
 * T-662 — the parent edit modal must not block unrelated edits on legacy
 * imported parents whose first_name is legitimately empty (the canonical
 * TUTEUR rules store the family name only).
 *
 * WHAT THIS SUITE PINS (the 67a199a "isolate edits from unrelated imported
 * values" contract, parent leg):
 *
 *   - an imported parent (empty prénom, "(inconnu)" placeholder phone) can
 *     be saved after changing ONLY the occupation: the save goes through,
 *     the wire payload carries the occupation and never re-posts the
 *     unchanged empty prénom (the modal's own "do not revalidate legacy
 *     placeholders" rule, extended to names);
 *   - clearing a prénom that ACTUALLY had one is still refused ("Prénom
 *     requis") — the relaxation never permits data loss;
 *   - the phone stays untouched (the legacy "(inconnu)" placeholder is
 *     never re-validated nor rewritten).
 *
 * Root cause fixed: verify_package in scripts/ci/local-supabase-smoke.py
 * times out saving such a parent (run 49862428701, AssertionError line 924
 * — the modal never closed because validation demanded a prénom the import
 * never wrote).
 *
 * Run:
 *   npx vitest run src/tests/features/crm/t-662-parent-edit-legacy-first-name.test.tsx
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import * as React from "react";

import "../../../i18n/i18n";
import { store } from "../../../infrastructure/mock/repositories/mock-store";
import {
  mockRepositories,
  RepositoryProvider,
} from "../../../app/providers/repository-provider";
import type { Repositories } from "../../../app/providers/repository-provider";
import { AuthProvider } from "../../../app/providers/auth-provider";
import { ToastProvider } from "../../../app/providers/toast-provider";
import { Role } from "../../../core/rbac/roles";
import type { Parent, UpdateParentInput } from "../../../domain/model/parent";
import { Ok } from "../../../core/result";
import { EditParentModal } from "../../../features/crm/edit-parent-modal";
import { mouseClick } from "../../_helpers/radix-mouse";

const SESSION_KEY = "el-imtiyaz.session";

function seedSession(): void {
  localStorage.setItem(SESSION_KEY, JSON.stringify({
    userId: "user-t662p",
    tenantId: "tenant-1",
    email: "agent@elimtiyaz.dz",
    displayName: "Agent T662",
    avatarUrl: null,
    role: Role.SuperAdmin,
    permissions: [],
    accessToken: "test-access-token",
    refreshToken: null,
    expiresAt: Date.now() + 3600_000,
    locale: "fr",
  }));
}

/** The canonical imported-parent shape: family name only, placeholder phone. */
function makeImportedParent(over: Partial<Parent>): Parent {
  return {
    id: "5f1d0000-0000-4000-8000-00000000b601",
    tenantId: store.parents[0]?.tenantId ?? "t1",
    code: "PAR-2027-B601",
    firstName: "",
    lastName: "ZIREG",
    displayName: "Famille ZIREG",
    gender: "unspecified",
    phone: "(inconnu)",
    whatsapp: null,
    email: null,
    occupation: null,
    address: null,
    cityTier: null,
    transportDestination: null,
    preferredLanguage: "fr",
    avatarUrl: null,
    isFinanciallyRestricted: false,
    createdAt: "2026-09-01T00:00:00.000Z",
    updatedAt: "2026-09-01T00:00:00.000Z",
    ...over,
  } as unknown as Parent;
}

const IMPORTED_PARENT = makeImportedParent({});
const NAMED_PARENT = makeImportedParent({
  preferredLanguage: "en",
  id: "5f1d0000-0000-4000-8000-00000000b602",
  code: "PAR-2027-B602",
  firstName: "Lea",
  displayName: "Famille ZIREG (Lea)",
});

const ALL_T662P_PARENTS = [IMPORTED_PARENT, NAMED_PARENT];

/** Records updateParent calls while delegating to the real mock store. */
class RecordingParentRepository {
  readonly calls: Array<{ id: string; updates: UpdateParentInput }> = [];
  private readonly base: Repositories["parents"];
  observe: Repositories["parents"]["observe"];
  observeById: Repositories["parents"]["observeById"];
  search: Repositories["parents"]["search"];
  constructor(base: Repositories["parents"]) {
    this.base = base;
    this.observe = base.observe.bind(base);
    this.observeById = base.observeById.bind(base);
    this.search = base.search.bind(base);
  }
  async updateParent(
    id: string,
    updates: UpdateParentInput,
    expectedUpdatedAt?: string,
  ): Promise<import("../../../domain/model/parent").Parent extends never ? never : ReturnType<Repositories["parents"]["updateParent"]>> {
    this.calls.push({ id, updates });
    return this.base.updateParent(id, updates, expectedUpdatedAt);
  }
  async createParent(input: Parameters<Repositories["parents"]["createParent"]>[0]) {
    return this.base.createParent(input);
  }
  async deleteParent(id: string) {
    return this.base.deleteParent(id);
  }
}

let recorder: RecordingParentRepository | null = null;

/** The FormField labels are not htmlFor-associated; resolve the input via the field. */
function inputByLabel(label: string): HTMLInputElement {
  const labelEl = [...document.querySelectorAll("label")].find(
    (l) => (l.textContent ?? "").replace(/\*\s*$/, "").trim() === label,
  );
  if (!labelEl) throw new Error(`no FormField labelled "${label}"`);
  const container = labelEl.parentElement;
  const input = container?.querySelector("input");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`no input inside FormField "${label}"`);
  }
  return input;
}

beforeEach(() => {
  for (const p of ALL_T662P_PARENTS) {
    if (!store.parents.some((x) => x.id === p.id)) store.parents.push({ ...p });
  }
  store.notifyParents();
  seedSession();
});

afterEach(async () => {
  await new Promise((r) => setTimeout(r, 250));
  store.parents = store.parents.filter((p) => !ALL_T662P_PARENTS.some((x) => x.id === p.id));
  store.notifyParents();
  localStorage.removeItem(SESSION_KEY);
  recorder = null;
  cleanup();
});

function renderEditParentModal(parentId: string): RecordingParentRepository {
  recorder = new RecordingParentRepository(mockRepositories.parents);
  const repositories = {
    ...mockRepositories,
    parents: recorder as unknown as Repositories["parents"],
  } as Repositories;
  render(
    <RepositoryProvider repositories={repositories}>
      <AuthProvider>
        <ToastProvider>
          <EditParentModal parentId={parentId} open onOpenChange={() => {}} />
        </ToastProvider>
      </AuthProvider>
    </RepositoryProvider>,
  );
  return recorder;
}

describe("T-662 parent edit — legacy empty prénom must not block unrelated edits", () => {
  it.each([[IMPORTED_PARENT, "Français"], [NAMED_PARENT, "English"]] as const)(
    "shows the stored language on opening the editor (%s)",
    async (parent, language) => {
      renderEditParentModal(parent.id);
      const trigger = await screen.findByRole("combobox", { name: "Langue préférée" });
      await waitFor(() => expect(trigger.textContent).toBe(language));
    },
  );

  it("saves an occupation-only edit on an imported parent without inventing a prénom", async () => {
    const rec = renderEditParentModal(IMPORTED_PARENT.id);
    await waitFor(() => expect(inputByLabel("Prénom").value).toBe(""));

    fireEvent.change(inputByLabel("Profession"), { target: { value: "Ingénieur" } });
    mouseClick(screen.getByRole("button", { name: /Enregistrer/i }));

    await waitFor(() => expect(rec.calls).toHaveLength(1));
    const updates = rec.calls[0].updates as Record<string, unknown>;
    expect(updates.occupation).toBe("Ingénieur");
    // The unchanged legacy values stay OFF the wire.
    expect(updates).not.toHaveProperty("firstName");
    expect(updates).not.toHaveProperty("lastName");
    expect(updates).not.toHaveProperty("phone");
    expect(updates).not.toHaveProperty("preferredLanguage");
    await waitFor(() => {
      expect(store.parents.find((p) => p.id === IMPORTED_PARENT.id)?.occupation).toBe("Ingénieur");
    });
  });

  it("still refuses CLEARING a prénom that actually had one", async () => {
    const rec = renderEditParentModal(NAMED_PARENT.id);
    await waitFor(() => expect(inputByLabel("Prénom").value).toBe("Lea"));

    fireEvent.change(inputByLabel("Prénom"), { target: { value: " " } });
    mouseClick(screen.getByRole("button", { name: /Enregistrer/i }));

    await waitFor(() => expect(screen.getByText("Prénom requis")).toBeTruthy());
    expect(rec.calls).toHaveLength(0);
  });
});
