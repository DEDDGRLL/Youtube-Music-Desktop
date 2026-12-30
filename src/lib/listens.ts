import { invoke } from '@tauri-apps/api/core';
import type { Listen } from './tracker';

/**
 * The listening history, kept in a file in the app's data folder (see src-tauri/src/history.rs), so updates,
 * reinstalls and signing out don't wipe it.
 *
 * Older versions kept it in the window's browser storage (IndexedDB). The first time this version runs, whatever
 * is still there is copied into the file. The old copy is left alone, never deleted.
 */

let ready: Promise<void> | null = null;

/** Copies the old browser-storage history into the file, once. Failing here never blocks the app. */
function migrate(): Promise<void> {
  ready ??= (async () => {
    try {
      if (await invoke<boolean>('history_imported')) return;
      const old = await readOldHistory();
      const added = await invoke<number>('history_import', { listens: old, markImported: true });
      if (added) console.info(`Brought over ${added} listens from the old history.`);
    } catch (e) {
      console.error('Could not bring over the old listening history', e);
      ready = null; // try again next time
    }
  })();
  return ready;
}

export async function addListen(listen: Listen): Promise<void> {
  await migrate();
  await invoke('history_add', { listen });
}

export async function countListens(): Promise<number> {
  await migrate();
  return invoke<number>('history_count');
}

export async function clearListens(): Promise<void> {
  await migrate();
  await invoke('history_clear');
}

/** Every listen at or after `since` (milliseconds), oldest first. */
export async function listensSince(since: number): Promise<Listen[]> {
  await migrate();
  return invoke<Listen[]>('history_since', { since });
}

/** The most recent listens, newest first. */
export async function recentListens(limit: number): Promise<Listen[]> {
  await migrate();
  return invoke<Listen[]>('history_recent', { limit });
}

// ---- the old IndexedDB store, read only to bring it over ----

const OLD_DB = 'ytm-listening';
const OLD_STORE = 'listens';

/** Everything in the old store, or nothing if it was never there. Never creates the old database. */
async function readOldHistory(): Promise<Listen[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await new Promise<IDBDatabase | null>((resolve) => {
    const req = indexedDB.open(OLD_DB);
    // No old database: stop it being created empty.
    req.onupgradeneeded = () => req.transaction?.abort();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  if (!db) return [];
  try {
    if (!db.objectStoreNames.contains(OLD_STORE)) return [];
    return await new Promise<Listen[]>((resolve, reject) => {
      const req = db.transaction(OLD_STORE, 'readonly').objectStore(OLD_STORE).getAll();
      req.onsuccess = () => resolve((req.result as (Listen & { key?: number })[]).map(({ key: _key, ...l }) => l));
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}
