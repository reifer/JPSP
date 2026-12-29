import cron, { type ScheduledTask } from 'node-cron';
import { pool } from '../../../config/database';
import { CRON_LOCK_IDS, withCronAdvisoryLock } from '../../../shared/utils/cron-lock';
import {
  INotificationService,
  notificationService,
} from '../../notificacoes/services/notification.service';

interface AlertaSemReuniaoRow {
  id: string;
  nome: string;
  igreja_id: string;
  presbiterio_id: string;
  dias_sem_reuniao: number;
}

interface EvasaoRow {
  pessoa_id: string;
  celula_id: string;
  nome_completo: string;
  celula_nome: string;
  igreja_id: string;
  presbiterio_id: string;
  faltas_consecutivas: number;
}

export async function runCelulaHealthJob(
  referenceDate: Date = new Date(),
  notifService: INotificationService = notificationService
): Promise<{
  inativadas: number;
  alerta21Dias: number;
  evasao3Faltas: number;
  notificacoesDisparadas: number;
}> {
  return withCronAdvisoryLock(
    'CelulaHealthCronJob',
    CRON_LOCK_IDS.CELULA_HEALTH,
    async () => {
      // 1. Regra de 30 dias -> INATIVO
      const inativadasRes = await pool.query<{ id: string }>(
        `UPDATE celulas
         SET status = 'INATIVO', updated_at = NOW()
         WHERE deleted_at IS NULL
           AND status = 'ATIVO'
           AND EXISTS (
             SELECT 1 FROM igrejas_locais il
             WHERE il.id = celulas.igreja_id
               AND il.deleted_at IS NULL
               AND il.ativo = TRUE
           )
           AND COALESCE(ultima_reuniao_em, created_at) < ($1::timestamptz - INTERVAL '30 days')
         RETURNING id`,
        [referenceDate.toISOString()]
      );

      // 2. Alerta preventivo 21-29 dias
      const alerta21Res = await pool.query<AlertaSemReuniaoRow>(
        `SELECT c.id,
                c.nome,
                c.igreja_id,
                il.presbiterio_id,
                EXTRACT(DAY FROM ($1::timestamptz - COALESCE(c.ultima_reuniao_em, c.created_at)))::int AS dias_sem_reuniao
         FROM celulas c
         INNER JOIN igrejas_locais il ON il.id = c.igreja_id AND il.deleted_at IS NULL AND il.ativo = TRUE
         WHERE c.deleted_at IS NULL
           AND c.status = 'ATIVO'
           AND COALESCE(c.ultima_reuniao_em, c.created_at) BETWEEN ($1::timestamptz - INTERVAL '30 days') AND ($1::timestamptz - INTERVAL '21 days')`,
        [referenceDate.toISOString()]
      );

      // 3. Detecção de >= 3 ausências consecutivas (somente pessoas/grupos/igrejas ativos)
      const evasaoRes = await pool.query<EvasaoRow>(
        `WITH chamadas_ordenadas AS (
           SELECT cm.celula_id, cm.pessoa_id, crp.presente,
                  ROW_NUMBER() OVER (PARTITION BY cm.celula_id, cm.pessoa_id ORDER BY cr.data_reuniao DESC, cr.created_at DESC) AS rn
           FROM celula_membros cm
           INNER JOIN celula_reunioes cr ON cr.celula_id = cm.celula_id
           INNER JOIN celula_reuniao_presencas crp ON crp.reuniao_id = cr.id AND crp.pessoa_id = cm.pessoa_id
           INNER JOIN pessoas p ON p.id = cm.pessoa_id AND p.deleted_at IS NULL AND p.status = 'ATIVO'
           INNER JOIN celulas c ON c.id = cm.celula_id AND c.deleted_at IS NULL AND c.status = 'ATIVO'
           INNER JOIN igrejas_locais il ON il.id = c.igreja_id AND il.deleted_at IS NULL AND il.ativo = TRUE
           WHERE cm.ativo = TRUE
             AND cr.data_reuniao <= ($1::timestamptz AT TIME ZONE 'America/Sao_Paulo')::date
         ),
         primeira_presenca AS (
           SELECT celula_id, pessoa_id,
                  MIN(rn) FILTER (WHERE presente = TRUE) AS primeira_rn_presente,
                  MAX(rn) AS total_chamadas
           FROM chamadas_ordenadas
           GROUP BY celula_id, pessoa_id
         )
         SELECT pp.pessoa_id,
                pp.celula_id,
                p.nome_completo,
                c.nome AS celula_nome,
                c.igreja_id,
                il.presbiterio_id,
                COALESCE(pp.primeira_rn_presente - 1, pp.total_chamadas)::int AS faltas_consecutivas
         FROM primeira_presenca pp
         INNER JOIN pessoas p ON p.id = pp.pessoa_id AND p.deleted_at IS NULL AND p.status = 'ATIVO'
         INNER JOIN celulas c ON c.id = pp.celula_id AND c.deleted_at IS NULL AND c.status = 'ATIVO'
         INNER JOIN igrejas_locais il ON il.id = c.igreja_id AND il.deleted_at IS NULL AND il.ativo = TRUE
         WHERE COALESCE(pp.primeira_rn_presente - 1, pp.total_chamadas) >= 3`,
        [referenceDate.toISOString()]
      );

      let notificacoesDisparadas = 0;

      for (const row of alerta21Res.rows) {
        const jaNotificado = await pool.query(
          `SELECT 1
           FROM notificacoes
           WHERE tipo = 'GRUPO_SEM_REUNIAO'
             AND entidade_origem = 'celulas'
             AND entidade_origem_id = $1
             AND created_at >= NOW() - INTERVAL '7 days'
           LIMIT 1`,
          [row.id]
        );
        if (jaNotificado.rows.length > 0) {
          continue;
        }

        await notifService.notificarGrupoSemReuniao({
          celulaId: row.id,
          nomeCelula: row.nome,
          diasSemReuniao: Math.max(21, row.dias_sem_reuniao || 21),
          igrejaId: row.igreja_id,
          presbiterioId: row.presbiterio_id,
        });
        notificacoesDisparadas++;
      }

      for (const row of evasaoRes.rows) {
        const jaNotificado = await pool.query(
          `SELECT 1
           FROM notificacoes
           WHERE tipo = 'ALERTA_EVASAO'
             AND entidade_origem = 'pessoas'
             AND entidade_origem_id = $1
             AND (metadados->>'celula_id') = $2
             AND created_at >= NOW() - INTERVAL '7 days'
           LIMIT 1`,
          [row.pessoa_id, row.celula_id]
        );
        if (jaNotificado.rows.length > 0) {
          continue;
        }

        await notifService.notificarAlertaEvasao({
          pessoaId: row.pessoa_id,
          nomePessoa: row.nome_completo,
          celulaId: row.celula_id,
          nomeCelula: row.celula_nome,
          faltasConsecutivas: row.faltas_consecutivas,
          igrejaId: row.igreja_id,
          presbiterioId: row.presbiterio_id,
        });
        notificacoesDisparadas++;
      }

      return {
        inativadas: inativadasRes.rowCount ?? 0,
        alerta21Dias: alerta21Res.rowCount ?? 0,
        evasao3Faltas: evasaoRes.rowCount ?? 0,
        notificacoesDisparadas,
      };
    },
    () => ({ inativadas: 0, alerta21Dias: 0, evasao3Faltas: 0, notificacoesDisparadas: 0 })
  );
}

export function startCelulaHealthCronJob(): ScheduledTask {
  return cron.schedule(
    '0 2 * * *',
    () => {
      void runCelulaHealthJob().catch((err) => {
        console.error('[CelulaHealthCronJob] Erro:', err);
      });
    },
    { timezone: 'America/Sao_Paulo', noOverlap: true }
  );
}
