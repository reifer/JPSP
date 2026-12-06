import { openDB } from 'idb';
import { apiFetch } from './api-client';

const DB_NAME = 'jpsp_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'celula_chamadas_pendentes';

export interface ChamadaOfflinePendente {
  local_id: string;
  celula_id: string;
  data_reuniao: string;
  tema?: string | null;
  qtd_visitantes: number;
  presencas: Array<{ pessoa_id: string; presente: boolean }>;
  criado_em: string;
}

async function getDb() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'local_id' });
      }
    },
  });
}

export async function enqueueChamadaOffline(item: ChamadaOfflinePendente): Promise<void> {
  const db = await getDb();
  await db.put(STORE_NAME, item);
  window.dispatchEvent(new CustomEvent('jpsp:offline-queue-changed'));
}

export async function listChamadasPendentes(): Promise<ChamadaOfflinePendente[]> {
  const db = await getDb();
  return db.getAll(STORE_NAME);
}

export async function removeChamadaPendente(localId: string): Promise<void> {
  const db = await getDb();
  await db.delete(STORE_NAME, localId);
  window.dispatchEvent(new CustomEvent('jpsp:offline-queue-changed'));
}

export async function syncChamadasPendentes(): Promise<number> {
  if (!navigator.onLine) return 0;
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
      for (const item of items) {
        await removeChamadaPendente(item.local_id);
        synced++;
      }
    } catch {
      // Mantém na fila para próxima tentativa
    }
  }
  return synced;
}

export function setupOfflineCelulaAutoSync(): () => void {
  const onOnline = () => {
    void syncChamadasPendentes();
  };
  window.addEventListener('online', onOnline);
  return () => window.removeEventListener('online', onOnline);
}
