import { Request } from 'express';
import { pool, withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { CelulaReuniaoSyncInput } from '../../dashboard/schemas/dashboard.schemas';
import {
  INotificationService,
  notificationService as defaultNotificationService,
} from '../../notificacoes/services/notification.service';
import { syncCelulaUltimaReuniao } from '../repositories/celula-reuniao.repository';
import { dispararNotificacaoRelatorioFinalizado } from './celula-reuniao.service';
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
    const syncOutcome = await withTransaction(async (client) => {
      const uniquePessoaIds = Array.from(new Set(item.presencas.map((p) => p.pessoa_id)));
      let validPessoaIdSet = new Set<string>();

      if (uniquePessoaIds.length > 0) {
        const pessoasRes = await client.query<{
          id: string;
          igreja_id: string | null;
          deleted_at: Date | null;
        }>(`SELECT id, igreja_id, deleted_at FROM pessoas WHERE id = ANY($1::uuid[])`, [
          uniquePessoaIds,
        ]);

        if (pessoasRes.rows.some((r) => r.igreja_id !== celula.igreja_id)) {
          throw new AppError(
            403,
            'Não é permitido vincular presença ou visitante de outra igreja na reunião.',
            'FORBIDDEN_TENANT'
          );
        }

        validPessoaIdSet = new Set(
          pessoasRes.rows.filter((r) => r.deleted_at === null).map((r) => r.id)
        );
      }

      const rRes = await client.query<{ id: string; data_reuniao: string; nota_geral: number | null }>(
        `INSERT INTO celula_reunioes (
           igreja_id, celula_id, data_reuniao, qtd_visitantes, tema,
           nota_geral, registrado_por_usuario_id, offline_local_id
         ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8)
         ON CONFLICT (offline_local_id) DO NOTHING
         RETURNING id, data_reuniao::text, nota_geral`,
        [
          celula.igreja_id,
          celulaId,
          item.data_reuniao,
          item.qtd_visitantes,
          item.tema ?? null,
          item.nota_geral ?? null,
          req.user!.id,
          item.local_id,
        ]
      );

      if ((rRes.rowCount ?? 0) === 0) {
        const existingRes = await client.query<{ id: string; celula_id: string }>(
          `SELECT id, celula_id FROM celula_reunioes WHERE offline_local_id = $1 LIMIT 1`,
          [item.local_id]
        );
        const existing = existingRes.rows[0];
        if (!existing) {
          throw new AppError(
            409,
            'Conflito de idempotência ao sincronizar reunião offline.',
            'SYNC_CONFLICT'
          );
        }
        if (existing.celula_id !== celulaId) {
          throw new AppError(
            403,
            'O identificador offline informado pertence a outro grupo.',
            'FORBIDDEN_TENANT'
          );
        }
        return {
          id: existing.id,
          data_reuniao: item.data_reuniao,
          nota_geral: null as number | null,
          status: 'JA_SINCRONIZADO' as const,
        };
      }

      const reuniao = rRes.rows[0]!;
      const presencasValidas = item.presencas.filter((p) => validPessoaIdSet.has(p.pessoa_id));

      for (const p of presencasValidas) {
        await client.query(
          `INSERT INTO celula_reuniao_presencas (reuniao_id, pessoa_id, presente)
           VALUES ($1, $2, $3)
           ON CONFLICT (reuniao_id, pessoa_id) DO UPDATE SET presente = EXCLUDED.presente`,
          [reuniao.id, p.pessoa_id, p.presente]
        );
      }

      await syncCelulaUltimaReuniao(client, celulaId, { forceActive: true });

      await recordAuditLog(
        {
          usuario_id: req.user!.id,
          presbiterio_id: req.presbiterioId ?? null,
          igreja_id: celula.igreja_id,
          entidade: 'celula_reunioes',
          entidade_id: reuniao.id,
          acao: 'SYNC_OFFLINE',
          dados_novos: {
            local_id: item.local_id,
            data_reuniao: item.data_reuniao,
            presencas_ignoradas: item.presencas.length - presencasValidas.length,
          },
          ip_address: req.ip ?? null,
        },
        client
      );

      return {
        id: reuniao.id,
        data_reuniao: reuniao.data_reuniao,
        nota_geral: reuniao.nota_geral,
        status: 'SINCRONIZADO' as const,
      };
    });

    if (syncOutcome.status === 'SINCRONIZADO' && presbiterioId) {
      await dispararNotificacaoRelatorioFinalizado({
        reuniaoId: syncOutcome.id,
        celulaId,
        nomeCelula: celula.nome,
        dataReuniao: syncOutcome.data_reuniao,
        igrejaId: celula.igreja_id,
        notaGeral: syncOutcome.nota_geral,
        atorUsuarioId: req.user!.id,
        notifService,
      }).catch((err) => {
        console.error('[CelulaSyncService] Erro ao notificar:', err);
      });
    }

    resultados.push({
      local_id: item.local_id,
      reuniao_id: syncOutcome.id,
      status: syncOutcome.status,
    });
  }

  return {
    total_recebidas: input.reunioes.length,
    sincronizadas: resultados.filter((r) => r.status === 'SINCRONIZADO').length,
    ja_existentes: resultados.filter((r) => r.status === 'JA_SINCRONIZADO').length,
    resultados,
  };
}
