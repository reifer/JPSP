import { Request } from 'express';
import { withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { assertCanMutateScope } from '../../../shared/middlewares/role-guard.middleware';
import * as pessoaRepo from '../../pessoas/repositories/pessoa.repository';
import * as repo from '../repositories/escola-turma.repository';
import {
  CreateEscolaInput,
  CreateMatriculaInput,
  CreateTurmaInput,
  EnsinoListQuery,
  UpdateEscolaInput,
  UpdateMatriculaInput,
  UpdateTurmaInput,
} from '../schemas/ensino.schemas';

export async function listEscolas(req: Request) {
  return repo.listEscolas(req.tenantIgrejaId ?? null);
}

export async function createEscola(req: Request, input: CreateEscolaInput) {
  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  const escopo: 'PRESBITERIO' | 'LOCAL' =
    input.escopo ??
    (isGlobal && req.contextModo === 'PRESBITERIO' && !req.tenantIgrejaId
      ? 'PRESBITERIO'
      : 'LOCAL');
  assertCanMutateScope(escopo, req);
  if (escopo === 'LOCAL' && !req.tenantIgrejaId) {
    throw new AppError(400, 'Selecione uma igreja local para criar escola LOCAL.', 'TENANT_REQUIRED');
  }
  return withTransaction(async (client) => {
    const created = await repo.createEscola(
      {
        presbiterioId: req.presbiterioId ?? null,
        igrejaId: req.tenantIgrejaId ?? null,
        input: { ...input, escopo },
      },
      client
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: escopo === 'LOCAL' ? (req.tenantIgrejaId ?? null) : null,
        entidade: 'ensino_escolas',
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

export async function updateEscola(req: Request, id: string, input: UpdateEscolaInput) {
  const escola = await repo.findEscolaById(id);
  if (!escola) throw new AppError(404, 'Escola não encontrada.', 'NOT_FOUND');
  assertCanMutateScope(escola.escopo, req);
  if (escola.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && escola.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a escola de outra igreja.', 'FORBIDDEN_TENANT');
  }
  return withTransaction(async (client) => {
    const updated = await repo.updateEscola(id, input, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: escola.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: escola.escopo === 'LOCAL' ? (escola.igreja_id ?? null) : null,
        entidade: 'ensino_escolas',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: escola,
        dados_novos: updated,
        ip_address: req.ip ?? null,
      },
      client
    );
    return updated;
  });
}

export async function deleteEscola(req: Request, id: string) {
  const escola = await repo.findEscolaById(id);
  if (!escola) throw new AppError(404, 'Escola não encontrada.', 'NOT_FOUND');
  assertCanMutateScope(escola.escopo, req);
  if (escola.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && escola.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a escola de outra igreja.', 'FORBIDDEN_TENANT');
  }

  const activeTurmas = await repo.countActiveTurmasByEscola(id);
  if (activeTurmas > 0) {
    throw new AppError(
      409,
      'Não é possível arquivar escola que possui turmas ativas.',
      'SCHOOL_HAS_ACTIVE_CLASSES'
    );
  }

  await withTransaction(async (client) => {
    await repo.softDeleteEscola(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: escola.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: escola.escopo === 'LOCAL' ? (escola.igreja_id ?? null) : null,
        entidade: 'ensino_escolas',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: escola,
        ip_address: req.ip ?? null,
      },
      client
    );
  });
  return { deleted: true };
}

export async function listTurmas(req: Request, query: EnsinoListQuery) {
  return repo.listTurmas(req.tenantIgrejaId ?? null, query);
}

export async function getTurmaById(req: Request, id: string) {
  const turma = await repo.findTurmaById(id);
  if (!turma) throw new AppError(404, 'Turma não encontrada.', 'NOT_FOUND');

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));

  if (!isGlobal && turma.escopo === 'LOCAL' && turma.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a turma de outra igreja.', 'FORBIDDEN_TENANT');
  }

  return turma;
}

export async function createTurma(req: Request, input: CreateTurmaInput) {
  const escola = await repo.findEscolaById(input.escola_id);
  if (!escola) throw new AppError(404, 'Escola pai não encontrada.', 'NOT_FOUND');

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  const escopo: 'PRESBITERIO' | 'LOCAL' =
    input.escopo ??
    (escola.escopo === 'PRESBITERIO' && isGlobal && req.contextModo === 'PRESBITERIO' && !req.tenantIgrejaId
      ? 'PRESBITERIO'
      : 'LOCAL');
  assertCanMutateScope(escopo, req);

  if (escola.escopo === 'LOCAL') {
    if (!isGlobal && escola.igreja_id !== req.tenantIgrejaId) {
      throw new AppError(403, 'Acesso negado a escola de outra igreja.', 'FORBIDDEN_TENANT');
    }
    if (escopo === 'PRESBITERIO') {
      throw new AppError(
        400,
        'Não é permitido criar turma de escopo PRESBITERIO vinculada a uma escola LOCAL.',
        'VALIDATION_ERROR'
      );
    }
    if (isGlobal && req.tenantIgrejaId && escola.igreja_id !== req.tenantIgrejaId) {
      throw new AppError(403, 'A escola informada pertence a outra igreja.', 'FORBIDDEN_TENANT');
    }
  }

  const targetIgrejaId =
    escopo === 'LOCAL' ? (req.tenantIgrejaId ?? escola.igreja_id ?? null) : null;
  if (escopo === 'LOCAL' && !targetIgrejaId) {
    throw new AppError(400, 'Selecione uma igreja local para criar turma LOCAL.', 'TENANT_REQUIRED');
  }

  return withTransaction(async (client) => {
    const created = await repo.createTurma(
      {
        presbiterioId: req.presbiterioId ?? null,
        igrejaId: targetIgrejaId,
        input: { ...input, escopo },
      },
      client
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: targetIgrejaId,
        entidade: 'ensino_turmas',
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

export async function updateTurma(req: Request, id: string, input: UpdateTurmaInput) {
  const turma = await getTurmaById(req, id);
  assertCanMutateScope(turma.escopo, req);
  if (turma.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && turma.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a turma de outra igreja.', 'FORBIDDEN_TENANT');
  }
  return withTransaction(async (client) => {
    const updated = await repo.updateTurma(id, input, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: turma.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: turma.escopo === 'LOCAL' ? (turma.igreja_id ?? null) : null,
        entidade: 'ensino_turmas',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: turma,
        dados_novos: updated,
        ip_address: req.ip ?? null,
      },
      client
    );
    return updated;
  });
}

export async function deleteTurma(req: Request, id: string) {
  const turma = await getTurmaById(req, id);
  assertCanMutateScope(turma.escopo, req);
  if (turma.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && turma.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a turma de outra igreja.', 'FORBIDDEN_TENANT');
  }
  await withTransaction(async (client) => {
    await repo.softDeleteTurma(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: turma.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: turma.escopo === 'LOCAL' ? (turma.igreja_id ?? null) : null,
        entidade: 'ensino_turmas',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: turma,
        ip_address: req.ip ?? null,
      },
      client
    );
  });
  return { deleted: true };
}

export async function listMatriculas(req: Request, turmaId: string) {
  await getTurmaById(req, turmaId);
  const roles = req.activeRoles ?? [];
  const isGlobal = roles.includes('ADMIN_GLOBAL');

  const isLiderOnly =
    roles.includes('LIDER_CELULA') && !roles.includes('ADMIN_LOCAL') && !isGlobal;

  return repo.listMatriculasByTurma(
    turmaId,
    isGlobal ? null : (req.tenantIgrejaId ?? null),
    isLiderOnly ? (req.allowedCelulaIds ?? []) : undefined
  );
}

export async function createMatricula(
  req: Request,
  turmaId: string,
  input: CreateMatriculaInput
) {
  const turma = await getTurmaById(req, turmaId);
  if (turma.status === 'FINALIZADA') {
    throw new AppError(409, 'Não é possível matricular em turma FINALIZADA.', 'CLASS_FINISHED');
  }

  const pessoa = await pessoaRepo.findPessoaById(input.pessoa_id);
  if (!pessoa || pessoa.deleted_at) {
    throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');
  }

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));

  if (!isGlobal && pessoa.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(
      403,
      'ADMIN_LOCAL só pode matricular jovens da sua própria igreja.',
      'FORBIDDEN_TENANT'
    );
  }
  if (turma.escopo === 'LOCAL' && pessoa.igreja_id !== turma.igreja_id) {
    throw new AppError(
      403,
      'Em turmas locais, a pessoa matriculada deve pertencer à mesma igreja da turma.',
      'FORBIDDEN_TENANT'
    );
  }

  const targetIgrejaId = pessoa.igreja_id ?? req.tenantIgrejaId;
  if (!targetIgrejaId) {
    throw new AppError(400, 'Pessoa sem igreja local vinculada para matrícula.', 'VALIDATION_ERROR');
  }
  return withTransaction(async (client) => {
    const created = await repo.createMatricula(turmaId, targetIgrejaId, input, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: pessoa.igreja_id,
        entidade: 'ensino_turma_matriculas',
        entidade_id: turmaId,
        acao: 'CREATE',
        dados_novos: created,
        ip_address: req.ip ?? null,
      },
      client
    );
    return created;
  });
}

export async function updateMatricula(
  req: Request,
  turmaId: string,
  pessoaId: string,
  input: UpdateMatriculaInput
) {
  await getTurmaById(req, turmaId);
  const existing = await repo.findMatricula(turmaId, pessoaId);
  if (!existing) throw new AppError(404, 'Matrícula não encontrada.', 'NOT_FOUND');

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  if (!isGlobal && existing.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a matrícula de outra igreja.', 'FORBIDDEN_TENANT');
  }

  return withTransaction(async (client) => {
    const updated = await repo.updateMatricula(
      turmaId,
      pessoaId,
      input,
      isGlobal ? null : (req.tenantIgrejaId ?? null),
      client
    );
    if (!updated) throw new AppError(404, 'Matrícula não encontrada.', 'NOT_FOUND');

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: existing.igreja_id,
        entidade: 'ensino_turma_matriculas',
        entidade_id: turmaId,
        acao: 'UPDATE',
        dados_anteriores: existing,
        dados_novos: updated,
        ip_address: req.ip ?? null,
      },
      client
    );

    return updated;
  });
}

export async function deleteMatricula(req: Request, turmaId: string, pessoaId: string) {
  await getTurmaById(req, turmaId);
  const existing = await repo.findMatricula(turmaId, pessoaId);
  if (!existing) throw new AppError(404, 'Matrícula não encontrada.', 'NOT_FOUND');

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  if (!isGlobal && existing.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a matrícula de outra igreja.', 'FORBIDDEN_TENANT');
  }

  await withTransaction(async (client) => {
    const deleted = await repo.deleteMatricula(
      turmaId,
      pessoaId,
      isGlobal ? null : (req.tenantIgrejaId ?? null),
      client
    );
    if (!deleted) throw new AppError(404, 'Matrícula não encontrada.', 'NOT_FOUND');

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: existing.igreja_id,
        entidade: 'ensino_turma_matriculas',
        entidade_id: turmaId,
        acao: 'DELETE',
        dados_anteriores: existing,
        ip_address: req.ip ?? null,
      },
      client
    );
  });

  return { deleted: true };
}
