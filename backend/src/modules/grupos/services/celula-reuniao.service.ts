import { Request } from 'express';
import { pool, withTransaction } from '../../../config/database';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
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
  const presbRes = await pool.query<{ presbiterio_id: string }>(
    `SELECT presbiterio_id FROM igrejas_locais WHERE id = $1 LIMIT 1`,
    [celula.igreja_id]
  );
  const presbiterioId = presbRes.rows[0]?.presbiterio_id;
  if (presbiterioId) {
    void notifService
      .notificarRelatorioCelulaPreenchido({
        reuniaoId: reuniao.id,
        celulaId,
        nomeCelula: celula.nome,
        dataReuniao: reuniao.data_reuniao,
        igrejaId: celula.igreja_id,
        presbiterioId,
        atorUsuarioId: req.user!.id,
      })
      .catch((err) => {
        console.error('[CelulaReuniaoService] Erro ao disparar notificação:', err);
      });
  }

  return reuniao;
}

export async function atualizarReuniao(
  req: Request,
  celulaId: string,
  reuniaoId: string,
  input: UpdateReuniaoCelulaInput
) {
  const celula = await assertCelulaAccess(req, celulaId);
  return withTransaction(async (client) => {
    const updated = await reuniaoRepo.updateReuniaoWithPresencas(
      client,
      reuniaoId,
      celulaId,
      input
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        igreja_id: celula.igreja_id,
        entidade: 'celula_reunioes',
        entidade_id: reuniaoId,
        acao: 'UPDATE',
        dados_novos: updated,
        ip_address: req.ip ?? null,
      },
      client
    );
    return updated;
  });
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
