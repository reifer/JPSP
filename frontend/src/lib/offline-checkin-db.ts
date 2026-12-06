import { openDB } from 'idb';

export interface OfflineCheckinItem {
  local_id: string;
  evento_id: string;
  codigo_checkin: string;
  checkin_em: string;
}

const DB_NAME = 'jpsp_offline_db';
const STORE_NAME = 'agenda_checkins_pendentes';

async function getDb() {
  return openDB(DB_NAME, 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'local_id' });
      }
      if (!db.objectStoreNames.contains('celula_chamadas_pendentes')) {
        db.createObjectStore('celula_chamadas_pendentes', { keyPath: 'local_id' });
      }
    },
  });
}

export async function enqueueOfflineCheckin(item: OfflineCheckinItem): Promise<void> {
  const db = await getDb();
  await db.put(STORE_NAME, item);
}

export async function listPendingCheckinsByEvento(eventoId: string): Promise<OfflineCheckinItem[]> {
  const db = await getDb();
  const all = (await db.getAll(STORE_NAME)) as OfflineCheckinItem[];
  return all.filter((i) => i.evento_id === eventoId);
}

export async function clearSyncedCheckins(localIds: string[]): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  for (const id of localIds) {
    await tx.store.delete(id);
  }
  await tx.done;
}
