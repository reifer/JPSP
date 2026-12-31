import { Request } from 'express';
import { withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import * as eventoRepo from '../repositories/agenda-evento.repository';
import { CheckinOfflineSyncInput } from '../schemas/agenda.schemas';

async function assertCheckinEventoAccess(req: Request, eventoId: string) {
  const evento = await eventoRepo.findEventoById(eventoId);
  if (!evento) {
    throw new AppError(404, 'Evento não encontrado.', 'NOT_FOUND');
  }

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));

  if (evento.escopo === 'LOCAL') {
    if (!isGlobal && evento.igreja_id !== req.tenantIgrejaId) {
      throw new AppError(
        403,
        'Acesso negado para realizar check-in em evento de outra igreja.',
        'FORBIDDEN_TENANT'
      );
    }
    if (
      isGlobal &&
      req.contextModo === 'LOCAL' &&
      req.tenantIgrejaId &&
      evento.igreja_id !== req.tenantIgrejaId
    ) {
      throw new AppError(
        403,
        'O contexto ativo não corresponde à igreja do evento local.',
        'FORBIDDEN_TENANT'
      );
    }
  }

  if (evento.status !== 'PUBLICADO') {
    throw new AppError(
      403,
      'Check-in só é permitido em eventos publicados.',
      'EVENT_NOT_PUBLISHED'
    );
  }

  return { evento, isGlobal };
}

export async function fazerCheckinOnline(
  req: Request,
  eventoId: string,
  codigoCheckin: string
) {
  const { isGlobal } = await assertCheckinEventoAccess(req, eventoId);

  const inscricao = await eventoRepo.findInscricaoByCodigo(eventoId, codigoCheckin);
  if (!inscricao) {
    throw new AppError(404, 'Código de check-in não encontrado para este evento.', 'NOT_FOUND');
  }

  if (!isGlobal && inscricao.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(
      403,
      'Acesso negado para realizar check-in de inscrição de outra igreja.',
      'FORBIDDEN_TENANT'
    );
  }

  if (inscricao.checkin_em) {
    throw new AppError(
      409,
      `Check-in já realizado em ${new Date(inscricao.checkin_em).toISOString()}.`,
      'DUPLICATE_CHECKIN',
      { checkin_em: inscricao.checkin_em }
    );
  }

  const updated = await withTransaction(async (client) => {
    const row = await eventoRepo.marcarCheckin(
      {
        inscricaoId: inscricao.id,
        checkinEm: new Date().toISOString(),
        usuarioId: req.user!.id,
      },
      client
    );
    if (!row) return null;

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        igreja_id: inscricao.igreja_id,
        entidade: 'agenda_evento_inscricoes',
        entidade_id: inscricao.id,
        acao: 'CHECKIN',
        dados_novos: { codigo_checkin: codigoCheckin },
        ip_address: req.ip ?? null,
      },
      client
    );

    return row;
  });

  if (!updated) {
    const latest = await eventoRepo.findInscricaoByCodigo(eventoId, codigoCheckin);
    if (!latest) {
      throw new AppError(404, 'Código de check-in não encontrado para este evento.', 'NOT_FOUND');
    }
    throw new AppError(
      409,
      `Check-in já realizado em ${new Date(latest.checkin_em).toISOString()}.`,
      'DUPLICATE_CHECKIN',
      { checkin_em: latest.checkin_em }
    );
  }

  return updated;
}

export async function sincronizarCheckinsOffline(
  req: Request,
  eventoId: string,
  input: CheckinOfflineSyncInput
) {
  const { isGlobal } = await assertCheckinEventoAccess(req, eventoId);

  let processados = 0;
  let ja_realizados = 0;
  let nao_encontrados = 0;

  for (const reg of input.registros) {
    const inscricao = await eventoRepo.findInscricaoByCodigo(eventoId, reg.codigo_checkin);
    if (!inscricao) {
      nao_encontrados++;
      continue;
    }
    if (!isGlobal && inscricao.igreja_id !== req.tenantIgrejaId) {
      throw new AppError(
        403,
        'Acesso negado para sincronizar check-in de inscrição de outra igreja.',
        'FORBIDDEN_TENANT'
      );
    }
    if (inscricao.checkin_em) {
      ja_realizados++;
      continue;
    }

    const synced = await withTransaction(async (client) => {
      const updated = await eventoRepo.marcarCheckin(
        {
          inscricaoId: inscricao.id,
          checkinEm: reg.checkin_em,
          usuarioId: req.user!.id,
        },
        client
      );
      if (!updated) return false;

      await recordAuditLog(
        {
          usuario_id: req.user!.id,
          igreja_id: inscricao.igreja_id,
          entidade: 'agenda_evento_inscricoes',
          entidade_id: inscricao.id,
          acao: 'CHECKIN_SYNC',
          dados_novos: { codigo_checkin: reg.codigo_checkin, checkin_em: reg.checkin_em },
          ip_address: req.ip ?? null,
        },
        client
      );
      return true;
    });
    if (!synced) {
      ja_realizados++;
      continue;
    }
    processados++;
  }

  return { processados, ja_realizados, nao_encontrados };
}
