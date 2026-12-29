// Private workstation register. One compare-and-set per cell prevents a second
// window from silently replacing a colleague's newer entry.
export type Register = Record<string, string>;

export async function openRegister(scope: string[]) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("elimtiyaz-school-followup", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("cells");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const prefix = JSON.stringify(scope);
  return {
    close: () => db.close(),
    read: () => new Promise<Register>((resolve, reject) => {
      const tx = db.transaction("cells");
      const data: Register = {};
      const cursor = tx.objectStore("cells").openCursor(IDBKeyRange.bound([prefix], [prefix, []]));
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        data[(row.key as string[])[1]] = row.value;
        row.continue();
      };
      tx.oncomplete = () => resolve(data);
      tx.onabort = () => reject(tx.error);
    }),
    write: (cell: string, previous: string, value: string) => new Promise<void>((resolve, reject) => {
      const tx = db.transaction("cells", "readwrite");
      const store = tx.objectStore("cells");
      const key = [prefix, cell];
      const read = store.get(key);
      read.onsuccess = () => {
        if ((read.result ?? "") !== previous) return tx.abort();
        if (value === "") store.delete(key);
        else store.put(value, key);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error("Conflit de saisie"));
    }),
  };
}
