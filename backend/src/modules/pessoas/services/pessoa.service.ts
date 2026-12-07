import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { Request } from 'express';
import { pool, withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import * as pessoaRepo from '../repositories/pessoa.repository';
import * as auxRepo from '../repositories/pessoa-aux.repository';
import {
  BatchPessoasInput,
  CreatePessoaInput,
  ListPessoasQuery,
  UpdatePessoaInput,
} from '../schemas/pessoa.schemas';

function canViewPrivateNotes(req: Request): boolean {
  const roles = req.activeRoles ?? [];
  return roles.includes('ADMIN_GLOBAL') || roles.includes('ADMIN_LOCAL');
}

const CATEGORIA_PADRAO_NOME: Record<'PASTOR' | 'LIDER' | 'MEMBRO', string> = {
  PASTOR: 'Pastor',
  LIDER: 'Líder',
  MEMBRO: 'Membro',
};

async function assertCanAssignPerfilAcesso(
  req: Request,
  perfilSolicitado: 'ADMIN_GLOBAL' | 'ADMIN_LOCAL' | 'LIDER_CELULA' | 'MEMBRO',
  targetIgrejaId: string | null
): Promise<void> {
  const roles = req.activeRoles ?? [];
  let allowed = false;

  if (roles.includes('ADMIN_GLOBAL')) {
    allowed = true;
  } else if (roles.includes('ADMIN_LOCAL')) {
    allowed = perfilSolicitado === 'LIDER_CELULA' || perfilSolicitado === 'MEMBRO';
  } else if (roles.includes('LIDER_CELULA')) {
    allowed = perfilSolicitado === 'MEMBRO';
  }

  if (!allowed) {
    await recordAuditLog({
      usuario_id: req.user?.id,
      presbiterio_id: req.presbiterioId ?? null,
      igreja_id: targetIgrejaId,
      entidade: 'pessoas',
      entidade_id: req.user?.id ?? '00000000-0000-0000-0000-000000000000',
      acao: 'RBAC_HIERARCHY_VIOLATION',
      dados_novos: {
        perfilSolicitado,
        activeRoles: roles,
      },
      ip_address: req.ip ?? null,
    });

    throw new AppError(
      403,
      'Seu perfil atual não possui permissão para criar usuários com o nível de acesso solicitado.',
      'RBAC_HIERARCHY_VIOLATION'
    );
  }
}

function isLiderCelulaOnly(req: Request): boolean {
  const roles = req.activeRoles ?? [];
  return (
    roles.includes('LIDER_CELULA') &&
    !roles.includes('ADMIN_GLOBAL') &&
    !roles.includes('DIRETORIA_PRESBITERIO') &&
    !roles.includes('ADMIN_LOCAL')
  );
}

export function sanitizePessoaForRole(
  pessoa: pessoaRepo.PessoaRow,
  req: Request
): pessoaRepo.PessoaRow {
  if (canViewPrivateNotes(req)) {
    return pessoa;
  }
  const { anotacoes_privadas: _omitted, ...safe } = pessoa;
  return safe;
}

export async function listPessoas(req: Request, query: ListPessoasQuery) {
  const result = await pessoaRepo.listPessoas({
    query,
    tenantIgrejaId: req.tenantIgrejaId ?? null,
    allowedCelulaIds: req.allowedCelulaIds ?? [],
    isLiderCelulaOnly: isLiderCelulaOnly(req),
  });

  return {
    data: result.data.map((p) => sanitizePessoaForRole(p, req)),
    meta: result.meta,
  };
}

export async function getPessoaById(req: Request, id: string) {
  const pessoa = await pessoaRepo.findPessoaById(id);
  if (!pessoa) {
    throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');
  }

  const roles = req.activeRoles ?? [];
  const isGlobal = roles.includes('ADMIN_GLOBAL') || roles.includes('DIRETORIA_PRESBITERIO');

  if (!isGlobal && pessoa.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a pessoa de outra igreja.', 'FORBIDDEN_TENANT');
  }

  if (roles.includes('MEMBRO') && !roles.includes('ADMIN_LOCAL') && !isGlobal && !roles.includes('LIDER_CELULA')) {
    if (pessoa.id !== req.user!.pessoa_id) {
      throw new AppError(403, 'Você só pode visualizar o seu próprio perfil.', 'FORBIDDEN');
    }
  }

  if (isLiderCelulaOnly(req)) {
    const inCelula = await pessoaRepo.isPessoaInCelulas(id, req.allowedCelulaIds ?? []);
    if (!inCelula && pessoa.id !== req.user!.pessoa_id) {
      throw new AppError(403, 'Pessoa não pertence às suas células.', 'FORBIDDEN_CELULA');
    }
  }

  const [vinculosFamiliares, transferencias] = await Promise.all([
    auxRepo.listVinculosFamiliares(id),
    auxRepo.listTransferenciasByPessoa(id),
  ]);

  return {
    ...sanitizePessoaForRole(pessoa, req),
    vinculos_familiares: vinculosFamiliares,
    transferencias,
  };
}

export async function createPessoa(req: Request, input: CreatePessoaInput) {
  const roles = req.activeRoles ?? [];
  const isGlobal = roles.includes('ADMIN_GLOBAL');
  const liderOnly = isLiderCelulaOnly(req);

  // 1. Validar Igreja obrigatória e bloqueio cross-tenant
  let targetIgrejaId: string | null | undefined;
  if (isGlobal) {
    targetIgrejaId = input.igreja_id ?? req.tenantIgrejaId;
    if (!targetIgrejaId) {
      throw new AppError(400, 'igrejaId é obrigatório para cadastrar pessoa.', 'VALIDATION_ERROR');
    }
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE id = $1 AND ativo = TRUE AND deleted_at IS NULL LIMIT 1`,
      [targetIgrejaId]
    );
    if (!igRes.rows[0]) {
      throw new AppError(400, 'Igreja informada não encontrada ou inativa.', 'VALIDATION_ERROR');
    }
  } else {
    if (req.requestedIgrejaId && req.requestedIgrejaId !== req.tenantIgrejaId) {
      throw new AppError(
        403,
        'Não é permitido cadastrar pessoa para outra igreja.',
        'CROSS_TENANT_FORBIDDEN'
      );
    }
    targetIgrejaId = req.tenantIgrejaId;
    if (!targetIgrejaId) {
      throw new AppError(400, 'igreja_id é obrigatório para cadastrar pessoa.', 'VALIDATION_ERROR');
    }
  }

  // 2. Validar Hierarquia RBAC antes de qualquer persistência
  const perfilAcessoEfetivo = input.perfilAcesso ?? (input.criar_usuario ? 'MEMBRO' : undefined);
  if (perfilAcessoEfetivo) {
    await assertCanAssignPerfilAcesso(req, perfilAcessoEfetivo, targetIgrejaId);
  }

  // 3. Validar Célula obrigatória ao criar Membro (celulaId ou semCelula: true)
  const exigeCelulaOuSemCelula =
    perfilAcessoEfetivo === 'MEMBRO' || input.categoriaPessoa === 'MEMBRO' || liderOnly;

  if (exigeCelulaOuSemCelula) {
    if (input.celula_id && input.sem_celula === true) {
      throw new AppError(
        400,
        'Não é permitido informar celulaId e semCelula=true simultaneamente.',
        'VALIDATION_ERROR'
      );
    }
    if (!input.celula_id && input.sem_celula !== true) {
      throw new AppError(
        400,
        'Informe uma célula/grupo ou selecione "Não possui célula/grupo".',
        'CELULA_REQUIRED'
      );
    }
  }

  if (input.celula_id) {
    const celRes = await pool.query<{ id: string; igreja_id: string }>(
      `SELECT id, igreja_id FROM celulas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [input.celula_id]
    );
    const celula = celRes.rows[0];
    if (!celula) {
      throw new AppError(400, 'Célula informada não encontrada.', 'VALIDATION_ERROR');
    }
    if (celula.igreja_id !== targetIgrejaId) {
      throw new AppError(
        403,
        'A célula informada pertence a outra igreja.',
        'CROSS_TENANT_FORBIDDEN'
      );
    }
  }

  if (input.cpf) {
    const existingCpf = await pessoaRepo.findPessoaByCpfGlobal(input.cpf);
    if (existingCpf) {
      throw new AppError(
        409,
        `CPF já cadastrado no presbitério (${existingCpf.igreja_nome}). Utilize o fluxo de transferência.`,
        'DUPLICATE_IDENTITY',
        { existingIgrejaNome: existingCpf.igreja_nome }
      );
    }
  }

  const created = await withTransaction(async (client) => {
    const pessoa = await pessoaRepo.createPessoaRecord(client, {
      ...input,
      igreja_id: targetIgrejaId,
      sem_celula: input.celula_id ? false : Boolean(input.sem_celula),
      status: liderOnly && !input.criar_usuario ? 'VISITANTE' : input.status,
      anotacoes_privadas: canViewPrivateNotes(req) ? input.anotacoes_privadas : null,
    });

    // Vincular categoriaPessoa obrigatória em pessoa_categoria_vinculos
    const catNome = CATEGORIA_PADRAO_NOME[input.categoriaPessoa];
    const catRes = await client.query<{ id: string }>(
      `SELECT id FROM pessoa_categorias
       WHERE escopo = 'PRESBITERIO' AND nome = $1 AND deleted_at IS NULL
       LIMIT 1`,
      [catNome]
    );
    const categoriaIds = Array.from(
      new Set([
        ...input.categoria_ids,
        ...(catRes.rows[0] ? [catRes.rows[0].id] : []),
      ])
    );
    if (categoriaIds.length > 0) {
      await auxRepo.syncPessoaCategorias(client, pessoa.id, categoriaIds);
    }
    if (input.cargo_ids.length > 0) {
      await auxRepo.syncPessoaCargos(client, pessoa.id, input.cargo_ids);
    }

    if (input.celula_id) {
      await client.query(
        `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
         VALUES ($1, $2, $3, $4::funcao_celula_enum, TRUE)
         ON CONFLICT DO NOTHING`,
        [targetIgrejaId, input.celula_id, pessoa.id, liderOnly && !input.criar_usuario ? 'VISITANTE' : 'MEMBRO']
      );
    }

    if (input.criar_usuario && input.email) {
      const rawPassword = input.senha_inicial ?? crypto.randomBytes(12).toString('base64url');
      const senhaHash = await bcrypt.hash(rawPassword, 10);
      const userRes = await client.query<{ id: string }>(
        `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
         VALUES ($1, $2, $3, TRUE, TRUE)
         RETURNING id`,
        [pessoa.id, input.email, senhaHash]
      );
      const newUserId = userRes.rows[0]!.id;
      const papelCodigo = perfilAcessoEfetivo ?? 'MEMBRO';

      if (papelCodigo === 'ADMIN_GLOBAL') {
        const presbRes = await client.query<{ presbiterio_id: string }>(
          `SELECT presbiterio_id FROM igrejas_locais WHERE id = $1 LIMIT 1`,
          [targetIgrejaId]
        );
        await client.query(
          `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, ativo)
           SELECT $1, id, $2, NULL, TRUE FROM papeis WHERE codigo = 'ADMIN_GLOBAL'`,
          [newUserId, presbRes.rows[0]?.presbiterio_id ?? req.presbiterioId ?? null]
        );
      } else if (papelCodigo === 'LIDER_CELULA') {
        await client.query(
          `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
           SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = 'LIDER_CELULA'`,
          [newUserId, targetIgrejaId, input.celula_id ?? null]
        );
      } else {
        await client.query(
          `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
           SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = $3`,
          [newUserId, targetIgrejaId, papelCodigo]
        );
      }
    }

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: targetIgrejaId,
        entidade: 'pessoas',
        entidade_id: pessoa.id,
        acao: 'CREATE',
        dados_novos: pessoa,
        ip_address: req.ip ?? null,
      },
      client
    );

    return pessoa;
  });

  return sanitizePessoaForRole(created, req);
}

export async function updatePessoa(req: Request, id: string, input: UpdatePessoaInput) {
  const before = await pessoaRepo.findPessoaById(id);
  if (!before) {
    throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');
  }

  const roles = req.activeRoles ?? [];
  const isGlobal = roles.includes('ADMIN_GLOBAL');
  const isAdminLocal = roles.includes('ADMIN_LOCAL');

  if (!isGlobal && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a pessoa de outra igreja.', 'FORBIDDEN_TENANT');
  }

  let payload: Record<string, unknown> = { ...input };
  if (!isGlobal && !isAdminLocal) {
    if (before.id !== req.user!.pessoa_id) {
      throw new AppError(403, 'Sem permissão para editar este perfil.', 'FORBIDDEN');
    }
    // MEMBRO altera apenas contato, endereço e foto
    payload = {
      foto_url: input.foto_url,
      email: input.email,
      telefone: input.telefone,
      telefone_2: input.telefone_2,
      endereco_logradouro: input.endereco_logradouro,
      endereco_numero: input.endereco_numero,
      endereco_bairro: input.endereco_bairro,
      endereco_cep: input.endereco_cep,
      endereco_cidade: input.endereco_cidade,
      endereco_estado: input.endereco_estado,
      anotacoes_publicas: input.anotacoes_publicas,
    };
  }

  if (payload.cpf && typeof payload.cpf === 'string') {
    const existingCpf = await pessoaRepo.findPessoaByCpfGlobal(payload.cpf, id);
    if (existingCpf) {
      throw new AppError(
        409,
        `CPF já cadastrado no presbitério (${existingCpf.igreja_nome}).`,
        'DUPLICATE_IDENTITY',
        { existingIgrejaNome: existingCpf.igreja_nome }
      );
    }
  }

  const updated = await withTransaction(async (client) => {
    const p = await pessoaRepo.updatePessoaRecord(client, id, payload);
    if (input.categoria_ids) {
      await auxRepo.syncPessoaCategorias(client, id, input.categoria_ids);
    }
    if (input.cargo_ids) {
      await auxRepo.syncPessoaCargos(client, id, input.cargo_ids);
    }
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: before.igreja_id,
        entidade: 'pessoas',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: before,
        dados_novos: p,
        ip_address: req.ip ?? null,
      },
      client
    );
    return p!;
  });

  return sanitizePessoaForRole(updated, req);
}

export async function arquivarPessoa(req: Request, id: string, arquivar: boolean) {
  const before = await pessoaRepo.findPessoaById(id);
  if (!before) {
    throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');
  }
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a pessoa de outra igreja.', 'FORBIDDEN_TENANT');
  }

  const updated = await withTransaction(async (client) => {
    const p = await pessoaRepo.archiveOrRestorePessoa(client, id, arquivar);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: before.igreja_id,
        entidade: 'pessoas',
        entidade_id: id,
        acao: arquivar ? 'ARCHIVE' : 'RESTORE',
        dados_anteriores: before,
        dados_novos: p,
        ip_address: req.ip ?? null,
      },
      client
    );
    return p!;
  });

  return sanitizePessoaForRole(updated, req);
}

export async function batchPessoas(req: Request, input: BatchPessoasInput) {
  let processados = 0;
  await withTransaction(async (client) => {
    for (const pessoaId of input.pessoa_ids) {
      const p = await pessoaRepo.findPessoaById(pessoaId);
      if (!p) continue;
      if (!req.activeRoles?.includes('ADMIN_GLOBAL') && p.igreja_id !== req.tenantIgrejaId) {
        continue;
      }
      if (input.acao === 'ARQUIVAR') {
        await pessoaRepo.archiveOrRestorePessoa(client, pessoaId, true);
      } else if (input.acao === 'ATRIBUIR_CATEGORIA' && input.referencia_id) {
        await client.query(
          `INSERT INTO pessoa_categoria_vinculos (pessoa_id, categoria_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [pessoaId, input.referencia_id]
        );
      } else if (input.acao === 'ATRIBUIR_CARGO' && input.referencia_id) {
        await client.query(
          `INSERT INTO pessoa_cargo_vinculos (pessoa_id, cargo_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [pessoaId, input.referencia_id]
        );
      }
      processados++;
    }
  });
  return { processados };
}

export async function exportarCsv(req: Request, query: ListPessoasQuery): Promise<string> {
  const result = await listPessoas(req, { ...query, page: 1, perPage: 1000 });
  const cols =
    query.colunas && query.colunas.length > 0
      ? query.colunas.filter((c) => c !== 'anotacoes_privadas' || canViewPrivateNotes(req))
      : ['nome_completo', 'email', 'telefone', 'status', 'genero', 'idade'];

  const header = cols.join(',');
  const lines = result.data.map((row) =>
    cols
      .map((col) => {
        const val = (row as unknown as Record<string, unknown>)[col];
        const str = val === null || val === undefined ? '' : String(val);
        return `"${str.replace(/"/g, '""')}"`;
      })
      .join(',')
  );

  return [header, ...lines].join('\n');
}
