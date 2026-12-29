import { Request } from 'express';
import { pool, withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { toDateOnlyISO } from '../../../shared/utils/timezone';
import {
  INotificationService,
  notificationService as defaultNotificationService,
} from '../../notificacoes/services/notification.service';
import * as pessoaRepo from '../../pessoas/repositories/pessoa.repository';
import * as membroRepo from '../repositories/celula-membro.repository';
import * as reuniaoRepo from '../repositories/celula-reuniao.repository';
import {
  CreateReuniaoCelulaInput,
  CreateVisitanteCelulaInput,
  MetricasReunioesQuery,
  UpdateReuniaoCelulaInput,
} from '../schemas/celula.schemas';
import { assertCelulaAccess } from './celula.service';

export async function listReunioes(req: Request, celulaId: string) {
  await assertCelulaAccess(req, celulaId);
  const isMembroOnly =
    req.activeRoles?.includes('MEMBRO') &&
    !req.activeRoles?.includes('LIDER_CELULA') &&
    !req.activeRoles?.includes('ADMIN_LOCAL') &&
    !req.activeRoles?.includes('ADMIN_GLOBAL');

  return reuniaoRepo.listReunioesByCelula(
    celulaId,
    isMembroOnly ? req.user!.pessoa_id : null
  );
}

export async function getMetricasReunioes(
  req: Request,
  celulaId: string,
  query: MetricasReunioesQuery
) {
  await assertCelulaAccess(req, celulaId);
  return reuniaoRepo.getMetricasReunioesByCelula(celulaId, query);
}

export async function dispararNotificacaoRelatorioFinalizado(params: {
  reuniaoId: string;
  celulaId: string;
  nomeCelula: string;
  dataReuniao: string;
  igrejaId: string;
  notaGeral: number | null | undefined;
  atorUsuarioId: string;
  notifService: INotificationService;
}): Promise<void> {
  if (params.notaGeral === null || params.notaGeral === undefined) {
    return;
  }

  const claimRes = await pool.query<{ id: string }>(
    `UPDATE celula_reunioes
     SET relatorio_notificado_em = NOW()
     WHERE id = $1 AND relatorio_notificado_em IS NULL
     RETURNING id`,
    [params.reuniaoId]
  );
  if ((claimRes.rowCount ?? 0) === 0) {
    return;
  }

  const presbRes = await pool.query<{ presbiterio_id: string }>(
    `SELECT presbiterio_id FROM igrejas_locais WHERE id = $1 LIMIT 1`,
    [params.igrejaId]
  );
  const presbiterioId = presbRes.rows[0]?.presbiterio_id;
  if (presbiterioId) {
    void params.notifService
      .notificarRelatorioCelulaPreenchido({
        reuniaoId: params.reuniaoId,
        celulaId: params.celulaId,
        nomeCelula: params.nomeCelula,
        dataReuniao: params.dataReuniao,
        igrejaId: params.igrejaId,
        presbiterioId,
        atorUsuarioId: params.atorUsuarioId,
      })
      .catch((err) => {
        console.error('[CelulaReuniaoService] Erro ao disparar notificação:', err);
      });
  }
}

export async function criarReuniao(
  req: Request,
  celulaId: string,
  input: CreateReuniaoCelulaInput,
  notifService: INotificationService = defaultNotificationService
) {
  const celula = await assertCelulaAccess(req, celulaId);

  const reuniao = await withTransaction(async (client) => {
    const created = await reuniaoRepo.createReuniaoWithPresencas(client, {
      igrejaId: celula.igreja_id,
      celulaId,
      registradoPorUsuarioId: req.user!.id,
      input,
    });

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: celula.igreja_id,
        entidade: 'celula_reunioes',
        entidade_id: created.id,
        acao: 'CREATE',
        dados_novos: created,
        ip_address: req.ip ?? null,
      },
      client
    );

    return created;
  });

  // Gatilho 3: Notifica ADMIN_LOCAL da igreja e ADMIN_GLOBAL (não bloqueante)
  await dispararNotificacaoRelatorioFinalizado({
    reuniaoId: reuniao.id,
    celulaId,
    nomeCelula: celula.nome,
    dataReuniao: reuniao.data_reuniao,
    igrejaId: celula.igreja_id,
    notaGeral: input.nota_geral,
    atorUsuarioId: req.user!.id,
    notifService,
  });

  return reuniao;
}

export async function atualizarReuniao(
  req: Request,
  celulaId: string,
  reuniaoId: string,
  input: UpdateReuniaoCelulaInput,
  notifService: INotificationService = defaultNotificationService
) {
  const celula = await assertCelulaAccess(req, celulaId);
  const updated = await withTransaction(async (client) => {
    const row = await reuniaoRepo.updateReuniaoWithPresencas(
      client,
      reuniaoId,
      celulaId,
      celula.igreja_id,
      input
    );
    if (!row) {
      throw new AppError(404, 'Reunião não encontrada neste grupo.', 'NOT_FOUND');
    }
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        igreja_id: celula.igreja_id,
        entidade: 'celula_reunioes',
        entidade_id: reuniaoId,
        acao: 'UPDATE',
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );
    return row;
  });

  if (updated) {
    const dataReuniaoStr = toDateOnlyISO(updated.data_reuniao as unknown as Date | string);
    await dispararNotificacaoRelatorioFinalizado({
      reuniaoId: updated.id,
      celulaId,
      nomeCelula: celula.nome,
      dataReuniao: dataReuniaoStr,
      igrejaId: celula.igreja_id,
      notaGeral: updated.nota_geral,
      atorUsuarioId: req.user!.id,
      notifService,
    });
  }

  return updated;
}

export async function criarVisitantePelaCelula(
  req: Request,
  celulaId: string,
  input: CreateVisitanteCelulaInput
) {
  const celula = await assertCelulaAccess(req, celulaId);

  return withTransaction(async (client) => {
    const pessoa = await pessoaRepo.createPessoaRecord(client, {
      igreja_id: celula.igreja_id,
      nome_completo: input.nome_completo,
      telefone: input.telefone,
      email: input.email ?? null,
      data_nascimento: input.data_nascimento ?? null,
      genero: input.genero,
      lgpd_consent: true,
      status: 'VISITANTE',
    });

    const membro = await membroRepo.addMembro(client, celula.igreja_id, celulaId, {
      pessoa_id: pessoa.id,
      funcao: 'VISITANTE',
    });

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        igreja_id: celula.igreja_id,
        entidade: 'pessoas',
        entidade_id: pessoa.id,
        acao: 'CREATE',
        dados_novos: { origem: 'CELULA_VISITANTE', celula_id: celulaId },
        ip_address: req.ip ?? null,
      },
      client
    );

    return { pessoa, membro };
  });
}
