import cron, { type ScheduledTask } from 'node-cron';
import { pool } from '../../../config/database';
import { CRON_LOCK_IDS, withCronAdvisoryLock } from '../../../shared/utils/cron-lock';
import {
  getDatePartsInSaoPaulo,
  INotificationService,
  notificationService,
} from '../../notificacoes/services/notification.service';

interface EventoLembreteRow {
  id: string;
  titulo: string;
  inicio_em: string | Date;
  escopo: 'PRESBITERIO' | 'LOCAL';
  presbiterio_id_resolvido: string | null;
  igreja_id: string | null;
  eh_hoje: boolean;
}

export async function runAgendaLembretesJob(
  referenceDate: Date = new Date(),
  notifService: INotificationService = notificationService
): Promise<{ eventosVerificados: number; notificacoesDisparadas: number }> {
  return withCronAdvisoryLock(
    'AgendaLembretesCronJob',
    CRON_LOCK_IDS.AGENDA_LEMBRETES,
    async () => {
      const { isoDate } = getDatePartsInSaoPaulo(referenceDate);

      const res = await pool.query<EventoLembreteRow>(
        `SELECT e.id,
                e.titulo,
                e.inicio_em,
                e.escopo,
                COALESCE(e.presbiterio_id, il.presbiterio_id) AS presbiterio_id_resolvido,
                e.igreja_id,
                ((e.inicio_em AT TIME ZONE 'America/Sao_Paulo')::date = $1::date) AS eh_hoje
         FROM agenda_eventos e
         LEFT JOIN igrejas_locais il ON il.id = e.igreja_id
         WHERE e.deleted_at IS NULL
           AND (e.igreja_id IS NULL OR (il.deleted_at IS NULL AND il.ativo = TRUE))
           AND e.status = 'PUBLICADO'
           AND (e.inicio_em AT TIME ZONE 'America/Sao_Paulo')::date IN (
             $1::date,
             ($1::date + INTERVAL '1 day')::date
           )`,
        [isoDate]
      );

      let notificacoesDisparadas = 0;

      for (const ev of res.rows) {
        const jaNotificado = await pool.query(
          `SELECT 1
           FROM notificacoes
           WHERE tipo = 'LEMBRETE_EVENTO'
             AND entidade_origem = 'agenda_eventos'
             AND entidade_origem_id = $1
             AND (
               (created_at AT TIME ZONE 'America/Sao_Paulo')::date = $2::date
               OR metadados->>'data_referencia' = $2::text
             )
           LIMIT 1`,
          [ev.id, isoDate]
        );

        if (jaNotificado.rows.length > 0) {
          continue;
        }

        await notifService.notificarLembreteEvento({
          eventoId: ev.id,
          tituloEvento: ev.titulo,
          inicioEm:
            ev.inicio_em instanceof Date ? ev.inicio_em.toISOString() : String(ev.inicio_em),
          escopo: ev.escopo,
          presbiterioId: ev.presbiterio_id_resolvido,
          igrejaId: ev.igreja_id,
          ehHoje: ev.eh_hoje,
          dataReferencia: isoDate,
        });
        notificacoesDisparadas++;
      }

      return {
        eventosVerificados: res.rows.length,
        notificacoesDisparadas,
      };
    },
    () => ({ eventosVerificados: 0, notificacoesDisparadas: 0 })
  );
}

export function startAgendaLembretesCronJob(): ScheduledTask {
  return cron.schedule(
    '0 9 * * *',
    () => {
      void runAgendaLembretesJob().catch((err) => {
        console.error('[Cron] Erro em agenda-lembretes:', err);
      });
    },
    { timezone: 'America/Sao_Paulo', noOverlap: true }
  );
}
