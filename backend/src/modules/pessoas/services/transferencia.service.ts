import { Request } from 'express';
import { withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import * as pessoaRepo from '../repositories/pessoa.repository';
import { TransferirPessoaInput } from '../schemas/pessoa.schemas';

export async function transferirPessoa(
  req: Request,
  pessoaId: string,
  input: TransferirPessoaInput
) {
  const pessoa = await pessoaRepo.findPessoaById(pessoaId);
  if (!pessoa) {
    throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');
  }

  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && pessoa.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Você só pode transferir pessoas da sua igreja.', 'FORBIDDEN_TENANT');
  }

  if (pessoa.igreja_id === input.igreja_destino_id) {
    throw new AppError(400, 'A igreja de destino deve ser diferente da igreja atual.', 'VALIDATION_ERROR');
  }

  const result = await withTransaction(async (client) => {
    const destRes = await client.query<{ id: string; igreja_nome: string }>(
      `SELECT id, COALESCE(NULLIF(TRIM(nome_igreja), ''), nome_juventude) AS igreja_nome
       FROM igrejas_locais WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [input.igreja_destino_id]
    );
    if (!destRes.rows[0]) {
      throw new AppError(404, 'Igreja de destino não encontrada.', 'NOT_FOUND');
    }

    // 1. Atualiza igreja_id preservando o mesmo pessoa_id
    await client.query(
      `UPDATE pessoas SET igreja_id = $1, updated_at = NOW() WHERE id = $2`,
      [input.igreja_destino_id, pessoaId]
    );

    // 2. Encerra vínculos ativos em células na origem preservando histórico
    await client.query(
      `UPDATE celula_membros
       SET ativo = FALSE, data_saida = CURRENT_DATE
       WHERE pessoa_id = $1 AND igreja_id = $2 AND ativo = TRUE`,
      [pessoaId, pessoa.igreja_id]
    );

    // 3. Grava histórico imutável em pessoa_transferencias
    const transfRes = await client.query(
      `INSERT INTO pessoa_transferencias (
         pessoa_id, igreja_origem_id, igreja_destino_id, autorizado_por_usuario_id, motivo
       ) VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [pessoaId, pessoa.igreja_id, input.igreja_destino_id, req.user!.id, input.motivo]
    );

    // 4. Registra TRANSFER em audit_logs
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: input.igreja_destino_id,
        entidade: 'pessoas',
        entidade_id: pessoaId,
        acao: 'TRANSFER',
        dados_anteriores: { igreja_id: pessoa.igreja_id },
        dados_novos: { igreja_id: input.igreja_destino_id, motivo: input.motivo },
        ip_address: req.ip ?? null,
      },
      client
    );

    return transfRes.rows[0]!;
  });

  return result;
}
