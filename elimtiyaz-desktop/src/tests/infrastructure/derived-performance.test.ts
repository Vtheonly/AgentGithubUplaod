import { expect, it, vi } from "vitest";
import { derived, SubjectBehavior } from "../../infrastructure/mock/subject-behavior";

it("projects once across synchronous replays, then once per change for all readers", () => {
  const a = new SubjectBehavior(1);
  const b = new SubjectBehavior(2);
  const project = vi.fn(() => a.get() + b.get());
  const view = derived([a, b], project);
  expect(project).not.toHaveBeenCalled();
  expect(view.get()).toBe(3);
  a.set(3);
  const first = vi.fn();
  const second = vi.fn();
  const stop = view.subscribe(first);
  expect(project).toHaveBeenCalledTimes(2);
  const close = view.subscribe(second);
  expect(first.mock.calls).toEqual([[5]]);
  b.set(7);
  expect(project).toHaveBeenCalledTimes(4);
  stop();
  a.set(4);
  close();
  a.set(9);
  expect(project).toHaveBeenCalledTimes(5);
  expect(first.mock.calls).toEqual([[5], [10]]);
  expect(second.mock.calls).toEqual([[5], [10], [11]]);
  view.subscribe(first)();
  expect(first).toHaveBeenLastCalledWith(16);
});

it("disconnects after a failed initial read", () => {
  const source = new SubjectBehavior(1);
  const project = vi.fn(() => { throw Error("invalid"); });
  expect(() => derived([source], project).subscribe(vi.fn())).toThrow("invalid");
  source.set(2);
  expect(project).toHaveBeenCalledTimes(1);
});
