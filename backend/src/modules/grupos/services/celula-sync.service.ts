import { Request } from 'express';
import { pool, withTransaction } from '../../../config/database';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { CelulaReuniaoSyncInput } from '../../dashboard/schemas/dashboard.schemas';
import {
  INotificationService,
  notificationService as defaultNotificationService,
} from '../../notificacoes/services/notification.service';
import { assertReuniaoReferenciasSameTenant } from '../repositories/celula-reuniao.repository';
import { assertCelulaAccess } from './celula.service';

export async function syncReunioesOffline(
  req: Request,
  celulaId: string,
  input: CelulaReuniaoSyncInput,
  notifService: INotificationService = defaultNotificationService
) {
  const celula = await assertCelulaAccess(req, celulaId);

  const presbRes = await pool.query<{ presbiterio_id: string }>(
    `SELECT presbiterio_id FROM igrejas_locais WHERE id = $1 LIMIT 1`,
    [celula.igreja_id]
  );
  const presbiterioId = presbRes.rows[0]?.presbiterio_id ?? null;

  const resultados: Array<{
    local_id: string;
    reuniao_id: string;
    status: 'SINCRONIZADO' | 'JA_SINCRONIZADO';
  }> = [];

  for (const item of input.reunioes) {
    const existingRes = await pool.query<{ id: string }>(
      `SELECT id FROM celula_reunioes WHERE offline_local_id = $1 LIMIT 1`,
      [item.local_id]
    );

    if (existingRes.rows[0]) {
      resultados.push({
        local_id: item.local_id,
        reuniao_id: existingRes.rows[0].id,
        status: 'JA_SINCRONIZADO',
      });
      continue;
    }

    const created = await withTransaction(async (client) => {
      await assertReuniaoReferenciasSameTenant(client, celula.igreja_id, {
        presencaPessoaIds: item.presencas.map((p) => p.pessoa_id),
      });

      const rRes = await client.query<{ id: string; data_reuniao: string }>(
        `INSERT INTO celula_reunioes (
           igreja_id, celula_id, data_reuniao, qtd_visitantes, tema,
           registrado_por_usuario_id, offline_local_id
         ) VALUES ($1, $2, $3::date, $4, $5, $6, $7)
         RETURNING id, data_reuniao::text`,
        [
          celula.igreja_id,
          celulaId,
          item.data_reuniao,
          item.qtd_visitantes,
          item.tema ?? null,
          req.user!.id,
          item.local_id,
        ]
      );
      const reuniao = rRes.rows[0]!;

      for (const p of item.presencas) {
        await client.query(
          `INSERT INTO celula_reuniao_presencas (reuniao_id, pessoa_id, presente)
           VALUES ($1, $2, $3)
           ON CONFLICT (reuniao_id, pessoa_id) DO UPDATE SET presente = EXCLUDED.presente`,
          [reuniao.id, p.pessoa_id, p.presente]
        );
      }

      await client.query(
        `UPDATE celulas
         SET ultima_reuniao_em = GREATEST(COALESCE(ultima_reuniao_em, '1900-01-01'::date), $2::date),
             status = 'ATIVO',
             updated_at = NOW()
         WHERE id = $1`,
        [celulaId, item.data_reuniao]
      );

      await recordAuditLog(
        {
          usuario_id: req.user!.id,
          presbiterio_id: req.presbiterioId ?? null,
          igreja_id: celula.igreja_id,
          entidade: 'celula_reunioes',
          entidade_id: reuniao.id,
          acao: 'SYNC_OFFLINE',
          dados_novos: { local_id: item.local_id, data_reuniao: item.data_reuniao },
          ip_address: req.ip ?? null,
        },
        client
      );

      return reuniao;
    });

    if (presbiterioId) {
      void notifService
        .notificarRelatorioCelulaPreenchido({
          reuniaoId: created.id,
          celulaId,
          nomeCelula: celula.nome,
          dataReuniao: created.data_reuniao,
          igrejaId: celula.igreja_id,
          presbiterioId,
          atorUsuarioId: req.user!.id,
        })
        .catch((err) => {
          console.error('[CelulaSyncService] Erro ao notificar:', err);
        });
    }

    resultados.push({
      local_id: item.local_id,
      reuniao_id: created.id,
      status: 'SINCRONIZADO',
    });
  }

  return {
    total_recebidas: input.reunioes.length,
    sincronizadas: resultados.filter((r) => r.status === 'SINCRONIZADO').length,
    ja_existentes: resultados.filter((r) => r.status === 'JA_SINCRONIZADO').length,
    resultados,
  };
}
