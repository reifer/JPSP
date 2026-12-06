import cron from 'node-cron';
import { pool } from '../../../config/database';

export async function runCelulaHealthJob(referenceDate: Date = new Date()): Promise<{
  inativadas: number;
  alerta21Dias: number;
  evasao3Faltas: number;
}> {
  // 1. Regra de 30 dias -> INATIVO
  const inativadasRes = await pool.query<{ id: string }>(
    `UPDATE celulas
     SET status = 'INATIVO', updated_at = NOW()
     WHERE deleted_at IS NULL
       AND status = 'ATIVO'
       AND COALESCE(ultima_reuniao_em, created_at) < ($1::timestamptz - INTERVAL '30 days')
     RETURNING id`,
    [referenceDate.toISOString()]
  );

  // 2. Alerta preventivo 21-29 dias
  const alerta21Res = await pool.query<{ id: string }>(
    `SELECT id
     FROM celulas
     WHERE deleted_at IS NULL
       AND status = 'ATIVO'
       AND COALESCE(ultima_reuniao_em, created_at) BETWEEN ($1::timestamptz - INTERVAL '30 days') AND ($1::timestamptz - INTERVAL '21 days')`,
    [referenceDate.toISOString()]
  );

  // 3. Detecção de >= 3 ausências consecutivas
  const evasaoRes = await pool.query<{ pessoa_id: string; celula_id: string }>(
    `WITH chamadas_ordenadas AS (
       SELECT cm.celula_id, cm.pessoa_id, crp.presente,
              ROW_NUMBER() OVER (PARTITION BY cm.celula_id, cm.pessoa_id ORDER BY cr.data_reuniao DESC, cr.created_at DESC) AS rn
       FROM celula_membros cm
       INNER JOIN celula_reunioes cr ON cr.celula_id = cm.celula_id
       INNER JOIN celula_reuniao_presencas crp ON crp.reuniao_id = cr.id AND crp.pessoa_id = cm.pessoa_id
       WHERE cm.ativo = TRUE
     ),
     primeira_presenca AS (
       SELECT celula_id, pessoa_id,
              MIN(rn) FILTER (WHERE presente = TRUE) AS primeira_rn_presente,
              MAX(rn) AS total_chamadas
       FROM chamadas_ordenadas
       GROUP BY celula_id, pessoa_id
     )
     SELECT pessoa_id, celula_id
     FROM primeira_presenca
     WHERE COALESCE(primeira_rn_presente - 1, total_chamadas) >= 3`
  );

  return {
    inativadas: inativadasRes.rowCount ?? 0,
    alerta21Dias: alerta21Res.rowCount ?? 0,
    evasao3Faltas: evasaoRes.rowCount ?? 0,
  };
}

export function startCelulaHealthCronJob(): void {
  cron.schedule(
    '0 2 * * *',
    () => {
      void runCelulaHealthJob().catch((err) => {
        console.error('[CelulaHealthCronJob] Erro:', err);
      });
    },
    { timezone: 'America/Sao_Paulo' }
  );
}
