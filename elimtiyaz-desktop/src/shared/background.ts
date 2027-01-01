// Only pure computations belong here. A failed worker load or clone can
// safely use the local implementation. Validation failures must propagate.
export async function background<T>(
  create: () => Worker, input: unknown, local: () => Promise<T>,
): Promise<T> {
  if (typeof Worker === "undefined") return local();
  let worker: Worker;
  try { worker = create(); } catch { return local(); }
  try {
    const reply = await new Promise<{ result: T } | { error: string } | null>(resolve => {
      worker.onmessage = event => resolve(event.data);
      worker.onerror = event => { event.preventDefault(); resolve(null); };
      worker.onmessageerror = () => resolve(null);
      try { worker.postMessage(input); } catch { resolve(null); }
    });
    if (!reply) return local();
    if ("error" in reply) throw Error(reply.error);
    return reply.result;
  } finally {
    worker.terminate();
  }
}

export function serveJob<T>(compute: (value: T) => Promise<unknown>) {
  self.onmessage = async (event: MessageEvent<T>) => {
    try {
      const result = await compute(event.data);
      // Only detach complete, exclusively owned output buffers.
      if (result instanceof Uint8Array && result.buffer instanceof ArrayBuffer &&
          result.byteOffset === 0 && result.byteLength === result.buffer.byteLength) {
        self.postMessage({ result }, { transfer: [result.buffer] });
      } else {
        self.postMessage({ result });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "DataCloneError") self.postMessage(null);
      else self.postMessage({ error: error instanceof Error ? error.message : "Traitement impossible." });
    }
  };
}
