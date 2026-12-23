// One value per key in this browser's IndexedDB: files the person loads themselves, never uploaded.

function run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("ttr_viewer_sounds", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("s");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("s", mode);
      const req = op(tx.objectStore("s"));
      tx.oncomplete = () => (db.close(), resolve(req.result as T));
      tx.onerror = tx.onabort = () => (db.close(), reject(tx.error));
    };
  });
}

export const loadLocal = <T>(key: string) => run<T | undefined>("readonly", (s) => s.get(key));
export const saveLocal = (key: string, value: unknown | null) =>
  run<unknown>("readwrite", (s) => (value === null ? s.delete(key) : s.put(value, key)));
