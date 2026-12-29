import cron, { type ScheduledTask } from 'node-cron';
import { pool } from '../../../config/database';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { CRON_LOCK_IDS, withCronAdvisoryLock } from '../../../shared/utils/cron-lock';
import {
  getDatePartsInSaoPaulo,
  INotificationService,
  notificationService as defaultNotificationService,
} from '../../notificacoes/services/notification.service';

export async function runAniversariantesJob(
  referenceDate: Date = new Date(),
  notifService: INotificationService = defaultNotificationService
): Promise<number> {
  return withCronAdvisoryLock(
    'AniversariantesCronJob',
    CRON_LOCK_IDS.ANIVERSARIANTES,
    async () => {
      const { month: mes, day: dia, isoDate } = getDatePartsInSaoPaulo(referenceDate);

      const res = await pool.query<{
        pessoa_id: string;
        nome_completo: string;
        igreja_id: string;
        presbiterio_id: string;
        usuario_proprio_id: string | null;
        celula_ids: string[] | null;
      }>(
        `SELECT
           p.id AS pessoa_id,
           p.nome_completo,
           p.igreja_id,
           il.presbiterio_id,
           u.id AS usuario_proprio_id,
           ARRAY_AGG(c.id) FILTER (WHERE c.id IS NOT NULL) AS celula_ids
         FROM pessoas p
         INNER JOIN igrejas_locais il ON il.id = p.igreja_id AND il.deleted_at IS NULL AND il.ativo = TRUE
         LEFT JOIN usuarios u ON u.pessoa_id = p.id
         LEFT JOIN celula_membros cm ON cm.pessoa_id = p.id AND cm.ativo = TRUE
         LEFT JOIN celulas c ON c.id = cm.celula_id AND c.deleted_at IS NULL AND c.status = 'ATIVO'
         WHERE p.deleted_at IS NULL
           AND p.status = 'ATIVO'
           AND p.data_nascimento IS NOT NULL
           AND EXTRACT(MONTH FROM p.data_nascimento) = $1
           AND EXTRACT(DAY FROM p.data_nascimento) = $2
         GROUP BY p.id, p.nome_completo, p.igreja_id, il.presbiterio_id, u.id`,
        [mes, dia]
      );

      for (const row of res.rows) {
        const alreadySent = await pool.query(
          `SELECT 1 FROM notificacoes
           WHERE tipo = 'ANIVERSARIANTE_DIA'
             AND entidade_origem_id = $1
             AND (
               (created_at AT TIME ZONE 'America/Sao_Paulo')::date = $2::date
               OR metadados->>'data_referencia' = $2::text
             )
           LIMIT 1`,
          [row.pessoa_id, isoDate]
        );
        if ((alreadySent.rowCount ?? 0) > 0) {
          continue;
        }

        await notifService.notificarAniversarianteDoDia({
          pessoaId: row.pessoa_id,
          nomePessoa: row.nome_completo,
          igrejaId: row.igreja_id,
          presbiterioId: row.presbiterio_id,
          celulaIds: row.celula_ids ?? [],
          usuarioProprioId: row.usuario_proprio_id,
          dataReferencia: isoDate,
        });

        await recordAuditLog({
          usuario_id: null,
          presbiterio_id: row.presbiterio_id,
          igreja_id: row.igreja_id,
          entidade: 'pessoas',
          entidade_id: row.pessoa_id,
          acao: 'BIRTHDAY_PUSH_SENT',
          dados_novos: { nome_completo: row.nome_completo, mes, dia },
        });
      }

      return res.rows.length;
    },
    () => 0
  );
}

export function startAniversariantesCronJob(): ScheduledTask {
  return cron.schedule(
    '0 8 * * *',
    () => {
      void runAniversariantesJob().catch((err) => {
        console.error('[AniversariantesCronJob] Erro:', err);
      });
    },
    { timezone: 'America/Sao_Paulo', noOverlap: true }
  );
}
