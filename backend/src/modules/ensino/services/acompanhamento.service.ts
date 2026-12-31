import { Request } from 'express';
import { pool, withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import * as repo from '../repositories/acompanhamento.repository';
import {
  CreateAcompanhamentoInput,
  UpdateAcompanhamentoInput,
} from '../schemas/ensino.schemas';

function isLiderOnly(req: Request): boolean {
  const roles = req.activeRoles ?? [];
  return (
    roles.includes('LIDER_CELULA') &&
    !roles.includes('ADMIN_LOCAL') &&
    !roles.includes('ADMIN_GLOBAL')
  );
}

async function assertCelulaScopeForAcompanhamento(
  req: Request,
  celulaId: string,
  igrejaId: string
): Promise<void> {
  if (isLiderOnly(req) && !(req.allowedCelulaIds ?? []).includes(celulaId)) {
    throw new AppError(
      403,
      'Líder de grupo só pode gerenciar acompanhamentos dos grupos sob sua liderança.',
      'FORBIDDEN_CELULA'
    );
  }
  const celRes = await pool.query<{ id: string; igreja_id: string }>(
    `SELECT id, igreja_id FROM celulas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [celulaId]
  );
  const celula = celRes.rows[0];
  if (!celula) {
    throw new AppError(404, 'Grupo não encontrado.', 'NOT_FOUND');
  }
  if (celula.igreja_id !== igrejaId) {
    throw new AppError(403, 'Grupo informado pertence a outra igreja.', 'FORBIDDEN_TENANT');
  }
}

async function assertParticipantesScopeForAcompanhamento(
  req: Request,
  pessoaIds: string[],
  igrejaId: string
): Promise<void> {
  const uniqueIds = Array.from(new Set(pessoaIds));
  if (uniqueIds.length === 0) return;

  const pessoasRes = await pool.query<{ id: string; igreja_id: string | null }>(
    `SELECT id, igreja_id FROM pessoas WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [uniqueIds]
  );
  if (pessoasRes.rows.length !== uniqueIds.length) {
    throw new AppError(404, 'Um ou mais participantes não foram encontrados.', 'NOT_FOUND');
  }
  if (pessoasRes.rows.some((p) => p.igreja_id !== igrejaId)) {
    throw new AppError(
      403,
      'Todos os participantes do acompanhamento devem pertencer à mesma igreja.',
      'FORBIDDEN_TENANT'
    );
  }

  if (isLiderOnly(req)) {
    const others = uniqueIds.filter((pid) => pid !== req.user!.pessoa_id);
    if (others.length > 0) {
      const allowedCelulas = req.allowedCelulaIds ?? [];
      if (allowedCelulas.length === 0) {
        throw new AppError(
          403,
          'Líder de grupo só pode incluir participantes dos grupos sob sua liderança.',
          'FORBIDDEN_CELULA'
        );
      }
      const membersRes = await pool.query<{ pessoa_id: string }>(
        `SELECT DISTINCT pessoa_id
         FROM celula_membros
         WHERE pessoa_id = ANY($1::uuid[])
           AND celula_id = ANY($2::uuid[])
           AND ativo = TRUE`,
        [others, allowedCelulas]
      );
      if (membersRes.rows.length !== others.length) {
        throw new AppError(
          403,
          'Líder de grupo só pode incluir participantes dos grupos sob sua liderança.',
          'FORBIDDEN_CELULA'
        );
      }
    }
  }
}

export async function listAcompanhamentos(req: Request) {
  const roles = req.activeRoles ?? [];
  const isGlobal = roles.includes('ADMIN_GLOBAL');
  const isAdminLocal = roles.includes('ADMIN_LOCAL');
  const isLiderOnly = roles.includes('LIDER_CELULA') && !isAdminLocal && !isGlobal;
  const isMembroOnly = roles.includes('MEMBRO') && !isLiderOnly && !isAdminLocal && !isGlobal;

  return repo.listAcompanhamentos({
    tenantIgrejaId: req.tenantIgrejaId ?? null,
    allowedCelulaIds: req.allowedCelulaIds ?? [],
    restrictToCelulas: isLiderOnly,
    membroPessoaId: isMembroOnly ? req.user!.pessoa_id : null,
  });
}

export async function createAcompanhamento(req: Request, input: CreateAcompanhamentoInput) {
  if (!req.tenantIgrejaId) {
    throw new AppError(400, 'Selecione uma igreja local para criar acompanhamento.', 'TENANT_REQUIRED');
  }

  if (isLiderOnly(req) && !input.celula_id) {
    throw new AppError(
      403,
      'Líder de grupo só pode criar acompanhamento vinculado a um grupo sob sua liderança.',
      'FORBIDDEN_CELULA'
    );
  }
  if (input.celula_id) {
    await assertCelulaScopeForAcompanhamento(req, input.celula_id, req.tenantIgrejaId);
  }
  await assertParticipantesScopeForAcompanhamento(
    req,
    input.participantes.map((p) => p.pessoa_id),
    req.tenantIgrejaId
  );

  const initialStatus = input.progresso_percentual >= 100 ? 'CONCLUIDO' : 'EM_ANDAMENTO';

  return withTransaction(async (client) => {
    const created = await repo.createAcompanhamento(
      client,
      req.tenantIgrejaId!,
      input,
      initialStatus
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: req.tenantIgrejaId!,
        entidade: 'ensino_acompanhamentos',
        entidade_id: created.id,
        acao: 'CREATE',
        dados_novos: created,
        ip_address: req.ip ?? null,
      },
      client
    );
    return created;
  });
}

export async function updateAcompanhamento(
  req: Request,
  id: string,
  input: UpdateAcompanhamentoInput
) {
  const before = await repo.findAcompanhamentoById(id);
  if (!before) throw new AppError(404, 'Acompanhamento não encontrado.', 'NOT_FOUND');

  if (!req.activeRoles?.includes('ADMIN_GLOBAL') && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a acompanhamento de outra igreja.', 'FORBIDDEN_TENANT');
  }

  if (
    isLiderOnly(req) &&
    (!before.celula_id || !(req.allowedCelulaIds ?? []).includes(before.celula_id))
  ) {
    throw new AppError(
      403,
      'Você só pode editar acompanhamentos dos grupos que lidera.',
      'FORBIDDEN_CELULA'
    );
  }

  if (input.celula_id !== undefined) {
    if (isLiderOnly(req) && !input.celula_id) {
      throw new AppError(
        403,
        'Líder de grupo não pode desvincular o acompanhamento do seu grupo.',
        'FORBIDDEN_CELULA'
      );
    }
    if (input.celula_id) {
      await assertCelulaScopeForAcompanhamento(req, input.celula_id, before.igreja_id);
    }
  }

  if (input.participantes && input.participantes.length > 0) {
    await assertParticipantesScopeForAcompanhamento(
      req,
      input.participantes.map((p) => p.pessoa_id),
      before.igreja_id
    );
  }

  const nextStatus =
    input.progresso_percentual !== undefined && input.progresso_percentual >= 100
      ? 'CONCLUIDO'
      : input.status;

  return withTransaction(async (client) => {
    const updated = await repo.updateAcompanhamento(client, id, { ...input, status: nextStatus });
    if (updated) {
      await recordAuditLog(
        {
          usuario_id: req.user!.id,
          presbiterio_id: req.presbiterioId ?? null,
          igreja_id: before.igreja_id,
          entidade: 'ensino_acompanhamentos',
          entidade_id: id,
          acao: 'UPDATE',
          dados_anteriores: before,
          dados_novos: updated,
          ip_address: req.ip ?? null,
        },
        client
      );
    }
    return updated;
  });
}

export async function deleteAcompanhamento(req: Request, id: string) {
  const before = await repo.findAcompanhamentoById(id);
  if (!before) throw new AppError(404, 'Acompanhamento não encontrado.', 'NOT_FOUND');

  if (!req.activeRoles?.includes('ADMIN_GLOBAL') && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a acompanhamento de outra igreja.', 'FORBIDDEN_TENANT');
  }

  if (
    isLiderOnly(req) &&
    (!before.celula_id || !(req.allowedCelulaIds ?? []).includes(before.celula_id))
  ) {
    throw new AppError(
      403,
      'Você só pode excluir acompanhamentos dos grupos que lidera.',
      'FORBIDDEN_CELULA'
    );
  }

  await withTransaction(async (client) => {
    await repo.softDeleteAcompanhamento(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: before.igreja_id,
        entidade: 'ensino_acompanhamentos',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: before,
        ip_address: req.ip ?? null,
      },
      client
    );
  });
  return { deleted: true };
}
