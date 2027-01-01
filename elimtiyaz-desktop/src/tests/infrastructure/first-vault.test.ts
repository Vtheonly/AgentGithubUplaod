// @vitest-environment node
import "fake-indexeddb/auto";
import { expect, it } from "vitest";
import { hasSchoolCopy, vault } from "../../infrastructure/offline/directory";

it("treats a directory-only workstation as uninitialized for school data", async () => {
  expect(await hasSchoolCopy()).toBe(false);
  await vault("directory", { expected: null, file: "directory-data" });
  expect(await hasSchoolCopy()).toBe(false);
  await vault("school-v2:مدرسة", { expected: null, file: "school-data" });
  expect(await hasSchoolCopy()).toBe(true);
});
