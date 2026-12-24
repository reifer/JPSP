import { deleteDB, openDB } from 'idb';
import { apiFetch } from './api-client';

export const OFFLINE_DB_NAME = 'jpsp_offline_db';
export const OFFLINE_DB_VERSION = 2;
export const CHAMADAS_STORE = 'celula_chamadas_pendentes';
export const CHECKINS_STORE = 'agenda_checkins_pendentes';
export const OFFLINE_QUEUE_CHANGED_EVENT = 'jpsp:offline-queue-changed';

export interface ChamadaOfflinePendente {
  local_id: string;
  celula_id: string;
  data_reuniao: string;
  tema?: string | null;
  estudo_id?: string | null;
  valor_total?: number;
  qtd_visitantes: number;
  visitantes?: Array<{
    nome: string;
    contato?: string | null;
    pessoa_id?: string | null;
  }>;
  presencas: Array<{ pessoa_id: string; presente: boolean }>;
  recepcao_descricao?: string | null;
  recepcao_nota?: number | null;
  quebra_gelo_descricao?: string | null;
  quebra_gelo_nota?: number | null;
  musica_descricao?: string | null;
  musica_nota?: number | null;
  mensagem_descricao?: string | null;
  mensagem_nota?: number | null;
  comunhao_descricao?: string | null;
  comunhao_nota?: number | null;
  avaliacao_grupo_nota?: number | null;
  avaliacao_lider_nota?: number | null;
  nota_geral?: number | null;
  observacoes?: string | null;
  criado_em: string;
}

export interface OfflineCheckinItem {
  local_id: string;
  evento_id: string;
  codigo_checkin: string;
  checkin_em: string;
}

let syncInFlightPromise: Promise<{ chamadas: number; checkins: number; total: number }> | null =
  null;

function notifyOfflineQueueChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OFFLINE_QUEUE_CHANGED_EVENT));
  }
}

export async function getOfflineDb() {
  return openDB(OFFLINE_DB_NAME, OFFLINE_DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(CHAMADAS_STORE)) {
        db.createObjectStore(CHAMADAS_STORE, { keyPath: 'local_id' });
      }
      if (!db.objectStoreNames.contains(CHECKINS_STORE)) {
        db.createObjectStore(CHECKINS_STORE, { keyPath: 'local_id' });
      }
    },
    blocking(_currentVersion, _blockedVersion, event) {
      (event.target as IDBDatabase | null)?.close();
    },
  });
}

export async function enqueueChamadaOffline(item: ChamadaOfflinePendente): Promise<void> {
  const db = await getOfflineDb();
  try {
    await db.put(CHAMADAS_STORE, item);
  } finally {
    db.close();
  }
  notifyOfflineQueueChanged();
}

export async function listChamadasPendentes(): Promise<ChamadaOfflinePendente[]> {
  const db = await getOfflineDb();
  try {
    return (await db.getAll(CHAMADAS_STORE)) as ChamadaOfflinePendente[];
  } finally {
    db.close();
  }
}

export async function removeChamadaPendente(localId: string): Promise<void> {
  const db = await getOfflineDb();
  try {
    await db.delete(CHAMADAS_STORE, localId);
  } finally {
    db.close();
  }
  notifyOfflineQueueChanged();
}

export async function syncChamadasPendentes(): Promise<number> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;
  const pendentes = await listChamadasPendentes();
  if (pendentes.length === 0) return 0;

  const byCelula = new Map<string, ChamadaOfflinePendente[]>();
  for (const item of pendentes) {
    const arr = byCelula.get(item.celula_id) ?? [];
    arr.push(item);
    byCelula.set(item.celula_id, arr);
  }

  let synced = 0;
  for (const [celulaId, items] of byCelula.entries()) {
    try {
      await apiFetch(`/celulas/${celulaId}/reunioes/sync`, {
        method: 'POST',
        body: JSON.stringify({
          reunioes: items.map((i) => ({
            local_id: i.local_id,
            data_reuniao: i.data_reuniao,
            tema: i.tema ?? null,
            qtd_visitantes: i.qtd_visitantes,
            presencas: i.presencas,
            criado_em: i.criado_em,
          })),
        }),
      });
      const db = await getOfflineDb();
      try {
        const tx = db.transaction(CHAMADAS_STORE, 'readwrite');
        for (const item of items) {
          await tx.store.delete(item.local_id);
        }
        await tx.done;
      } finally {
        db.close();
      }
      synced += items.length;
      notifyOfflineQueueChanged();
    } catch {
      // Mantém na fila para próxima tentativa
    }
  }
  return synced;
}

export async function enqueueOfflineCheckin(item: OfflineCheckinItem): Promise<void> {
  const db = await getOfflineDb();
  try {
    await db.put(CHECKINS_STORE, item);
  } finally {
    db.close();
  }
  notifyOfflineQueueChanged();
}

export async function listAllPendingCheckins(): Promise<OfflineCheckinItem[]> {
  const db = await getOfflineDb();
  try {
    return (await db.getAll(CHECKINS_STORE)) as OfflineCheckinItem[];
  } finally {
    db.close();
  }
}

export async function listPendingCheckinsByEvento(eventoId: string): Promise<OfflineCheckinItem[]> {
  const all = await listAllPendingCheckins();
  return all.filter((i) => i.evento_id === eventoId);
}

export async function clearSyncedCheckins(localIds: string[]): Promise<void> {
  if (localIds.length === 0) return;
  const db = await getOfflineDb();
  try {
    const tx = db.transaction(CHECKINS_STORE, 'readwrite');
    for (const id of localIds) {
      await tx.store.delete(id);
    }
    await tx.done;
  } finally {
    db.close();
  }
  notifyOfflineQueueChanged();
}

export async function syncCheckinsPendentes(): Promise<number> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;
  const pendentes = await listAllPendingCheckins();
  if (pendentes.length === 0) return 0;

  const byEvento = new Map<string, OfflineCheckinItem[]>();
  for (const item of pendentes) {
    const arr = byEvento.get(item.evento_id) ?? [];
    arr.push(item);
    byEvento.set(item.evento_id, arr);
  }

  let synced = 0;
  for (const [eventoId, items] of byEvento.entries()) {
    try {
      await apiFetch(`/agenda/eventos/${eventoId}/checkin/sync`, {
        method: 'POST',
        body: JSON.stringify({
          registros: items.map((p) => ({
            codigo_checkin: p.codigo_checkin,
            checkin_em: p.checkin_em,
          })),
        }),
      });
      await clearSyncedCheckins(items.map((p) => p.local_id));
      synced += items.length;
    } catch {
      // Mantém na fila para próxima tentativa
    }
  }
  return synced;
}

export async function getOfflineQueueCounts(): Promise<{
  chamadas: number;
  checkins: number;
  total: number;
}> {
  const [chamadas, checkins] = await Promise.all([
    listChamadasPendentes(),
    listAllPendingCheckins(),
  ]);
  return {
    chamadas: chamadas.length,
    checkins: checkins.length,
    total: chamadas.length + checkins.length,
  };
}

export function syncAllOfflineQueues(): Promise<{
  chamadas: number;
  checkins: number;
  total: number;
}> {
  if (!syncInFlightPromise) {
    syncInFlightPromise = (async () => {
      const [chamadas, checkins] = await Promise.all([
        syncChamadasPendentes(),
        syncCheckinsPendentes(),
      ]);
      return {
        chamadas,
        checkins,
        total: chamadas + checkins,
      };
    })().finally(() => {
      syncInFlightPromise = null;
    });
  }
  return syncInFlightPromise;
}

export function setupOfflineAutoSync(): () => void {
  const onOnline = () => {
    void syncAllOfflineQueues();
  };
  window.addEventListener('online', onOnline);
  return () => window.removeEventListener('online', onOnline);
}

export async function clearOfflineDb(): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    notifyOfflineQueueChanged();
    return;
  }

  try {
    const db = await getOfflineDb();
    try {
      const storeNames = [CHAMADAS_STORE, CHECKINS_STORE].filter((name) =>
        db.objectStoreNames.contains(name)
      );
      if (storeNames.length > 0) {
        const tx = db.transaction(storeNames, 'readwrite');
        await Promise.all(storeNames.map((name) => tx.objectStore(name).clear()));
        await tx.done;
      }
    } finally {
      db.close();
    }
  } catch {
    // ignore store cleanup errors before deleteDB
  }

  try {
    await deleteDB(OFFLINE_DB_NAME, {
      blocked() {
        // não bloquear logout se outra aba mantiver conexão aberta
      },
    });
  } catch {
    // ignore deleteDB errors
  }

  notifyOfflineQueueChanged();
}
