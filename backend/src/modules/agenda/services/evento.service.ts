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

  return evento;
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
    const foiCancelado = updated.status === 'CANCELADO';

    if (mudouInicio || mudouLocal || foiCancelado) {
      const resumoAlteracao = foiCancelado
        ? 'Evento cancelado.'
        : 'Data/horário ou local alterado.';

      void notifService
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

export async function deleteEvento(req: Request, id: string) {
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

  return withTransaction(async (client) => {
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
}

export async function listInscricoes(req: Request, eventoId: string) {
  await getEventoDetail(req, eventoId);
  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));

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

  return withTransaction(async (client) => {
    const evento = await eventoRepo.findEventoForUpdate(client, eventoId);
    if (!evento) throw new AppError(404, 'Evento não encontrado.', 'NOT_FOUND');

    let ocupadas = await eventoRepo.countVagasOcupadas(client, eventoId);
    const createdList = [];

    const targets: Array<{ pessoaId: string | null }> = input.pessoa_ids
      ? input.pessoa_ids.map((pid) => ({ pessoaId: pid }))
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
  return withTransaction(async (client) => {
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
