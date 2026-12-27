import { BookmarkTag } from '../types/bookmarks';

const DB_NAME = 'ChromeHistoryDB';
const DB_VERSION = 1;
const STORE_NAME = 'bookmark_tags';

let db: IDBDatabase;

export const initDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    if (db) {
      return resolve(db);
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = (event) => {
      console.error('Database error:', request.error);
      reject('Database error');
    };

    request.onsuccess = (event) => {
      db = request.result;
      resolve(db);
    };

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'url' });
      }
    };
  });
};

export const addBookmarkTag = async (bookmarkTag: BookmarkTag): Promise<void> => {
  const db = await initDB();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  store.put(bookmarkTag);

  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve();
    };
    transaction.onerror = () => {
      reject(transaction.error);
    };
  });
};

export const getBookmarkTag = async (url: string): Promise<BookmarkTag | undefined> => {
    const db = await initDB();
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(url);

    return new Promise((resolve, reject) => {
        request.onsuccess = () => {
            resolve(request.result);
        };
        request.onerror = () => {
            reject(request.error);
        };
    });
};

export const getAllBookmarkTags = async (): Promise<BookmarkTag[]> => {
    const db = await initDB();
    const transaction = db.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();

    return new Promise((resolve, reject) => {
        request.onsuccess = () => {
            resolve(request.result);
        };
        request.onerror = () => {
            reject(request.error);
        };
    });
};


export const deleteBookmarkTag = async (url: string): Promise<void> => {
  const db = await initDB();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  store.delete(url);

  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve();
    };
    transaction.onerror = () => {
      reject(transaction.error);
    };
  });
};

// 批量删除多个书签标签
export const deleteMultipleBookmarkTags = async (urls: string[]): Promise<void> => {
  const db = await initDB();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  
  // 在一个事务中删除所有指定的记录
  urls.forEach(url => {
    store.delete(url);
  });

  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve();
    };
    transaction.onerror = () => {
      reject(transaction.error);
    };
  });
};

// 批量更新标签
export const batchUpdateTags = async (updates: { url: string; tags: string[] }[]): Promise<void> => {
  const db = await initDB();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  
  // 在一个事务中更新所有记录
  updates.forEach(update => {
    store.put(update);
  });

  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve();
    };
    transaction.onerror = () => {
      reject(transaction.error);
    };
  });
};

// Read and append under one lock. Two tabs adding tags to the same URL must keep both edits.
export async function appendBookmarkTags(rows: BookmarkTag[]) {
  const additions = new Map<string, Set<string>>();
  for (const { url, tags } of rows) {
    if (!url || !tags.length) continue;
    const group = additions.get(url) ?? new Set<string>();
    for (const tag of tags) group.add(tag);
    additions.set(url, group);
  }
  if (!additions.size) return;
  const database = await initDB();
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    for (const [url, tags] of additions) {
      const previous = store.get(url);
      previous.onsuccess = () => {
        const merged = new Set([...(previous.result?.tags ?? []), ...tags]);
        store.put({ url, tags: [...merged] });
      };
    }
  });
}

export const clearAllBookmarkTags = async (): Promise<void> => {
  const db = await initDB();
  const transaction = db.transaction([STORE_NAME], 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  store.clear();

  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => {
      resolve();
    };
    transaction.onerror = () => {
      reject(transaction.error);
    };
  });
};
// Preserve destination tags and move the source in the same transaction.
export async function migrateBookmarkTags(source: string, target: string, keepSource: boolean) {
  const database = await initDB();
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const from = store.get(source);
    const to = store.get(target);
    to.onsuccess = () => {
      if (!from.result) return;
      const tags = [...new Set([...(to.result?.tags ?? []), ...from.result.tags])];
      store.put({ url: target, tags });
      if (!keepSource) store.delete(source);
    };
  });
}
