import "../../i18n/i18n";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DirectoryButton } from "../../features/auth/offline-directory";
import { OfflineSchool } from "../../features/auth/offline-school";

vi.mock("../../app/providers/auth-provider", () => ({ useAuth: () => ({ session: null }) }));
vi.mock("../../app/providers/repository-provider", () => ({ useRepositories: () => ({}) }));
vi.mock("../../infrastructure/offline/directory", async original => ({
  ...await original<typeof import("../../infrastructure/offline/directory")>(),
  vault: async () => null,
}));
vi.mock("../../infrastructure/offline/school-file", async original => ({
  ...await original<typeof import("../../infrastructure/offline/school-file")>(),
  stationKeys: vi.fn(async () => ({})),
  stationCode: async () => "A".repeat(87) + "=",
}));

afterEach(cleanup);
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const fill = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

it("guides an unauthenticated operator from a missing directory to the right transfer", async () => {
  render(<DirectoryButton />);
  click("Annuaire hors ligne");
  expect(screen.queryByText("Fermer et verrouiller")).toBeNull();
  expect(screen.queryByText("Télécharger du serveur")).toBeNull();
  expect(screen.queryByLabelText(/transfert/i)).toBeNull();
  fill(/Nom local/, "test");
  fill(/Mot de passe local/, "synthetic secret");
  click("Ouvrir sur ce poste");
  expect(await screen.findByText(/Aucune copie sous ce nom/)).toBeVisible();
  click("Installer depuis un fichier");
  expect(screen.getByText(/annuaire.ei/)).toBeVisible();
  expect(screen.getByLabelText(/Mot de passe local/)).toHaveValue("");
  fill(/Mot de passe local/, "synthetic secret");
  fill(/Mot de passe de transfert/, "synthetic secret");
  expect(screen.getByText(/deux mots de passe différents/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("Fichier de transfert"), {
    target: { files: [new File(["data"], "wrong.eibase")] },
  });
  expect(screen.getByText(/24 Mo/)).toBeVisible();
  expect(screen.getByText("Installer le dossier")).toBeDisabled();
});

it("keeps workstation keys out of unlock and rejects the operator's own public code", async () => {
  render(<OfflineSchool close={vi.fn()} />);
  expect(screen.queryByLabelText(/Code public/)).toBeNull();
  fill(/Nom local/, "test");
  fill(/Mot de passe local/, "synthetic secret");
  click("Ouvrir la base");
  expect(await screen.findByText(/Aucune copie sous ce nom/)).toBeVisible();
  click("Installer depuis un fichier");
  const code = "A".repeat(87) + "=";
  await screen.findByDisplayValue(code);
  fill(/Code public de l’autre poste/, code);
  expect(screen.getByText(/Collez les 88/)).toBeVisible();
  expect(screen.getByText("Installer la copie")).toBeDisabled();
});
