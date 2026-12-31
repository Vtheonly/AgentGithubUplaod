// One outstanding completion per endpoint. Never retain an API key in the lane ID.
interface Lane { active: boolean; pending: Array<() => void>; resumeAt: number }
const lanes = new Map<string, Lane>();

export function queued<T>(
  url: string,
  signal: AbortSignal | undefined,
  status: ((text: string) => void) | undefined,
  work: (lane: Lane) => Promise<T>,
): Promise<T> {
  const lane = lanes.get(url) ?? { active: false, pending: [], resumeAt: 0 } as Lane;
  return new Promise<T>((resolve, reject) => {
    signal?.throwIfAborted();
    lanes.set(url, lane);
    const cancel = () => {
      const index = lane.pending.indexOf(start);
      if (index >= 0) lane.pending.splice(index, 1);
      reject(signal?.reason);
    };
    const start = () => {
      signal?.removeEventListener("abort", cancel);
      lane.active = true;
      const release = () => {
        const next = lane.pending.shift();
        if (next) return next();
        lane.active = false;
        const expire = () => {
          if (!lane.active && lanes.get(url) === lane && lane.resumeAt <= Date.now()) lanes.delete(url);
        };
        if (lane.resumeAt > Date.now()) setTimeout(expire, lane.resumeAt - Date.now() + 1);
        else expire();
      };
      work(lane).then(resolve, reject).finally(release);
    };
    if (!lane.active) return start();
    lane.pending.push(start);
    signal?.addEventListener("abort", cancel, { once: true });
    status?.("En attente de la requête en cours…");
  });
}
