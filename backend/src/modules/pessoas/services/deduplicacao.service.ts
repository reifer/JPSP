import { Request } from 'express';
import { pool, withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import * as pessoaRepo from '../repositories/pessoa.repository';
import { AprovarPendenteInput, AutocadastroPublicoInput } from '../schemas/pessoa.schemas';

const DUPLICATE_IDENTITY_PUBLIC_MESSAGE =
  'Não foi possível concluir o autocadastro com os dados informados. Procure a liderança da igreja.';

export async function autocadastroPublico(
  slug: string,
  input: AutocadastroPublicoInput,
  ipAddress: string | null
) {
  const igRes = await pool.query<{ id: string; presbiterio_id: string; igreja_nome: string; nome_juventude: string }>(
    `SELECT id, presbiterio_id, COALESCE(NULLIF(TRIM(nome_igreja), ''), nome_juventude) AS igreja_nome, nome_juventude
     FROM igrejas_locais WHERE slug = $1 AND deleted_at IS NULL AND ativo = TRUE LIMIT 1`,
    [slug]
  );
  const igreja = igRes.rows[0];
  if (!igreja) {
    throw new AppError(404, 'Igreja não encontrada para autocadastro.', 'NOT_FOUND');
  }

  if (input.cpf) {
    const existingCpf = await pessoaRepo.findPessoaByCpfGlobal(input.cpf);
    if (existingCpf) {
      throw new AppError(409, DUPLICATE_IDENTITY_PUBLIC_MESSAGE, 'DUPLICATE_IDENTITY');
    }
  }

  const normalizedEmail = input.email ? input.email.trim().toLowerCase() : null;

  const possiveisDuplicatas = await pessoaRepo.findPossiveisDuplicatas({
    igrejaId: igreja.id,
    nomeCompleto: input.nome_completo,
    email: normalizedEmail,
    telefone: input.telefone ?? null,
  });

  let created: pessoaRepo.PessoaRow;
  try {
    created = await withTransaction(async (client) => {
      const pessoa = await pessoaRepo.createPessoaRecord(client, {
        ...input,
        email: normalizedEmail,
        igreja_id: igreja.id,
        status: 'PENDENTE_REVISAO',
        lgpd_consent: true,
      });

      await recordAuditLog(
        {
          usuario_id: null,
          presbiterio_id: igreja.presbiterio_id,
          igreja_id: igreja.id,
          entidade: 'pessoas',
          entidade_id: pessoa.id,
          acao: 'CREATE',
          dados_novos: {
            origem: 'AUTOCADASTRO_PUBLICO',
            possiveis_duplicatas: possiveisDuplicatas.length,
          },
          ip_address: ipAddress,
        },
        client
      );

      return pessoa;
    });
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === '23505') {
      throw new AppError(409, DUPLICATE_IDENTITY_PUBLIC_MESSAGE, 'DUPLICATE_IDENTITY');
    }
    throw err;
  }

  return {
    id: created.id,
    status: 'PENDENTE_REVISAO' as const,
    message: 'Cadastro recebido com sucesso e enviado para revisão.',
  };
}

export async function listarPendentes(req: Request) {
  const res = await pool.query<{
    id: string;
    igreja_id: string | null;
    nome_completo: string;
    email: string | null;
    telefone: string | null;
    [key: string]: unknown;
  }>(
    `SELECT p.*, COALESCE(NULLIF(TRIM(il.nome_igreja), ''), il.nome_juventude) AS igreja_nome
     FROM pessoas p
     INNER JOIN igrejas_locais il ON il.id = p.igreja_id
     WHERE p.deleted_at IS NULL AND p.status = 'PENDENTE_REVISAO'
       AND ($1::uuid IS NULL OR p.igreja_id = $1)
     ORDER BY p.created_at DESC`,
    [req.tenantIgrejaId ?? null]
  );

  return Promise.all(
    res.rows.map(async (row) => {
      const possiveis_duplicatas = row.igreja_id
        ? await pessoaRepo.findPossiveisDuplicatas({
            igrejaId: row.igreja_id,
            nomeCompleto: row.nome_completo,
            email: row.email,
            telefone: row.telefone,
            excludePessoaId: row.id,
            excludePendentes: true,
          })
        : [];
      return {
        ...row,
        possiveis_duplicatas,
      };
    })
  );
}

export async function aprovarPendente(
  req: Request,
  pendenteId: string,
  input: AprovarPendenteInput
) {
  return withTransaction(async (client) => {
    const pendente = await pessoaRepo.findPessoaById(pendenteId, client);
    if (!pendente || pendente.status !== 'PENDENTE_REVISAO') {
      throw new AppError(404, 'Cadastro pendente não encontrado.', 'NOT_FOUND');
    }

    const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
    if (!isGlobal && pendente.igreja_id !== req.tenantIgrejaId) {
      throw new AppError(403, 'Acesso negado a cadastro de outra igreja.', 'FORBIDDEN_TENANT');
    }

    if (input.acao === 'APROVAR_NOVO') {
      const updated = await pessoaRepo.updatePessoaRecord(client, pendenteId, {
        status: input.status_final,
      });
      await recordAuditLog(
        {
          usuario_id: req.user!.id,
          presbiterio_id: req.presbiterioId ?? null,
          igreja_id: pendente.igreja_id,
          entidade: 'pessoas',
          entidade_id: pendenteId,
          acao: 'UPDATE',
          dados_anteriores: { status: 'PENDENTE_REVISAO' },
          dados_novos: { status: input.status_final },
          ip_address: req.ip ?? null,
        },
        client
      );
      return updated;
    }

    // MESCLAR com targetPessoaId
    if (input.targetPessoaId === pendenteId) {
      throw new AppError(
        400,
        'Não é permitido mesclar o cadastro pendente consigo mesmo.',
        'VALIDATION_ERROR'
      );
    }

    const target = await pessoaRepo.findPessoaById(input.targetPessoaId!, client);
    if (!target || target.deleted_at !== null || target.igreja_id !== pendente.igreja_id) {
      throw new AppError(404, 'Pessoa destino para mesclagem não encontrada na igreja.', 'NOT_FOUND');
    }

    await pessoaRepo.updatePessoaRecord(client, target.id, {
      email: target.email ?? (pendente.email ? pendente.email.trim().toLowerCase() : null),
      telefone: target.telefone ?? pendente.telefone,
      data_nascimento: target.data_nascimento ?? pendente.data_nascimento,
      endereco_cep: target.endereco_cep ?? pendente.endereco_cep,
      endereco_logradouro: target.endereco_logradouro ?? pendente.endereco_logradouro,
      endereco_numero: target.endereco_numero ?? pendente.endereco_numero,
      endereco_bairro: target.endereco_bairro ?? pendente.endereco_bairro,
    });
    await pessoaRepo.archiveOrRestorePessoa(client, pendenteId, true);

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: pendente.igreja_id,
        entidade: 'pessoas',
        entidade_id: target.id,
        acao: 'UPDATE',
        dados_novos: { mesclado_de_pendente_id: pendenteId },
        ip_address: req.ip ?? null,
      },
      client
    );

    return pessoaRepo.findPessoaById(target.id, client);
  });
}
