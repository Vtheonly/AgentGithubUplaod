// Share wakeups while preserving independent cancellation and polling cadences.
const groups = new Map<number, { timer: ReturnType<typeof setInterval>; tasks: Set<() => void> }>();

export function heartbeat(task: () => void, ms: number): () => void {
  let group = groups.get(ms);
  if (!group) {
    const tasks = new Set<() => void>();
    const timer = setInterval(() => {
      for (const run of [...tasks]) {
        if (!tasks.has(run)) continue;
        try { run(); } catch (error) { console.error("Background refresh failed", error); }
      }
    }, ms);
    group = { timer, tasks };
    groups.set(ms, group);
  }
  const run = () => task();
  group.tasks.add(run);
  return () => {
    if (group.tasks.delete(run) && !group.tasks.size) {
      clearInterval(group.timer);
      groups.delete(ms);
    }
  };
}
