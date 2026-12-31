import "../../i18n/i18n";
import userEvent from "@testing-library/user-event";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DirectoryButton } from "../../features/auth/offline-directory";
import { publishEdit } from "../../infrastructure/offline/directory-cloud";

const state = vi.hoisted(() => ({ userId: "staff", save: vi.fn(), send: vi.fn() }));
vi.mock("../../app/providers/auth-provider", () => ({
  useAuth: () => ({ session: { tenantId: "school", userId: state.userId } }),
}));
vi.mock("../../app/providers/repository-provider", () => ({ useRepositories: () => ({ parents: {} }) }));
vi.mock("../../infrastructure/offline/directory", async importOriginal => {
  const actual = await importOriginal<typeof import("../../infrastructure/offline/directory")>();
  return {
    ...actual,
    vault: async (_slot: string, write?: unknown) => {
      if (write) state.save();
      return { revision: "1", file: "encrypted" };
    },
    seal: async () => "encrypted",
    openDirectory: async () => ({
      captured: "2026-12-24T00:00:00Z",
      families: ["Alpha", "Beta"].map(name => ({
        name, id: name, phone: "", students: [], occupation: "Avant", address: "",
      })),
      edits: [{ id: "one", family: "Alpha", field: "occupation", value: "Local", replaces: [] }],
    }),
  };
});
vi.mock("../../infrastructure/offline/directory-cloud", () => ({
  authorized: () => true, publishEdit: vi.fn(),
}));

afterEach(() => {
  cleanup();
  state.userId = "staff";
  vi.clearAllMocks();
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });

async function openFamily() {
  const view = render(<DirectoryButton />);
  fireEvent.click(button("Annuaire hors ligne"));
  fireEvent.change(screen.getByLabelText(/Nom local/), { target: { value: "dossier" } });
  fireEvent.change(screen.getByLabelText(/Mot de passe local/), { target: { value: "local test only" } });
  fireEvent.click(button("Ouvrir sur ce poste"));
  fireEvent.click(await screen.findByRole("button", { name: /Alpha/ }));
  return view;
}

it("preserves a draft on cancel and discards it only for the requested action", async () => {
  await openFamily();
  const field = screen.getByLabelText("Profession");
  fireEvent.change(field, { target: { value: "Brouillon" } });
  fireEvent.click(button(/Beta/));
  const prompt = await screen.findByRole("dialog", { name: /Abandonner/ });
  fireEvent.click(within(prompt).getByRole("button", { name: "Annuler" }));
  expect(field).toHaveValue("Brouillon");
  fireEvent.click(button("Fermer et verrouiller"));
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog", { name: /Abandonner/ })).toBeNull());
  expect(field).toHaveValue("Brouillon");
  fireEvent.click(button(/Beta/));
  await userEvent.click(button("Abandonner"));
  expect(screen.getByRole("heading", { name: "Beta" })).toBeVisible();
  expect(state.save).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Adresse"), { target: { value: "Rue" } });
  await userEvent.keyboard("{Escape}");
  fireEvent.click(await screen.findByRole("button", { name: "Abandonner" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it.each(["cancel", "switch", "send"])("settles the server decision exactly once on %s", async action => {
  vi.mocked(publishEdit).mockImplementation(async (_session, _repo, data, edit, ask) => {
    if (!(await ask("Alpha", "Sur le serveur", edit.value))) throw new DOMException("Annulé", "AbortError");
    state.send();
    return data;
  });
  const view = await openFamily();
  fireEvent.click(button("Vérifier et envoyer"));
  const prompt = await screen.findByRole("dialog", { name: /Confirmer la modification/ });
  expect(prompt).toHaveTextContent("Sur le serveur");
  expect(prompt).toHaveTextContent("Local");
  expect(state.send).not.toHaveBeenCalled();
  if (action === "switch") {
    state.userId = "other";
    view.rerender(<DirectoryButton />);
    expect(screen.queryByText("Sur le serveur")).toBeNull();
  } else {
    fireEvent.click(within(prompt).getByRole("button", { name: action === "send" ? "Envoyer" : "Annuler" }));
    await waitFor(() => expect(button("Fermer et verrouiller")).toBeEnabled());
  }
  await waitFor(() => expect(vi.mocked(publishEdit).mock.settledResults[0]?.type)
    .toBe(action === "send" ? "fulfilled" : "rejected"));
  expect(state.send).toHaveBeenCalledTimes(action === "send" ? 1 : 0);
  expect(state.save).toHaveBeenCalledTimes(action === "send" ? 1 : 0);
});
