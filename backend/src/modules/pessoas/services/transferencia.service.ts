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

  if (!pessoa.igreja_id) {
    throw new AppError(
      400,
      'A pessoa não possui igreja de origem vinculada para transferência.',
      'VALIDATION_ERROR'
    );
  }

  const igrejaOrigemId = pessoa.igreja_id;

  if (igrejaOrigemId === input.igreja_destino_id) {
    throw new AppError(400, 'A igreja de destino deve ser diferente da igreja atual.', 'VALIDATION_ERROR');
  }

  const result = await withTransaction(async (client) => {
    const destRes = await client.query<{ id: string; igreja_nome: string }>(
      `SELECT id, COALESCE(NULLIF(TRIM(nome_igreja), ''), nome_juventude) AS igreja_nome
       FROM igrejas_locais WHERE id = $1 AND deleted_at IS NULL AND ativo = TRUE LIMIT 1`,
      [input.igreja_destino_id]
    );
    if (!destRes.rows[0]) {
      throw new AppError(404, 'Igreja de destino não encontrada.', 'NOT_FOUND');
    }

    // 1. Atualiza igreja_id preservando o mesmo pessoa_id e marca sem_celula = TRUE no destino
    await client.query(
      `UPDATE pessoas SET igreja_id = $1, sem_celula = TRUE, updated_at = NOW() WHERE id = $2`,
      [input.igreja_destino_id, pessoaId]
    );

    // 2. Encerra vínculos ativos em células na origem preservando histórico
    await client.query(
      `UPDATE celula_membros
       SET ativo = FALSE, data_saida = CURRENT_DATE
       WHERE pessoa_id = $1 AND igreja_id = $2 AND ativo = TRUE`,
      [pessoaId, igrejaOrigemId]
    );

    // 3. Revoga designações locais (FINANCEIRO / ESTUDOS) na igreja de origem
    await client.query(
      `UPDATE igreja_designacoes
       SET ativo = FALSE, revogado_em = NOW()
       WHERE pessoa_id = $1 AND igreja_id = $2 AND ativo = TRUE`,
      [pessoaId, igrejaOrigemId]
    );

    // 4. Revoga papéis locais e push subscriptions da origem, cria papel base MEMBRO no destino e incrementa versao_token
    const usuarioRes = await client.query<{ id: string }>(
      `SELECT id FROM usuarios WHERE pessoa_id = $1 LIMIT 1`,
      [pessoaId]
    );
    const usuarioId = usuarioRes.rows[0]?.id ?? null;

    if (usuarioId) {
      await client.query(
        `UPDATE usuario_papeis
         SET ativo = FALSE
         WHERE usuario_id = $1
           AND ativo = TRUE
           AND (
             igreja_id = $2
             OR celula_id IN (SELECT id FROM celulas WHERE igreja_id = $2)
           )`,
        [usuarioId, igrejaOrigemId]
      );

      await client.query(
        `UPDATE push_subscriptions
         SET ativo = FALSE,
             igreja_id = NULL,
             updated_at = NOW()
         WHERE usuario_id = $1
           AND igreja_id = $2`,
        [usuarioId, igrejaOrigemId]
      );

      await client.query(
        `INSERT INTO usuario_papeis (
           usuario_id, papel_id, presbiterio_id, igreja_id, celula_id, ativo, atribuido_por_usuario_id
         )
         SELECT $1, p.id, NULL, $2, NULL, TRUE, $3
         FROM papeis p
         WHERE p.codigo = 'MEMBRO'
           AND NOT EXISTS (
             SELECT 1 FROM usuario_papeis up
             WHERE up.usuario_id = $1
               AND up.igreja_id = $2
               AND up.papel_id = p.id
               AND up.ativo = TRUE
           )`,
        [usuarioId, input.igreja_destino_id, req.user!.id]
      );

      await client.query(
        `UPDATE usuarios
         SET versao_token = versao_token + 1,
             updated_at = NOW()
         WHERE id = $1`,
        [usuarioId]
      );
    }

    // 5. Grava histórico imutável em pessoa_transferencias
    const transfRes = await client.query(
      `INSERT INTO pessoa_transferencias (
         pessoa_id, igreja_origem_id, igreja_destino_id, autorizado_por_usuario_id, motivo
       ) VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [pessoaId, igrejaOrigemId, input.igreja_destino_id, req.user!.id, input.motivo]
    );

    // 6. Registra TRANSFER em audit_logs
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: input.igreja_destino_id,
        entidade: 'pessoas',
        entidade_id: pessoaId,
        acao: 'TRANSFER',
        dados_anteriores: { igreja_id: igrejaOrigemId },
        dados_novos: { igreja_id: input.igreja_destino_id, motivo: input.motivo },
        ip_address: req.ip ?? null,
      },
      client
    );

    return transfRes.rows[0]!;
  });

  return result;
}
