import cron, { type ScheduledTask } from 'node-cron';
import { pool } from '../../../config/database';
import { CRON_LOCK_IDS, withCronAdvisoryLock } from '../../../shared/utils/cron-lock';
import { todaySaoPauloISO } from '../../../shared/utils/timezone';

export async function runAcompanhamentosAtrasoJob(
  referenceDate: Date = new Date()
): Promise<number> {
  return withCronAdvisoryLock(
    'AcompanhamentosAtrasoCronJob',
    CRON_LOCK_IDS.ACOMPANHAMENTO_ATRASO,
    async () => {
      const dateStr = todaySaoPauloISO(referenceDate);
      const res = await pool.query(
        `UPDATE ensino_acompanhamentos
         SET status = 'ATRASADO', updated_at = NOW()
         WHERE deleted_at IS NULL
           AND status = 'EM_ANDAMENTO'
           AND data_limite IS NOT NULL
           AND data_limite < $1::date
           AND (
             igreja_id IS NULL
             OR EXISTS (
               SELECT 1 FROM igrejas_locais il
               WHERE il.id = ensino_acompanhamentos.igreja_id
                 AND il.deleted_at IS NULL
                 AND il.ativo = TRUE
             )
           )`,
        [dateStr]
      );
      return res.rowCount ?? 0;
    },
    () => 0
  );
}

export function startAcompanhamentosCronJob(): ScheduledTask {
  return cron.schedule(
    '0 1 * * *',
    () => {
      void runAcompanhamentosAtrasoJob().catch((err) => {
        console.error('[AcompanhamentosCronJob] Erro:', err);
      });
    },
    { timezone: 'America/Sao_Paulo', noOverlap: true }
  );
}
