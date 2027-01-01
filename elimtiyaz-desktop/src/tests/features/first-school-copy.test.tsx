import "../../i18n/i18n";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { OfflineSchool } from "../../features/auth/offline-school";

const env = vi.hoisted(() => ({
  session: { userId: "me", tenantId: "school", role: "super_admin" },
  exists: vi.fn(), capture: vi.fn(), taken: vi.fn(), save: vi.fn(),
}));
vi.mock("../../app/providers/auth-provider", () => ({ useAuth: () => ({ session: env.session }) }));
vi.mock("../../infrastructure/offline/directory", () => ({ hasSchoolCopy: env.exists }));
vi.mock("../../infrastructure/offline/school-cloud", () => ({
  mayCapture: () => true, captureSchool: env.capture,
}));
vi.mock("../../infrastructure/offline/school-file", () => ({
  hasSchool: env.taken, saveSchool: env.save, maxFileBytes: 100000,
  stationKeys: async () => ({}), stationCode: async () => "public",
}));
vi.mock("../../features/auth/school-records", () => ({ SchoolRecords: () => <div>Records</div> }));

afterEach(() => { cleanup(); vi.resetAllMocks(); });
function submit() {
  fireEvent.change(screen.getByLabelText(/Nom local/), { target: { value: "new" } });
  fireEvent.change(screen.getByLabelText(/Mot de passe local/), { target: { value: "synthetic passphrase" } });
  fireEvent.click(screen.getByRole("button", { name: "Créer une copie depuis le serveur" }));
}

it("guides first capture and confirms only after a durable save", async () => {
  env.exists.mockResolvedValue(false);
  env.taken.mockResolvedValue(false);
  const data = { held: [], base: {} };
  env.capture.mockResolvedValue(data);
  env.save.mockResolvedValue({ data, revision: "one" });
  render(<OfflineSchool close={vi.fn()} />);
  await screen.findByText(/Première utilisation/);
  expect(env.capture).not.toHaveBeenCalled();
  submit();
  await screen.findByText("Enregistrement local confirmé");
  expect(env.save).toHaveBeenCalledWith("new", "synthetic passphrase", null, data);
});

it("leaves existing copies alone and refuses to replace one after import", async () => {
  env.exists.mockResolvedValue(true);
  const view = render(<OfflineSchool close={vi.fn()} />);
  expect(screen.getByText("Ouvrir la base")).toBeVisible();
  view.unmount();
  env.taken.mockResolvedValue(true);
  render(<OfflineSchool createCopy close={vi.fn()} />);
  submit();
  await screen.findByText(/Nom déjà utilisé/);
  expect(env.capture).not.toHaveBeenCalled();
  expect(env.save).not.toHaveBeenCalled();
});
