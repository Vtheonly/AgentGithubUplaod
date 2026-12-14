import { expect, it, vi } from "vitest";
import {
  SupabaseParentRepository, SupabaseStudentRepository,
} from "../../infrastructure/supabase/repositories/supabase-shared-repositories";

const revision = "2026-09-11T12:00:00.123456+00:00";
function wire(data: Record<string, unknown> | null) {
  const query = {
    from: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data, error: null }),
  };
  return query;
}

it("sends the complete original revision and rejects a zero-row parent save", async () => {
  const client = wire(null);
  const repo = new SupabaseParentRepository(client as never);
  vi.spyOn(repo, "refresh").mockResolvedValue();
  const result = await repo.updateParent("p", { preferredLanguage: "ar" }, revision);
  expect(client.eq.mock.calls).toEqual([["id", "p"], ["updated_at", revision]]);
  expect(result).toMatchObject({ ok: false, error: { code: "ERR_CONFLICT" } });
  expect(client.update).toHaveBeenCalledTimes(1);
});

it("keeps related documents and history while taking the student revision from SQL", async () => {
  const updated = "2026-09-11T12:00:01.100002+00:00";
  const client = wire({ id: "s", middle_name: "Karim", updated_at: updated });
  const repo = new SupabaseStudentRepository(client as never);
  const related = { documents: [{ id: "doc" }], academicHistory: [{ id: "year" }] };
  repo["cache"].update(() => [{ id: "s", ...related } as never]);
  const result = await repo.updateStudent("s", { middleName: "Karim" }, revision);
  expect(client.eq.mock.calls).toEqual([["id", "s"], ["updated_at", revision]]);
  expect(result).toMatchObject({ ok: true, value: { ...related, updatedAt: updated, middleName: "Karim" } });
  expect(repo["cache"].get()[0]).toMatchObject(related);
});
