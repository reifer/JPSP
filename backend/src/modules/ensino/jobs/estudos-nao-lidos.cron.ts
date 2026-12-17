import cron from 'node-cron';
import { pool } from '../../../config/database';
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
  const { hour, isoDate } = getDatePartsInSaoPaulo(referenceDate);
  if (!options?.ignoreWindow && (hour < 10 || hour > 13)) {
    return { estudosProcessados: 0, notificacoesEnviadas: 0 };
  }

  const estudosRes = await pool.query<{
    id: string;
    titulo: string;
    escopo: 'PRESBITERIO' | 'LOCAL';
    presbiterio_id: string | null;
    igreja_id: string | null;
    criado_por_usuario_id: string | null;
    grupo_ids: string[];
  }>(
    `SELECT e.id, e.titulo, e.escopo, e.presbiterio_id, e.igreja_id, e.criado_por_usuario_id,
            COALESCE(
              (SELECT array_agg(eeg.celula_id) FROM ensino_estudo_grupos eeg WHERE eeg.estudo_id = e.id),
              '{}'::uuid[]
            ) AS grupo_ids
     FROM ensino_estudos e
     WHERE e.deleted_at IS NULL
       AND e.created_at >= ($1::date - INTERVAL '30 days')`,
    [isoDate]
  );

  let notificacoesEnviadas = 0;

  for (const est of estudosRes.rows) {
    let destinatarios: string[] = [];
    if (est.grupo_ids.length > 0) {
      destinatarios = await notifRepo.findLideresByCelulaIds(est.grupo_ids);
    } else if (est.presbiterio_id) {
      destinatarios = await notifRepo.findLideresCelulaUsuarios({
        presbiterioId: est.presbiterio_id,
        igrejaId: est.escopo === 'LOCAL' ? est.igreja_id : null,
      });
    }

    const elegiveis = Array.from(new Set(destinatarios)).filter(
      (uid) => uid !== est.criado_por_usuario_id
    );
    if (elegiveis.length === 0) continue;

    // Filtrar apenas quem ainda não leu e não recebeu lembrete hoje (America/Sao_Paulo)
    const pendentesRes = await pool.query<{ uid: string }>(
      `SELECT u_id AS uid
       FROM UNNEST($1::uuid[]) AS u_id
       LEFT JOIN ensino_estudo_leituras eel
         ON eel.estudo_id = $2 AND eel.usuario_id = u_id
       WHERE eel.lido_em IS NULL
         AND (
           eel.ultimo_lembrete_em IS NULL
           OR (eel.ultimo_lembrete_em AT TIME ZONE 'America/Sao_Paulo')::date < $3::date
         )`,
      [elegiveis, est.id, isoDate]
    );

    const pendentesIds = pendentesRes.rows.map((r) => r.uid);
    if (pendentesIds.length === 0) continue;

    const res = await notifService.notificarUsuarios({
      presbiterioId: est.presbiterio_id,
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

    await pool.query(
      `INSERT INTO ensino_estudo_leituras (estudo_id, usuario_id, ultimo_lembrete_em)
       SELECT $1, uid, NOW()
       FROM UNNEST($2::uuid[]) AS uid
       ON CONFLICT (estudo_id, usuario_id) DO UPDATE SET
         ultimo_lembrete_em = NOW(),
         updated_at = NOW()`,
      [est.id, pendentesIds]
    );

    notificacoesEnviadas += res.criadas;
  }

  return { estudosProcessados: estudosRes.rowCount ?? 0, notificacoesEnviadas };
}

export function startEstudosNaoLidosCronJob(): void {
  cron.schedule(
    '0 10-13 * * *',
    () => {
      void runEstudosNaoLidosJob().catch((err) => {
        console.error('[EstudosNaoLidosCronJob] Erro:', err);
      });
    },
    { timezone: 'America/Sao_Paulo' }
  );
}
