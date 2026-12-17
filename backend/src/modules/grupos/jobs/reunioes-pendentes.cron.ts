import cron from 'node-cron';
import { pool } from '../../../config/database';
import * as notifRepo from '../../notificacoes/repositories/notificacao.repository';
import {
  getDatePartsInSaoPaulo,
  INotificationService,
  notificationService as defaultNotificationService,
} from '../../notificacoes/services/notification.service';

export async function runReunioesPendentesJob(
  referenceDate: Date = new Date(),
  notifService: INotificationService = defaultNotificationService
): Promise<{ pendentesEncontradas: number; notificacoesEnviadas: number }> {
  const { isoDate } = getDatePartsInSaoPaulo(referenceDate);

  const res = await pool.query<{
    reuniao_id: string;
    celula_id: string;
    nome_celula: string;
    data_reuniao: string;
    igreja_id: string;
    presbiterio_id: string;
  }>(
    `SELECT cr.id AS reuniao_id,
            cr.celula_id,
            c.nome AS nome_celula,
            cr.data_reuniao::text AS data_reuniao,
            cr.igreja_id,
            il.presbiterio_id
     FROM celula_reunioes cr
     INNER JOIN celulas c ON c.id = cr.celula_id AND c.deleted_at IS NULL
     INNER JOIN igrejas_locais il ON il.id = cr.igreja_id
     WHERE cr.data_reuniao <= $1::date
       AND cr.nota_geral IS NULL
       AND (
         cr.ultimo_lembrete_pendente_em IS NULL
         OR (cr.ultimo_lembrete_pendente_em AT TIME ZONE 'America/Sao_Paulo')::date < $1::date
       )`,
    [isoDate]
  );

  let notificacoesEnviadas = 0;

  for (const row of res.rows) {
    const lideres = await notifRepo.findLideresByCelulaIds([row.celula_id]);
    if (lideres.length === 0) continue;

    await notifService.notificarRelatorioPendente({
      reuniaoId: row.reuniao_id,
      celulaId: row.celula_id,
      nomeCelula: row.nome_celula,
      dataReuniao: row.data_reuniao,
      igrejaId: row.igreja_id,
      presbiterioId: row.presbiterio_id,
      destinatarioUsuarioIds: lideres,
    });

    await pool.query(
      `UPDATE celula_reunioes SET ultimo_lembrete_pendente_em = NOW() WHERE id = $1`,
      [row.reuniao_id]
    );
    notificacoesEnviadas += lideres.length;
  }

  return {
    pendentesEncontradas: res.rowCount ?? 0,
    notificacoesEnviadas,
  };
}

export function startReunioesPendentesCronJob(): void {
  cron.schedule(
    '0 11 * * *',
    () => {
      void runReunioesPendentesJob().catch((err) => {
        console.error('[ReunioesPendentesCronJob] Erro:', err);
      });
    },
    { timezone: 'America/Sao_Paulo' }
  );
}
