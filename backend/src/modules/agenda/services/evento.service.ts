import crypto from 'node:crypto';
import { Request } from 'express';
import { withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { assertCanMutateScope } from '../../../shared/middlewares/role-guard.middleware';
import {
  formatTimestampPtBrSaoPaulo,
  INotificationService,
  notificationService as defaultNotificationService,
} from '../../notificacoes/services/notification.service';
import * as eventoRepo from '../repositories/agenda-evento.repository';
import {
  CreateEventoInput,
  CreateInscricaoInput,
  UpdateEventoInput,
} from '../schemas/agenda.schemas';

export async function listEventos(req: Request, status?: string) {
  const onlyPublished =
    req.activeRoles?.includes('MEMBRO') &&
    !req.activeRoles?.includes('ADMIN_LOCAL') &&
    !req.activeRoles?.includes('ADMIN_GLOBAL');

  return eventoRepo.listEventos({
    tenantIgrejaId: req.tenantIgrejaId ?? null,
    status,
    onlyPublished: Boolean(onlyPublished),
  });
}

export async function getEventoDetail(req: Request, id: string) {
  const evento = await eventoRepo.findEventoById(id);
  if (!evento) throw new AppError(404, 'Evento não encontrado.', 'NOT_FOUND');

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));

  if (!isGlobal && evento.escopo === 'LOCAL' && evento.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a evento de outra igreja.', 'FORBIDDEN_TENANT');
  }

  const minhaInscricao = req.user?.pessoa_id
    ? await eventoRepo.findMinhaInscricaoByEvento(id, req.user.pessoa_id)
    : null;

  return {
    ...evento,
    minha_inscricao: minhaInscricao,
  };
}

export async function createEvento(
  req: Request,
  input: CreateEventoInput,
  notifService: INotificationService = defaultNotificationService
) {
  const escopo = input.escopo ?? (req.contextModo === 'PRESBITERIO' ? 'PRESBITERIO' : 'LOCAL');
  assertCanMutateScope(escopo, req);

  const created = await withTransaction(async (client) => {
    const evento = await eventoRepo.createEvento(client, {
      escopo,
      presbiterioId: req.presbiterioId ?? null,
      igrejaId: req.tenantIgrejaId ?? null,
      input,
    });

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: escopo === 'LOCAL' ? (req.tenantIgrejaId ?? null) : null,
        entidade: 'agenda_eventos',
        entidade_id: evento.id,
        acao: 'CREATE',
        dados_novos: evento,
        ip_address: req.ip ?? null,
      },
      client
    );

    return evento;
  });

  if (created.escopo === 'PRESBITERIO' && created.status === 'PUBLICADO' && created.presbiterio_id) {
    void notifService
      .notificarNovoEventoGlobal({
        eventoId: created.id,
        tituloEvento: created.titulo,
        inicioEm: formatTimestampPtBrSaoPaulo(created.inicio_em),
        presbiterioId: created.presbiterio_id,
        atorUsuarioId: req.user!.id,
      })
      .catch((err) => console.error('[EventoService] Erro push evento global:', err));
  }

  return created;
}

export async function updateEvento(
  req: Request,
  id: string,
  input: UpdateEventoInput,
  notifService: INotificationService = defaultNotificationService
) {
  const before = await eventoRepo.findEventoById(id);
  if (!before) throw new AppError(404, 'Evento não encontrado.', 'NOT_FOUND');

  assertCanMutateScope(before.escopo, req);
  if (before.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a evento de outra igreja.', 'FORBIDDEN_TENANT');
  }

  const updated = await withTransaction(async (client) => {
    const ev = await eventoRepo.updateEvento(client, id, input);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: before.igreja_id,
        entidade: 'agenda_eventos',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: before,
        dados_novos: ev,
        ip_address: req.ip ?? null,
      },
      client
    );
    return ev!;
  });

  if (
    before.escopo === 'PRESBITERIO' &&
    before.status !== 'PUBLICADO' &&
    updated.status === 'PUBLICADO' &&
    updated.presbiterio_id
  ) {
    void notifService
      .notificarNovoEventoGlobal({
        eventoId: updated.id,
        tituloEvento: updated.titulo,
        inicioEm: formatTimestampPtBrSaoPaulo(updated.inicio_em),
        presbiterioId: updated.presbiterio_id,
        atorUsuarioId: req.user!.id,
      })
      .catch((err) => console.error('[EventoService] Erro push evento global:', err));
  } else if (before.status === 'PUBLICADO') {
    const mudouInicio =
      new Date(before.inicio_em).getTime() !== new Date(updated.inicio_em).getTime();
    const mudouLocal = (before.local_nome ?? '') !== (updated.local_nome ?? '');
    const foiCancelado = updated.status === 'ARQUIVADO';

    if (mudouInicio || mudouLocal || foiCancelado) {
      const resumoAlteracao = foiCancelado
        ? 'Evento cancelado.'
        : 'Data/horário ou local alterado.';

      await notifService
        .notificarEventoAtualizado({
          eventoId: updated.id,
          tituloEvento: updated.titulo,
          inicioEm: updated.inicio_em,
          escopo: updated.escopo,
          presbiterioId: updated.presbiterio_id ?? req.presbiterioId ?? null,
          igrejaId: updated.igreja_id ?? null,
          atorUsuarioId: req.user!.id,
          resumoAlteracao,
        })
        .catch((err) => console.error('[EventoService] Erro push evento atualizado:', err));
    }
  }

  return updated;
}

export async function duplicarEvento(req: Request, id: string) {
  const original = await eventoRepo.findEventoById(id);
  if (!original) throw new AppError(404, 'Evento não encontrado.', 'NOT_FOUND');

  assertCanMutateScope(original.escopo, req);
  if (original.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && original.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a evento de outra igreja.', 'FORBIDDEN_TENANT');
  }

  return withTransaction(async (client) => {
    const cloned = await eventoRepo.createEvento(client, {
      escopo: original.escopo,
      presbiterioId: original.presbiterio_id,
      igrejaId: original.igreja_id,
      eventoOrigemId: original.id,
      input: {
        titulo: `${original.titulo} (Cópia)`,
        descricao: original.descricao,
        inicio_em: new Date(original.inicio_em).toISOString(),
        fim_em: original.fim_em ? new Date(original.fim_em).toISOString() : null,
        local_nome: original.local_nome,
        centro_custo_id: original.centro_custo_id,
        pago: original.pago,
        valor_inscricao: Number(original.valor_inscricao ?? 0),
        limite_vagas: original.limite_vagas,
        status: 'RASCUNHO',
      },
    });

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: original.igreja_id,
        entidade: 'agenda_eventos',
        entidade_id: cloned.id,
        acao: 'CLONE',
        dados_novos: { evento_origem_id: original.id },
        ip_address: req.ip ?? null,
      },
      client
    );

    return cloned;
  });
}

export async function deleteEvento(
  req: Request,
  id: string,
  notifService: INotificationService = defaultNotificationService
) {
  const before = await eventoRepo.findEventoById(id);
  if (!before) throw new AppError(404, 'Evento não encontrado.', 'NOT_FOUND');

  assertCanMutateScope(before.escopo, req);
  if (
    before.escopo === 'LOCAL' &&
    !req.activeRoles?.includes('ADMIN_GLOBAL') &&
    before.igreja_id !== req.tenantIgrejaId
  ) {
    throw new AppError(403, 'Acesso negado a evento de outra igreja.', 'FORBIDDEN_TENANT');
  }

  const result = await withTransaction(async (client) => {
    await eventoRepo.softDeleteEvento(client, id);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: before.igreja_id,
        entidade: 'agenda_eventos',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: before,
        ip_address: req.ip ?? null,
      },
      client
    );
    return { deleted: true, id };
  });

  if (before.status === 'PUBLICADO') {
    await notifService
      .notificarEventoAtualizado({
        eventoId: before.id,
        tituloEvento: before.titulo,
        inicioEm: before.inicio_em,
        escopo: before.escopo,
        presbiterioId: before.presbiterio_id ?? req.presbiterioId ?? null,
        igrejaId: before.igreja_id ?? null,
        atorUsuarioId: req.user!.id,
        resumoAlteracao: 'Evento cancelado.',
      })
      .catch((err) => console.error('[EventoService] Erro push evento cancelado:', err));
  }

  return result;
}

export async function listInscricoes(req: Request, eventoId: string) {
  const evento = await getEventoDetail(req, eventoId);
  const roles = req.activeRoles ?? [];
  const isGlobal = roles.includes('ADMIN_GLOBAL');
  const isFullReader =
    isGlobal ||
    roles.includes('ADMIN_LOCAL') ||
    Boolean(req.activeDesignacoes?.includes('FINANCEIRO'));

  if (!isFullReader) {
    if (evento.status !== 'PUBLICADO') {
      throw new AppError(
        403,
        'Inscrições indisponíveis para evento não publicado.',
        'EVENT_NOT_PUBLISHED'
      );
    }
    const rows = await eventoRepo.listInscricoesByEvento(
      eventoId,
      req.tenantIgrejaId ?? null
    );
    return rows.map((row) => ({
      id: row.id,
      evento_id: row.evento_id,
      igreja_id: row.igreja_id,
      pessoa_id: row.pessoa_id,
      nome_completo: row.nome_completo,
      visitante_nome: row.visitante_nome,
      igreja_nome: row.igreja_nome,
      status_inscricao: row.status_inscricao,
      codigo_checkin: row.codigo_checkin,
      checkin_em: row.checkin_em,
      checkin_por_usuario_id: row.checkin_por_usuario_id,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));
  }

  return eventoRepo.listInscricoesByEvento(
    eventoId,
    isGlobal ? null : (req.tenantIgrejaId ?? null)
  );
}

export async function createInscricoes(
  req: Request,
  eventoId: string,
  input: CreateInscricaoInput
) {
  const igrejaId = req.tenantIgrejaId;
  if (!igrejaId) {
    throw new AppError(400, 'Selecione uma igreja local para inscrever participantes.', 'TENANT_REQUIRED');
  }

  const roles = req.activeRoles ?? [];
  const isGlobal = roles.includes('ADMIN_GLOBAL');
  const isAdmin = isGlobal || roles.includes('ADMIN_LOCAL');
  const isLiderOnly = !isAdmin && roles.includes('LIDER_CELULA');
  const isMembroOnly = !isAdmin && !isLiderOnly;

  return withTransaction(async (client) => {
    const evento = await eventoRepo.findEventoForUpdate(client, eventoId);
    if (!evento) throw new AppError(404, 'Evento não encontrado.', 'NOT_FOUND');

    if (evento.escopo === 'LOCAL' && evento.igreja_id !== igrejaId) {
      throw new AppError(
        403,
        'Acesso negado para inscrição em evento de outra igreja.',
        'FORBIDDEN_TENANT'
      );
    }

    if (evento.status !== 'PUBLICADO') {
      throw new AppError(
        403,
        'Inscrições só são permitidas em eventos publicados.',
        'EVENT_NOT_PUBLISHED'
      );
    }

    if (isMembroOnly) {
      if (!input.pessoa_ids || input.pessoa_ids.length === 0 || Boolean(input.visitante_nome)) {
        throw new AppError(
          403,
          'Membros só podem realizar a própria inscrição.',
          'FORBIDDEN_ROLE'
        );
      }
      if (input.pessoa_ids.some((pid) => pid !== req.user!.pessoa_id)) {
        throw new AppError(
          403,
          'Você só pode inscrever a si mesmo no evento.',
          'FORBIDDEN_ROLE'
        );
      }
    }

    if (input.pessoa_ids && input.pessoa_ids.length > 0) {
      const uniqueIds = Array.from(new Set(input.pessoa_ids));
      const pessoasRes = await client.query<{ id: string; igreja_id: string | null }>(
        `SELECT id, igreja_id FROM pessoas WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
        [uniqueIds]
      );
      if (pessoasRes.rows.length !== uniqueIds.length) {
        throw new AppError(
          404,
          'Uma ou mais pessoas informadas não foram encontradas.',
          'NOT_FOUND'
        );
      }
      if (pessoasRes.rows.some((p) => p.igreja_id !== igrejaId)) {
        throw new AppError(
          403,
          'Não é permitido inscrever pessoa de outra igreja.',
          'FORBIDDEN_TENANT'
        );
      }

      if (isLiderOnly) {
        const otherPessoaIds = uniqueIds.filter((pid) => pid !== req.user!.pessoa_id);
        if (otherPessoaIds.length > 0) {
          const allowedCelulas = req.allowedCelulaIds ?? [];
          if (allowedCelulas.length === 0) {
            throw new AppError(
              403,
              'Você só pode inscrever participantes dos grupos que lidera.',
              'FORBIDDEN_CELULA'
            );
          }
          const membersRes = await client.query<{ pessoa_id: string }>(
            `SELECT DISTINCT pessoa_id
             FROM celula_membros
             WHERE pessoa_id = ANY($1::uuid[])
               AND celula_id = ANY($2::uuid[])
               AND ativo = TRUE`,
            [otherPessoaIds, allowedCelulas]
          );
          if (membersRes.rows.length !== otherPessoaIds.length) {
            throw new AppError(
              403,
              'Você só pode inscrever participantes dos grupos que lidera.',
              'FORBIDDEN_CELULA'
            );
          }
        }
      }
    }

    let ocupadas = await eventoRepo.countVagasOcupadas(client, eventoId);
    const createdList = [];

    const targets: Array<{ pessoaId: string | null }> = input.pessoa_ids
      ? Array.from(new Set(input.pessoa_ids)).map((pid) => ({ pessoaId: pid }))
      : [{ pessoaId: null }];

    for (const target of targets) {
      const lotado = evento.limite_vagas !== null && ocupadas >= evento.limite_vagas;
      const statusInscricao: 'LISTA_ESPERA' | 'PENDENTE' | 'CONFIRMADA' = lotado
        ? 'LISTA_ESPERA'
        : evento.pago
        ? 'PENDENTE'
        : 'CONFIRMADA';

      if (!lotado) ocupadas++;

      const codigoCheckin = crypto.randomBytes(6).toString('hex').toUpperCase();
      const inscricao = await eventoRepo.createInscricao(client, {
        eventoId,
        igrejaId,
        pessoaId: target.pessoaId,
        visitanteNome: input.visitante_nome ?? null,
        visitanteEmail: input.visitante_email ?? null,
        visitanteTelefone: input.visitante_telefone ?? null,
        statusInscricao,
        codigoCheckin,
      });
      await recordAuditLog(
        {
          usuario_id: req.user!.id,
          presbiterio_id: req.presbiterioId ?? null,
          igreja_id: igrejaId,
          entidade: 'agenda_evento_inscricoes',
          entidade_id: inscricao.id,
          acao: 'CREATE',
          dados_novos: inscricao,
          ip_address: req.ip ?? null,
        },
        client
      );
      createdList.push(inscricao);
    }

    return createdList;
  });
}

export async function cancelarInscricao(
  req: Request,
  eventoId: string,
  inscricaoId: string
) {
  const roles = req.activeRoles ?? [];
  const isGlobal = roles.includes('ADMIN_GLOBAL');
  const isAdminLocal = roles.includes('ADMIN_LOCAL');

  return withTransaction(async (client) => {
    const existing = await eventoRepo.findInscricaoByIdForUpdate(client, eventoId, inscricaoId);
    if (!existing) {
      throw new AppError(404, 'Inscrição não encontrada ou já cancelada.', 'NOT_FOUND');
    }

    if (
      !isGlobal &&
      (existing.igreja_id !== req.tenantIgrejaId ||
        (existing.evento_escopo === 'LOCAL' && existing.evento_igreja_id !== req.tenantIgrejaId))
    ) {
      throw new AppError(403, 'Acesso negado a inscrição de outra igreja.', 'FORBIDDEN_TENANT');
    }

    if (!isGlobal && !isAdminLocal) {
      if (!existing.pessoa_id || existing.pessoa_id !== req.user!.pessoa_id) {
        throw new AppError(
          403,
          'Você só pode cancelar a sua própria inscrição.',
          'FORBIDDEN_ROLE'
        );
      }
    }

    if (existing.status_inscricao === 'CANCELADA') {
      throw new AppError(404, 'Inscrição não encontrada ou já cancelada.', 'NOT_FOUND');
    }

    const canceled = await eventoRepo.cancelarInscricao(client, eventoId, inscricaoId);
    if (!canceled) {
      throw new AppError(404, 'Inscrição não encontrada ou já cancelada.', 'NOT_FOUND');
    }
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        igreja_id: canceled.igreja_id,
        entidade: 'agenda_evento_inscricoes',
        entidade_id: inscricaoId,
        acao: 'DELETE',
        dados_anteriores: canceled,
        ip_address: req.ip ?? null,
      },
      client
    );
    return canceled;
  });
}
