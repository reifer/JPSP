import { pool } from '../../config/database';

export const CRON_ADVISORY_LOCK_NAMESPACE = 0x4a505343; // 'JPSC'

export const CRON_LOCK_IDS = {
  ANIVERSARIANTES: 1,
  AGENDA_LEMBRETES: 2,
  CELULA_HEALTH: 3,
  REUNIOES_PENDENTES: 4,
  ACOMPANHAMENTO_ATRASO: 5,
  ESTUDOS_NAO_LIDOS: 6,
  ORPHAN_UPLOADS: 7,
} as const;

const inFlightLocks = new Set<number>();

export async function withCronAdvisoryLock<T>(
  jobName: string,
  lockId: number,
  fn: () => Promise<T>,
  onSkipped: () => T
): Promise<T> {
  if (inFlightLocks.has(lockId)) {
    console.log(`[CronLock] ${jobName} ignorado (execução em andamento nesta instância).`);
    return onSkipped();
  }

  inFlightLocks.add(lockId);
  let lockClient = null;
  let acquired = false;

  try {
    lockClient = await pool.connect();
    const lockRes = await lockClient.query<{ locked: boolean }>(
      'SELECT pg_try_advisory_lock($1, $2) AS locked',
      [CRON_ADVISORY_LOCK_NAMESPACE, lockId]
    );
    acquired = Boolean(lockRes.rows[0]?.locked);

    if (!acquired) {
      console.log(`[CronLock] ${jobName} ignorado (lock mantido por outra instância).`);
      return onSkipped();
    }

    return await fn();
  } finally {
    if (lockClient) {
      if (acquired) {
        await lockClient
          .query('SELECT pg_advisory_unlock($1, $2)', [CRON_ADVISORY_LOCK_NAMESPACE, lockId])
          .catch((err) => {
            console.error(`[CronLock] Falha ao liberar advisory lock de ${jobName}:`, err);
          });
      }
      lockClient.release();
    }
    inFlightLocks.delete(lockId);
  }
}
