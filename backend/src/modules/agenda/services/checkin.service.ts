import { Request } from 'express';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import * as eventoRepo from '../repositories/agenda-evento.repository';
import { CheckinOfflineSyncInput } from '../schemas/agenda.schemas';

export async function fazerCheckinOnline(
  req: Request,
  eventoId: string,
  codigoCheckin: string
) {
  const inscricao = await eventoRepo.findInscricaoByCodigo(eventoId, codigoCheckin);
  if (!inscricao) {
    throw new AppError(404, 'Código de check-in não encontrado para este evento.', 'NOT_FOUND');
  }

  if (inscricao.checkin_em) {
    throw new AppError(
      409,
      `Check-in já realizado em ${new Date(inscricao.checkin_em).toISOString()}.`,
      'DUPLICATE_CHECKIN',
      { checkin_em: inscricao.checkin_em }
    );
  }

  const updated = await eventoRepo.marcarCheckin({
    inscricaoId: inscricao.id,
    checkinEm: new Date().toISOString(),
    usuarioId: req.user!.id,
  });

  await recordAuditLog({
    usuario_id: req.user!.id,
    igreja_id: inscricao.igreja_id,
    entidade: 'agenda_evento_inscricoes',
    entidade_id: inscricao.id,
    acao: 'CHECKIN',
    dados_novos: { codigo_checkin: codigoCheckin },
    ip_address: req.ip ?? null,
  });

  return updated;
}

export async function sincronizarCheckinsOffline(
  req: Request,
  eventoId: string,
  input: CheckinOfflineSyncInput
) {
  let processados = 0;
  let ja_realizados = 0;
  let nao_encontrados = 0;

  for (const reg of input.registros) {
    const inscricao = await eventoRepo.findInscricaoByCodigo(eventoId, reg.codigo_checkin);
    if (!inscricao) {
      nao_encontrados++;
      continue;
    }
    if (inscricao.checkin_em) {
      ja_realizados++;
      continue;
    }

    await eventoRepo.marcarCheckin({
      inscricaoId: inscricao.id,
      checkinEm: reg.checkin_em,
      usuarioId: req.user!.id,
    });
    processados++;
  }

  return { processados, ja_realizados, nao_encontrados };
}
