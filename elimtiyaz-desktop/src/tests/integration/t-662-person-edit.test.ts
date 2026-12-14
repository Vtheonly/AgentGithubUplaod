import { describe, expect, it } from "vitest";
import { personNameEdit } from "../../domain/model/person";

describe("T-662 CRM name edits", () => {
  const names = { firstName: "Ali", lastName: "Test" };
  const imported = { ...names, displayName: "TEST, Ali", middleName: null };
  it("leaves imported names alone for unrelated edits", () => {
    expect(personNameEdit(imported, names)).toEqual({});
    expect(personNameEdit(imported, { ...names, middleName: " " })).toEqual({});
  });
  it("adds and clears the second given name", () => {
    const edited = personNameEdit(imported, { ...names, middleName: " Amine " });
    expect(edited).toEqual({ ...names, middleName: "Amine", displayName: "Ali Amine Test" });
    expect(personNameEdit({ ...imported, ...edited }, { ...names, middleName: "" }))
      .toEqual({ ...names, middleName: null, displayName: "Ali Test" });
  });
  it("keeps parent edits free of student fields", () => {
    expect(personNameEdit(imported, { ...names, firstName: " Sara " }))
      .toEqual({ ...names, firstName: "Sara", displayName: "Sara Test" });
  });
});
