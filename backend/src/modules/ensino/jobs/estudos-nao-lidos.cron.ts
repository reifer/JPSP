import cron, { type ScheduledTask } from 'node-cron';
import { pool } from '../../../config/database';
import { CRON_LOCK_IDS, withCronAdvisoryLock } from '../../../shared/utils/cron-lock';
import * as notifRepo from '../../notificacoes/repositories/notificacao.repository';
import {
  getDatePartsInSaoPaulo,
  INotificationService,
  notificationService as defaultNotificationService,
} from '../../notificacoes/services/notification.service';

export async function runEstudosNaoLidosJob(
  referenceDate: Date = new Date(),
  notifService: INotificationService = defaultNotificationService,
  options?: { ignoreWindow?: boolean }
): Promise<{ estudosProcessados: number; notificacoesEnviadas: number }> {
  return withCronAdvisoryLock(
    'EstudosNaoLidosCronJob',
    CRON_LOCK_IDS.ESTUDOS_NAO_LIDOS,
    async () => {
      const { hour, isoDate } = getDatePartsInSaoPaulo(referenceDate);
      if (!options?.ignoreWindow && (hour < 10 || hour > 13)) {
        return { estudosProcessados: 0, notificacoesEnviadas: 0 };
      }

      const estudosRes = await pool.query<{
        id: string;
        titulo: string;
        escopo: 'PRESBITERIO' | 'LOCAL';
        presbiterio_id: string | null;
        presbiterio_id_resolvido: string | null;
        igreja_id: string | null;
        criado_por_usuario_id: string | null;
        grupo_ids: string[];
      }>(
        `SELECT e.id, e.titulo, e.escopo, e.presbiterio_id,
                COALESCE(e.presbiterio_id, il.presbiterio_id) AS presbiterio_id_resolvido,
                e.igreja_id, e.criado_por_usuario_id,
                COALESCE(
                  (SELECT array_agg(eeg.celula_id) FROM ensino_estudo_grupos eeg WHERE eeg.estudo_id = e.id),
                  '{}'::uuid[]
                ) AS grupo_ids
         FROM ensino_estudos e
         LEFT JOIN igrejas_locais il ON il.id = e.igreja_id
         WHERE e.deleted_at IS NULL
           AND (e.igreja_id IS NULL OR (il.deleted_at IS NULL AND il.ativo = TRUE))
           AND e.created_at >= ($1::date - INTERVAL '30 days')`,
        [isoDate]
      );

      let notificacoesEnviadas = 0;

      for (const est of estudosRes.rows) {
        let destinatarios: string[] = [];
        if (est.grupo_ids.length > 0) {
          destinatarios = await notifRepo.findLideresByCelulaIds(est.grupo_ids);
        } else if (est.presbiterio_id || est.igreja_id) {
          destinatarios = await notifRepo.findLideresCelulaUsuarios({
            presbiterioId: est.presbiterio_id_resolvido ?? '',
            igrejaId: est.escopo === 'LOCAL' ? est.igreja_id : null,
          });
        }

        const elegiveis = Array.from(new Set(destinatarios)).filter(
          (uid) => uid !== est.criado_por_usuario_id
        );
        if (elegiveis.length === 0) continue;

        // Claim atômico ANTES de disparar notificação (evita duplicidade entre instâncias/execuções)
        const claimedRes = await pool.query<{ uid: string }>(
          `INSERT INTO ensino_estudo_leituras (estudo_id, usuario_id, ultimo_lembrete_em)
           SELECT $1, uid, NOW()
           FROM UNNEST($2::uuid[]) AS uid
           ON CONFLICT (estudo_id, usuario_id) DO UPDATE
             SET ultimo_lembrete_em = NOW(),
                 updated_at = NOW()
           WHERE ensino_estudo_leituras.lido_em IS NULL
             AND (
               ensino_estudo_leituras.ultimo_lembrete_em IS NULL
               OR (ensino_estudo_leituras.ultimo_lembrete_em AT TIME ZONE 'America/Sao_Paulo')::date < $3::date
             )
           RETURNING usuario_id AS uid`,
          [est.id, elegiveis, isoDate]
        );

        const pendentesIds = claimedRes.rows.map((r) => r.uid);
        if (pendentesIds.length === 0) continue;

        const res = await notifService.notificarUsuarios({
          presbiterioId: est.presbiterio_id_resolvido,
          igrejaId: est.escopo === 'LOCAL' ? est.igreja_id : null,
          atorUsuarioId: null,
          destinatarioUsuarioIds: pendentesIds,
          tipo: 'NOVO_ESTUDO',
          titulo: 'Estudo Pendente de Leitura',
          mensagem: `O estudo "${est.titulo}" aguarda sua leitura.`,
          urlDestino: '/ensino',
          entidadeOrigem: 'ensino_estudos',
          entidadeOrigemId: est.id,
        });

        notificacoesEnviadas += res.criadas;
      }

      return { estudosProcessados: estudosRes.rowCount ?? 0, notificacoesEnviadas };
    },
    () => ({ estudosProcessados: 0, notificacoesEnviadas: 0 })
  );
}

export function startEstudosNaoLidosCronJob(): ScheduledTask {
  return cron.schedule(
    '0 10-13 * * *',
    () => {
      void runEstudosNaoLidosJob().catch((err) => {
        console.error('[EstudosNaoLidosCronJob] Erro:', err);
      });
    },
    { timezone: 'America/Sao_Paulo', noOverlap: true }
  );
}
