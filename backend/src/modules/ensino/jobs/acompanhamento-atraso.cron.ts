import cron from 'node-cron';
import { pool } from '../../../config/database';

export async function runAcompanhamentosAtrasoJob(
  referenceDate: Date = new Date()
): Promise<number> {
  const dateStr = referenceDate.toISOString().slice(0, 10);
  const res = await pool.query(
    `UPDATE ensino_acompanhamentos
     SET status = 'ATRASADO', updated_at = NOW()
     WHERE deleted_at IS NULL
       AND status = 'EM_ANDAMENTO'
       AND data_limite IS NOT NULL
       AND data_limite < $1::date`,
    [dateStr]
  );
  return res.rowCount ?? 0;
}

export function startAcompanhamentosCronJob(): void {
  cron.schedule(
    '0 1 * * *',
    () => {
      void runAcompanhamentosAtrasoJob().catch((err) => {
        console.error('[AcompanhamentosCronJob] Erro:', err);
      });
    },
    { timezone: 'America/Sao_Paulo' }
  );
}
