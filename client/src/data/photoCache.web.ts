// Resolve writes on transaction commit so a quota failure never publishes a reference.
let opening: Promise<IDBDatabase> | undefined;

async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('yarukoto-note-photos', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opening = undefined; reject(request.error); };
  }));
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('photos', mode);
    const request = run(tx.objectStore('photos'));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

export function getPhoto(key: string): Promise<string | undefined> {
  return transact('readonly', store => store.get(key));
}

export async function putPhoto(key: string, jpeg: string) {
  await transact('readwrite', store => store.put(jpeg, key));
}

export async function photoKeys(prefix: string) {
  const keys = await transact('readonly', store => store.getAllKeys(IDBKeyRange.bound(prefix, prefix + '\uffff')));
  return keys.map(String);
}

export async function removePhotos(prefix: string) {
  await transact('readwrite', store => store.delete(IDBKeyRange.bound(prefix, prefix + '\uffff')));
}
