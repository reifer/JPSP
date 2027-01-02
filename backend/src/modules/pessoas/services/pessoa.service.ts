import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { Request } from 'express';
import { PoolClient } from 'pg';
import { pool, withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { removeLocalUploadIfUnreferenced } from '../../uploads/uploads.routes';
import { syncPessoaSemCelula } from '../../grupos/repositories/celula-membro.repository';
import * as pessoaRepo from '../repositories/pessoa.repository';
import * as auxRepo from '../repositories/pessoa-aux.repository';
import {
  BatchPessoasInput,
  CreatePessoaInput,
  ListPessoasQuery,
  TransferirCelulaInput,
  UpdatePessoaInput,
} from '../schemas/pessoa.schemas';

function canViewPrivateNotes(req: Request): boolean {
  const roles = req.activeRoles ?? [];
  return roles.includes('ADMIN_GLOBAL') || roles.includes('ADMIN_LOCAL');
}

const CATEGORIA_PADRAO_NOME: Record<'PASTOR' | 'LIDER' | 'MEMBRO' | 'TESOUREIRO', string> = {
  PASTOR: 'Pastor',
  LIDER: 'Líder',
  MEMBRO: 'Membro',
  TESOUREIRO: 'Tesoureiro',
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
    !roles.includes('ADMIN_LOCAL')
  );
}

async function assertConjugeSameIgreja(
  conjugePessoaId: string,
  igrejaId: string,
  db: typeof pool | PoolClient = pool
): Promise<void> {
  const res = await db.query<{ id: string; igreja_id: string | null }>(
    `SELECT id, igreja_id FROM pessoas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [conjugePessoaId]
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(404, 'Pessoa informada como cônjuge não encontrada.', 'NOT_FOUND');
  }
  if (row.igreja_id !== igrejaId) {
    throw new AppError(403, 'Cônjuge informado pertence a outra igreja.', 'FORBIDDEN_TENANT');
  }
}

async function assertPessoaCategoriasScope(
  categoriaIds: string[],
  targetIgrejaId: string
): Promise<void> {
  const uniqueIds = Array.from(new Set(categoriaIds));
  if (uniqueIds.length === 0) return;

  const res = await pool.query<{ id: string; escopo: string; igreja_id: string | null }>(
    `SELECT id, escopo::text AS escopo, igreja_id
     FROM pessoa_categorias
     WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [uniqueIds]
  );
  if (res.rows.length !== uniqueIds.length) {
    throw new AppError(404, 'Uma ou mais categorias informadas não foram encontradas.', 'NOT_FOUND');
  }
  if (res.rows.some((r) => r.escopo === 'LOCAL' && r.igreja_id !== targetIgrejaId)) {
    throw new AppError(403, 'Categoria informada pertence a outra igreja.', 'FORBIDDEN_TENANT');
  }
}

async function assertPessoaCargosScope(
  cargoIds: string[],
  targetIgrejaId: string
): Promise<void> {
  const uniqueIds = Array.from(new Set(cargoIds));
  if (uniqueIds.length === 0) return;

  const res = await pool.query<{ id: string; escopo: string; igreja_id: string | null }>(
    `SELECT id, escopo::text AS escopo, igreja_id
     FROM pessoa_cargos
     WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [uniqueIds]
  );
  if (res.rows.length !== uniqueIds.length) {
    throw new AppError(404, 'Um ou mais cargos informados não foram encontrados.', 'NOT_FOUND');
  }
  if (res.rows.some((r) => r.escopo === 'LOCAL' && r.igreja_id !== targetIgrejaId)) {
    throw new AppError(403, 'Cargo informado pertence a outra igreja.', 'FORBIDDEN_TENANT');
  }
}

async function assertPessoaCamposAdicionaisScope(
  campoIds: string[],
  targetIgrejaId: string
): Promise<void> {
  const uniqueIds = Array.from(new Set(campoIds));
  if (uniqueIds.length === 0) return;

  const res = await pool.query<{ id: string; escopo: string; igreja_id: string | null }>(
    `SELECT id, escopo::text AS escopo, igreja_id
     FROM pessoa_campos_adicionais
     WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [uniqueIds]
  );
  if (res.rows.length !== uniqueIds.length) {
    throw new AppError(
      404,
      'Um ou mais campos adicionais informados não foram encontrados.',
      'NOT_FOUND'
    );
  }
  if (res.rows.some((r) => r.escopo === 'LOCAL' && r.igreja_id !== targetIgrejaId)) {
    throw new AppError(
      403,
      'Campo adicional informado pertence a outra igreja.',
      'FORBIDDEN_TENANT'
    );
  }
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

function generateSecureTemporaryPassword(length = 14): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)]!,
    lower[crypto.randomInt(lower.length)]!,
    digits[crypto.randomInt(digits.length)]!,
    symbols[crypto.randomInt(symbols.length)]!,
  ];

  for (let i = chars.length; i < length; i++) {
    chars.push(all[crypto.randomInt(all.length)]!);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i]!;
    chars[i] = chars[j]!;
    chars[j] = tmp;
  }

  return chars.join('');
}

async function provisionUserAccessForPessoa(
  client: PoolClient,
  params: {
    pessoaId: string;
    nomeCompleto: string;
    email: string;
    targetIgrejaId: string | null;
    presbiterioId: string | null;
    perfilAcesso: 'ADMIN_GLOBAL' | 'ADMIN_LOCAL' | 'LIDER_CELULA' | 'MEMBRO';
    celulaId?: string | null;
    senhaInicial?: string;
  }
): Promise<void> {
  const emailLogin = params.email.trim().toLowerCase();
  const dupEmail = await client.query<{ id: string }>(
    `SELECT id FROM usuarios WHERE LOWER(TRIM(email_login)) = $1 LIMIT 1`,
    [emailLogin]
  );
  if (dupEmail.rows[0]) {
    throw new AppError(409, 'E-mail já utilizado por outro usuário.', 'EMAIL_ALREADY_IN_USE');
  }

  const rawPassword = params.senhaInicial ?? crypto.randomBytes(24).toString('base64url');
  const senhaHash = await bcrypt.hash(rawPassword, 10);

  let newUserId: string;
  try {
    const userRes = await client.query<{ id: string }>(
      `INSERT INTO usuarios (
         pessoa_id,
         email_login,
         senha_hash,
         ativo,
         precisa_trocar_senha,
         primeiro_acesso_concluido,
         primeiro_acesso_concluido_em,
         primeiro_acesso_solicitado_em,
         senha_redefinida_em
       )
       VALUES ($1, $2, $3, TRUE, TRUE, FALSE, NULL, NULL, NULL)
       RETURNING id`,
      [params.pessoaId, emailLogin, senhaHash]
    );
    newUserId = userRes.rows[0]!.id;
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === '23505') {
      throw new AppError(409, 'E-mail já utilizado por outro usuário.', 'EMAIL_ALREADY_IN_USE');
    }
    throw err;
  }

  if (params.perfilAcesso === 'ADMIN_GLOBAL') {
    let presbId = params.presbiterioId;
    if (!presbId && params.targetIgrejaId) {
      const presbRes = await client.query<{ presbiterio_id: string }>(
        `SELECT presbiterio_id FROM igrejas_locais WHERE id = $1 LIMIT 1`,
        [params.targetIgrejaId]
      );
      presbId = presbRes.rows[0]?.presbiterio_id ?? null;
    }
    await client.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, ativo)
       SELECT $1, id, $2, NULL, TRUE FROM papeis WHERE codigo = 'ADMIN_GLOBAL'
       ON CONFLICT DO NOTHING`,
      [newUserId, presbId]
    );
  } else if (params.perfilAcesso === 'LIDER_CELULA') {
    await client.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
       SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = 'LIDER_CELULA'
       ON CONFLICT DO NOTHING`,
      [newUserId, params.targetIgrejaId, params.celulaId ?? null]
    );
  } else {
    await client.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = $3
       ON CONFLICT DO NOTHING`,
      [newUserId, params.targetIgrejaId, params.perfilAcesso]
    );
  }
}

export async function getPessoaById(req: Request, id: string) {
  const pessoa = await pessoaRepo.findPessoaById(id);
  if (!pessoa) {
    throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');
  }

  const roles = req.activeRoles ?? [];
  const isGlobal = roles.includes('ADMIN_GLOBAL');

  if (!isGlobal && pessoa.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a pessoa de outra igreja.', 'FORBIDDEN_TENANT');
  }

  const isSelf = pessoa.id === req.user!.pessoa_id;
  if (!isSelf && roles.includes('MEMBRO') && !roles.includes('ADMIN_LOCAL') && !isGlobal && !roles.includes('LIDER_CELULA')) {
    throw new AppError(403, 'Você só pode visualizar o seu próprio perfil.', 'FORBIDDEN');
  }

  if (!isSelf && isLiderCelulaOnly(req)) {
    const inCelula = await pessoaRepo.isPessoaInCelulas(id, req.allowedCelulaIds ?? []);
    if (!inCelula) {
      throw new AppError(403, 'Pessoa não pertence aos seus grupos.', 'FORBIDDEN_CELULA');
    }
  }

  const [
    vinculosFamiliares,
    transferencias,
    categorias,
    cargos,
    camposAdicionais,
    celulasAtivasRes,
    usuarioRes,
    celulasLideradasRes,
    possiveisDuplicatas,
  ] = await Promise.all([
    auxRepo.listVinculosFamiliares(id),
    auxRepo.listTransferenciasByPessoa(id),
    auxRepo.listCategoriasByPessoa(id),
    auxRepo.listCargosByPessoa(id),
    auxRepo.listValoresCamposAdicionaisByPessoa(id),
    pool.query<{ celula_id: string }>(
      `SELECT DISTINCT cm.celula_id
       FROM celula_membros cm
       INNER JOIN celulas c ON c.id = cm.celula_id
       WHERE cm.pessoa_id = $1 AND cm.ativo = TRUE AND c.deleted_at IS NULL`,
      [id]
    ),
    pool.query<{
      id: string;
      email_login: string;
      ativo: boolean;
      papel_codigo: string | null;
    }>(
      `SELECT u.id, u.email_login, u.ativo, pa.codigo AS papel_codigo
       FROM usuarios u
       LEFT JOIN usuario_papeis up ON up.usuario_id = u.id AND up.ativo = TRUE
       LEFT JOIN papeis pa ON pa.id = up.papel_id
       WHERE u.pessoa_id = $1
       ORDER BY
         CASE pa.codigo
           WHEN 'ADMIN_GLOBAL' THEN 1
           WHEN 'ADMIN_LOCAL' THEN 2
           WHEN 'LIDER_CELULA' THEN 3
           WHEN 'MEMBRO' THEN 4
           ELSE 5
         END ASC,
         up.id ASC
       LIMIT 1`,
      [id]
    ),
    pool.query<{ id: string; nome: string; funcao: string }>(
      `SELECT DISTINCT id, nome, funcao
       FROM (
         SELECT c.id, c.nome, cm.funcao::text AS funcao
         FROM celula_membros cm
         INNER JOIN celulas c ON c.id = cm.celula_id
         WHERE cm.pessoa_id = $1
           AND cm.ativo = TRUE
           AND cm.funcao IN ('LIDER', 'CO_LIDER')
           AND c.deleted_at IS NULL
         UNION
         SELECT c.id, c.nome, 'LIDER'::text AS funcao
         FROM usuario_papeis up
         INNER JOIN usuarios u ON u.id = up.usuario_id
         INNER JOIN papeis pa ON pa.id = up.papel_id
         INNER JOIN celulas c ON c.id = up.celula_id
         WHERE u.pessoa_id = $1
           AND up.ativo = TRUE
           AND pa.codigo = 'LIDER_CELULA'
           AND up.celula_id IS NOT NULL
           AND c.deleted_at IS NULL
       ) t
       ORDER BY nome ASC`,
      [id]
    ),
    pessoa.status === 'PENDENTE_REVISAO' && canViewPrivateNotes(req) && pessoa.igreja_id
      ? pessoaRepo.findPossiveisDuplicatas({
          igrejaId: pessoa.igreja_id,
          nomeCompleto: pessoa.nome_completo,
          email: pessoa.email,
          telefone: pessoa.telefone,
          excludePessoaId: pessoa.id,
          excludePendentes: true,
        })
      : Promise.resolve(null),
  ]);

  const usuarioRow = usuarioRes.rows[0] ?? null;
  const celulasById = new Map<string, { id: string; nome: string; funcao: string }>();
  for (const row of celulasLideradasRes.rows) {
    const existing = celulasById.get(row.id);
    if (!existing || (existing.funcao !== 'LIDER' && row.funcao === 'LIDER')) {
      celulasById.set(row.id, row);
    }
  }
  const celulasLideradas = Array.from(celulasById.values());

  return {
    ...sanitizePessoaForRole(pessoa, req),
    categorias,
    categoria_ids: categorias.map((c) => c.id),
    cargos,
    cargo_ids: cargos.map((c) => c.id),
    campos_adicionais: camposAdicionais,
    celula_ids: celulasAtivasRes.rows.map((r) => r.celula_id),
    celulas_lideradas: celulasLideradas,
    celulas_lideradas_ids: celulasLideradas.map((c) => c.id),
    possui_usuario: Boolean(usuarioRow),
    possuiUsuario: Boolean(usuarioRow),
    usuario_email: usuarioRow?.email_login ?? null,
    usuarioEmail: usuarioRow?.email_login ?? null,
    usuario_ativo: usuarioRow?.ativo ?? null,
    usuarioAtivo: usuarioRow?.ativo ?? null,
    perfil_acesso: usuarioRow?.papel_codigo ?? null,
    perfilAcesso: usuarioRow?.papel_codigo ?? null,
    vinculos_familiares: vinculosFamiliares,
    transferencias,
    ...(possiveisDuplicatas ? { possiveis_duplicatas: possiveisDuplicatas } : {}),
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
  if (liderOnly && input.cargo_ids.length > 0) {
    throw new AppError(403, 'Apenas administradores podem atribuir cargos.', 'FORBIDDEN_ROLE');
  }

  const perfilAcessoEfetivo = input.perfilAcesso ?? (input.criar_usuario ? 'MEMBRO' : undefined);
  if (perfilAcessoEfetivo) {
    await assertCanAssignPerfilAcesso(req, perfilAcessoEfetivo, targetIgrejaId);
  }

  // 3. Célula opcional no cadastro de Pessoa (apenas valida conflito se ambos forem enviados)
  if (input.celula_id && input.sem_celula === true) {
    throw new AppError(
      400,
      'Não é permitido informar celulaId e semCelula=true simultaneamente.',
      'VALIDATION_ERROR'
    );
  }

  const canManageLeadership = isGlobal || roles.includes('ADMIN_LOCAL');
  const requestedCelulasLideradasIds =
    canManageLeadership && input.celulas_lideradas_ids && input.celulas_lideradas_ids.length > 0
      ? Array.from(new Set(input.celulas_lideradas_ids))
      : [];

  if (requestedCelulasLideradasIds.length > 0) {
    const celLiderRes = await pool.query<{ id: string; igreja_id: string }>(
      `SELECT id, igreja_id FROM celulas WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
      [requestedCelulasLideradasIds]
    );
    if (celLiderRes.rows.length !== requestedCelulasLideradasIds.length) {
      throw new AppError(
        400,
        'Um ou mais grupos de liderança informados não foram encontrados.',
        'VALIDATION_ERROR'
      );
    }
    if (celLiderRes.rows.some((c) => c.igreja_id !== targetIgrejaId)) {
      throw new AppError(
        403,
        'Não é permitido vincular liderança a grupo de outra igreja.',
        'CROSS_TENANT_FORBIDDEN'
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
      throw new AppError(400, 'Grupo informado não encontrado.', 'VALIDATION_ERROR');
    }
    if (celula.igreja_id !== targetIgrejaId) {
      throw new AppError(
        403,
        'O grupo informado pertence a outra igreja.',
        'CROSS_TENANT_FORBIDDEN'
      );
    }
    if (liderOnly && !(req.allowedCelulaIds ?? []).includes(input.celula_id)) {
      throw new AppError(
        403,
        'Você só pode vincular pessoas a grupos sob sua liderança.',
        'FORBIDDEN_CELULA'
      );
    }
  }

  if (input.estado_civil === 'CASADO' && input.conjuge_pessoa_id) {
    await assertConjugeSameIgreja(input.conjuge_pessoa_id, targetIgrejaId);
  }
  await assertPessoaCategoriasScope(input.categoria_ids, targetIgrejaId);
  await assertPessoaCargosScope(input.cargo_ids, targetIgrejaId);
  if (input.campos_adicionais.length > 0) {
    await assertPessoaCamposAdicionaisScope(
      input.campos_adicionais.map((c) => c.campo_id),
      targetIgrejaId
    );
  }

  const created = await withTransaction(async (client) => {
    const normalizedEmail = input.email ? input.email.trim().toLowerCase() : null;
    const isCasado = input.estado_civil === 'CASADO';
    const isBatizado = input.batizado === true;
    const pessoa = await pessoaRepo.createPessoaRecord(client, {
      ...input,
      email: normalizedEmail,
      igreja_id: targetIgrejaId,
      nome_conjuge: isCasado ? (input.nome_conjuge ?? null) : null,
      conjuge_convertido: isCasado ? (input.conjuge_convertido ?? null) : null,
      conjuge_pessoa_id: isCasado ? (input.conjuge_pessoa_id ?? null) : null,
      data_batismo: isBatizado ? (input.data_batismo ?? null) : null,
      local_batismo: isBatizado ? (input.local_batismo ?? null) : null,
      sem_celula:
        input.celula_id || requestedCelulasLideradasIds.length > 0
          ? false
          : Boolean(input.sem_celula),
      status: liderOnly && !input.criar_usuario ? 'VISITANTE' : input.status,
      anotacoes_privadas: canViewPrivateNotes(req) ? input.anotacoes_privadas : null,
    });

    if (isCasado && input.conjuge_pessoa_id && targetIgrejaId) {
      await auxRepo.syncConjugeVinculoFamiliar(client, {
        igrejaId: targetIgrejaId,
        pessoaId: pessoa.id,
        conjugePessoaId: input.conjuge_pessoa_id,
      });
    }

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
    if (input.campos_adicionais.length > 0) {
      await auxRepo.syncPessoaCamposAdicionais(client, pessoa.id, input.campos_adicionais);
    }

    if (input.celula_id) {
      await client.query(
        `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
         VALUES ($1, $2, $3, $4::funcao_celula_enum, TRUE)
         ON CONFLICT DO NOTHING`,
        [targetIgrejaId, input.celula_id, pessoa.id, liderOnly && !input.criar_usuario ? 'VISITANTE' : 'MEMBRO']
      );
    }

    if (requestedCelulasLideradasIds.length > 0) {
      for (const cid of requestedCelulasLideradasIds) {
        const existingMember = await client.query<{ id: string }>(
          `SELECT id FROM celula_membros WHERE celula_id = $1 AND pessoa_id = $2 AND ativo = TRUE LIMIT 1`,
          [cid, pessoa.id]
        );
        if (existingMember.rows[0]) {
          await client.query(
            `UPDATE celula_membros SET funcao = 'LIDER' WHERE id = $1`,
            [existingMember.rows[0].id]
          );
        } else {
          await client.query(
            `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
             VALUES ($1, $2, $3, 'LIDER', TRUE)
             ON CONFLICT DO NOTHING`,
            [targetIgrejaId, cid, pessoa.id]
          );
        }
      }
    }

    if (input.criar_usuario && normalizedEmail) {
      await provisionUserAccessForPessoa(client, {
        pessoaId: pessoa.id,
        nomeCompleto: pessoa.nome_completo,
        email: normalizedEmail,
        targetIgrejaId,
        presbiterioId: req.presbiterioId ?? null,
        perfilAcesso: perfilAcessoEfetivo ?? 'MEMBRO',
        celulaId: input.celula_id ?? requestedCelulasLideradasIds[0] ?? null,
        senhaInicial: input.senha_inicial,
      });

      if (requestedCelulasLideradasIds.length > 0) {
        const createdUserRes = await client.query<{ id: string }>(
          `SELECT id FROM usuarios WHERE pessoa_id = $1 LIMIT 1`,
          [pessoa.id]
        );
        const createdUserId = createdUserRes.rows[0]?.id;
        if (createdUserId) {
          for (const cid of requestedCelulasLideradasIds) {
            await client.query(
              `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo, atribuido_por_usuario_id)
               SELECT $1, id, $2, $3, TRUE, $4 FROM papeis WHERE codigo = 'LIDER_CELULA'
               ON CONFLICT DO NOTHING`,
              [createdUserId, targetIgrejaId, cid, req.user!.id]
            );
          }
        }
      }
    }

    if (input.categoriaPessoa === 'TESOUREIRO' && targetIgrejaId) {
      await client.query(
        `INSERT INTO igreja_designacoes (igreja_id, pessoa_id, tipo_designacao, ativo, atribuido_por_usuario_id)
         VALUES ($1, $2, 'FINANCEIRO', TRUE, $3)
         ON CONFLICT DO NOTHING`,
        [targetIgrejaId, pessoa.id, req.user!.id]
      );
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

  const isSelf = before.id === req.user!.pessoa_id;
  const currentEmail = before.email ? before.email.trim().toLowerCase() : null;
  const nextEmail =
    input.email !== undefined
      ? input.email
        ? input.email.trim().toLowerCase()
        : null
      : currentEmail;
  const emailChanged = input.email !== undefined && nextEmail !== currentEmail;

  const currentCpf = before.cpf ? before.cpf.replace(/\D/g, '') : null;
  const nextCpf =
    input.cpf !== undefined ? (input.cpf ? input.cpf.replace(/\D/g, '') : null) : currentCpf;
  const cpfChanged = input.cpf !== undefined && nextCpf !== currentCpf;

  let payload: Record<string, unknown> = { ...input };
  if (!isGlobal && !isAdminLocal) {
    if (input.cargo_ids !== undefined) {
      throw new AppError(
        403,
        'Apenas administradores podem atribuir ou alterar cargos.',
        'FORBIDDEN_ROLE'
      );
    }

    if (isSelf) {
      if (
        input.celula_id !== undefined ||
        input.sem_celula !== undefined ||
        input.celulas_lideradas_ids !== undefined
      ) {
        throw new AppError(
          403,
          'Não é permitido alterar o próprio grupo na autoedição.',
          'FORBIDDEN'
        );
      }
      if (input.perfilAcesso !== undefined || input.criar_usuario === true) {
        throw new AppError(
          403,
          'Não é permitido alterar o próprio papel ou acesso na autoedição.',
          'FORBIDDEN_ROLE'
        );
      }
      if (emailChanged || cpfChanged) {
        if (!input.senha_atual) {
          throw new AppError(
            403,
            'Confirmação de senha atual obrigatória para alterar e-mail ou CPF.',
            'FORBIDDEN_ROLE'
          );
        }
        const userAuthRes = await pool.query<{ senha_hash: string }>(
          `SELECT senha_hash FROM usuarios WHERE id = $1 LIMIT 1`,
          [req.user!.id]
        );
        const userAuth = userAuthRes.rows[0];
        const validPassword = userAuth
          ? await bcrypt.compare(input.senha_atual, userAuth.senha_hash)
          : false;
        if (!validPassword) {
          throw new AppError(
            403,
            'Senha atual inválida para alterar e-mail ou CPF.',
            'FORBIDDEN_ROLE'
          );
        }
      }
    } else if (isLiderCelulaOnly(req)) {
      const inCelula = await pessoaRepo.isPessoaInCelulas(id, req.allowedCelulaIds ?? []);
      if (!inCelula) {
        throw new AppError(
          403,
          'Sem permissão para editar pessoa fora dos seus grupos.',
          'FORBIDDEN_CELULA'
        );
      }
      const targetAdminRes = await pool.query(
        `SELECT 1
         FROM usuarios u
         INNER JOIN usuario_papeis up ON up.usuario_id = u.id AND up.ativo = TRUE
         INNER JOIN papeis p ON p.id = up.papel_id
         WHERE u.pessoa_id = $1 AND p.codigo IN ('ADMIN_GLOBAL', 'ADMIN_LOCAL')
         LIMIT 1`,
        [id]
      );
      if ((targetAdminRes.rowCount ?? 0) > 0) {
        throw new AppError(
          403,
          'Líder de grupo não possui permissão para editar cadastro de administradores.',
          'FORBIDDEN_ROLE'
        );
      }
      if (emailChanged) {
        throw new AppError(
          403,
          'Apenas administradores podem alterar o e-mail de terceiros.',
          'FORBIDDEN_ROLE'
        );
      }
      if (cpfChanged) {
        throw new AppError(
          403,
          'Apenas administradores podem alterar o CPF de terceiros.',
          'FORBIDDEN_ROLE'
        );
      }
    } else {
      throw new AppError(403, 'Sem permissão para editar este perfil.', 'FORBIDDEN');
    }

    // Edição segura (autoedição ou líder editando membro da célula): bloqueia grupo e campos administrativos
    payload = {
      foto_url: input.foto_url,
      nome_completo: input.nome_completo,
      nome_social: input.nome_social,
      ...(isSelf ? { cpf: input.cpf, email: input.email } : {}),
      documento_2: input.documento_2,
      telefone: input.telefone,
      telefone_2: input.telefone_2,
      data_nascimento: input.data_nascimento,
      genero: input.genero,
      escolaridade: input.escolaridade,
      estado_civil: input.estado_civil,
      nome_conjuge: input.nome_conjuge,
      conjuge_convertido: input.conjuge_convertido,
      conjuge_pessoa_id: input.conjuge_pessoa_id,
      data_conversao: input.data_conversao,
      batizado: input.batizado,
      data_batismo: input.data_batismo,
      local_batismo: input.local_batismo,
      endereco_logradouro: input.endereco_logradouro,
      endereco_numero: input.endereco_numero,
      endereco_bairro: input.endereco_bairro,
      endereco_cep: input.endereco_cep,
      endereco_cidade: input.endereco_cidade,
      endereco_estado: input.endereco_estado,
      endereco_pais: input.endereco_pais,
      anotacoes_publicas: input.anotacoes_publicas,
    };
  }

  const effectiveEstadoCivil =
    (typeof payload.estado_civil === 'string' ? payload.estado_civil : before.estado_civil);
  if (effectiveEstadoCivil !== 'CASADO') {
    payload.nome_conjuge = null;
    payload.conjuge_convertido = null;
    payload.conjuge_pessoa_id = null;
  } else if (typeof payload.conjuge_pessoa_id === 'string' && before.igreja_id) {
    await assertConjugeSameIgreja(payload.conjuge_pessoa_id, before.igreja_id);
  }

  if ((isGlobal || isAdminLocal) && before.igreja_id) {
    if (input.categoria_ids !== undefined) {
      await assertPessoaCategoriasScope(input.categoria_ids, before.igreja_id);
    }
    if (input.cargo_ids !== undefined) {
      await assertPessoaCargosScope(input.cargo_ids, before.igreja_id);
    }
  }
  if (input.campos_adicionais !== undefined && before.igreja_id) {
    await assertPessoaCamposAdicionaisScope(
      input.campos_adicionais.map((c) => c.campo_id),
      before.igreja_id
    );
  }

  const effectiveBatizado =
    payload.batizado !== undefined ? Boolean(payload.batizado) : Boolean(before.batizado);
  if (!effectiveBatizado) {
    payload.data_batismo = null;
    payload.local_batismo = null;
  } else {
    const effectiveConversao =
      payload.data_conversao !== undefined ? payload.data_conversao : before.data_conversao;
    const effectiveBatismo =
      payload.data_batismo !== undefined ? payload.data_batismo : before.data_batismo;
    if (
      effectiveConversao &&
      effectiveBatismo &&
      new Date(effectiveBatismo as string | Date) < new Date(effectiveConversao as string | Date)
    ) {
      throw new AppError(
        400,
        'Data do batismo não pode ser anterior à data de conversão.',
        'VALIDATION_ERROR'
      );
    }
  }

  let grantAccessEmail: string | null = null;
  let grantAccessPerfil: 'ADMIN_GLOBAL' | 'ADMIN_LOCAL' | 'LIDER_CELULA' | 'MEMBRO' | null = null;
  if ((isGlobal || isAdminLocal) && input.criar_usuario === true) {
    const existingUser = await pool.query<{ id: string }>(
      `SELECT id FROM usuarios WHERE pessoa_id = $1 LIMIT 1`,
      [id]
    );
    if (existingUser.rows[0]) {
      throw new AppError(409, 'Esta pessoa já possui acesso ao sistema.', 'USER_ALREADY_EXISTS');
    }
    const rawEmail = (typeof payload.email === 'string' ? payload.email : before.email) ?? null;
    if (!rawEmail || !rawEmail.trim()) {
      throw new AppError(
        400,
        'E-mail é obrigatório para conceder acesso ao sistema.',
        'VALIDATION_ERROR'
      );
    }
    grantAccessEmail = rawEmail.trim().toLowerCase();
    grantAccessPerfil = input.perfilAcesso ?? 'MEMBRO';
    await assertCanAssignPerfilAcesso(req, grantAccessPerfil, before.igreja_id);
  }

  if (typeof payload.email === 'string') {
    payload.email = payload.email.trim().toLowerCase();
  }

  const targetCelulaIds =
    (isGlobal || isAdminLocal) && input.celulas_lideradas_ids !== undefined
      ? Array.from(new Set(input.celulas_lideradas_ids))
      : null;

  if (
    (isGlobal || isAdminLocal) &&
    input.perfilAcesso === 'LIDER_CELULA' &&
    targetCelulaIds !== null &&
    targetCelulaIds.length === 0
  ) {
    throw new AppError(
      400,
      'Selecione ao menos um grupo para vincular à liderança.',
      'VALIDATION_ERROR'
    );
  }

  if (targetCelulaIds && targetCelulaIds.length > 0) {
    const celRes = await pool.query<{ id: string; igreja_id: string }>(
      `SELECT id, igreja_id FROM celulas WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
      [targetCelulaIds]
    );
    if (celRes.rows.length !== targetCelulaIds.length) {
      throw new AppError(400, 'Um ou mais grupos informados não foram encontrados.', 'VALIDATION_ERROR');
    }
    const crossTenant = celRes.rows.some((c) => c.igreja_id !== before.igreja_id);
    if (crossTenant) {
      throw new AppError(
        403,
        'Não é permitido vincular liderança a grupo de outra igreja.',
        'CROSS_TENANT_FORBIDDEN'
      );
    }
  }

  if ((isGlobal || isAdminLocal) && input.perfilAcesso && !input.criar_usuario) {
    await assertCanAssignPerfilAcesso(req, input.perfilAcesso, before.igreja_id);
  }

  if (isAdminLocal && !isGlobal && (input.perfilAcesso !== undefined || targetCelulaIds !== null)) {
    const targetGlobalRes = await pool.query(
      `SELECT 1
       FROM usuarios u
       INNER JOIN usuario_papeis up ON up.usuario_id = u.id AND up.ativo = TRUE
       INNER JOIN papeis p ON p.id = up.papel_id
       WHERE u.pessoa_id = $1 AND p.codigo = 'ADMIN_GLOBAL'
       LIMIT 1`,
      [id]
    );
    if ((targetGlobalRes.rowCount ?? 0) > 0) {
      throw new AppError(
        403,
        'Seu perfil atual não possui permissão para alterar papéis de um Administrador Global.',
        'RBAC_HIERARCHY_VIOLATION'
      );
    }
  }

  const updated = await withTransaction(async (client) => {
    const p = await pessoaRepo.updatePessoaRecord(client, id, payload);

    if ((isGlobal || isAdminLocal) && input.categoriaPessoa === 'TESOUREIRO' && before.igreja_id) {
      await client.query(
        `INSERT INTO igreja_designacoes (igreja_id, pessoa_id, tipo_designacao, ativo, atribuido_por_usuario_id)
         VALUES ($1, $2, 'FINANCEIRO', TRUE, $3)
         ON CONFLICT DO NOTHING`,
        [before.igreja_id, id, req.user!.id]
      );
    }
    if (grantAccessEmail && grantAccessPerfil && p) {
      await provisionUserAccessForPessoa(client, {
        pessoaId: id,
        nomeCompleto: p.nome_completo,
        email: grantAccessEmail,
        targetIgrejaId: p.igreja_id,
        presbiterioId: req.presbiterioId ?? null,
        perfilAcesso: grantAccessPerfil,
        celulaId: input.celula_id ?? targetCelulaIds?.[0] ?? null,
        senhaInicial: input.senha_inicial,
      });
    }
    if ((isGlobal || isAdminLocal) && input.categoria_ids !== undefined) {
      await auxRepo.syncPessoaCategorias(client, id, input.categoria_ids);
    }
    if ((isGlobal || isAdminLocal) && input.cargo_ids !== undefined) {
      await auxRepo.syncPessoaCargos(client, id, input.cargo_ids);
    }
    if (input.campos_adicionais !== undefined) {
      await auxRepo.syncPessoaCamposAdicionais(client, id, input.campos_adicionais);
    }
    if (input.estado_civil !== undefined || input.conjuge_pessoa_id !== undefined) {
      await auxRepo.syncConjugeVinculoFamiliar(client, {
        igrejaId: p?.igreja_id ?? before.igreja_id,
        pessoaId: id,
        conjugePessoaId:
          effectiveEstadoCivil === 'CASADO' ? (p?.conjuge_pessoa_id ?? null) : null,
      });
    }

    let rbacUsuarioId: string | null = null;
    let rbacChanged = false;

    if ((isGlobal || isAdminLocal) && targetCelulaIds !== null) {
      await client.query(
        `UPDATE celula_membros
         SET ativo = FALSE, data_saida = CURRENT_DATE
         WHERE pessoa_id = $1
           AND ativo = TRUE
           AND funcao IN ('LIDER', 'CO_LIDER')
           AND NOT (celula_id = ANY($2::uuid[]))`,
        [id, targetCelulaIds]
      );

      for (const cid of targetCelulaIds) {
        const existingMember = await client.query<{ id: string }>(
          `SELECT id FROM celula_membros WHERE celula_id = $1 AND pessoa_id = $2 AND ativo = TRUE LIMIT 1`,
          [cid, id]
        );
        if (existingMember.rows[0]) {
          await client.query(
            `UPDATE celula_membros SET funcao = 'LIDER' WHERE id = $1`,
            [existingMember.rows[0].id]
          );
        } else if (before.igreja_id) {
          await client.query(
            `INSERT INTO celula_membros (celula_id, pessoa_id, igreja_id, funcao, ativo)
             VALUES ($1, $2, $3, 'LIDER', TRUE)`,
            [cid, id, before.igreja_id]
          );
        }
      }

      if (targetCelulaIds.length > 0 && before.igreja_id) {
        const catLiderRes = await client.query<{ id: string }>(
          `SELECT id FROM pessoa_categorias
           WHERE nome = 'Líder' AND deleted_at IS NULL
             AND (escopo = 'PRESBITERIO' OR igreja_id = $1)
           LIMIT 1`,
          [before.igreja_id]
        );
        if (catLiderRes.rows[0]) {
          await client.query(
            `INSERT INTO pessoa_categoria_vinculos (pessoa_id, categoria_id)
             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [id, catLiderRes.rows[0].id]
          );
        }
      }

      const userRow = await client.query<{ id: string }>(
        `SELECT id FROM usuarios WHERE pessoa_id = $1 LIMIT 1`,
        [id]
      );
      const usuarioId = userRow.rows[0]?.id ?? null;
      if (usuarioId && before.igreja_id) {
        rbacUsuarioId = usuarioId;
        const deactLiderRes = await client.query(
          `UPDATE usuario_papeis
           SET ativo = FALSE
           WHERE usuario_id = $1
             AND ativo = TRUE
             AND papel_id = (SELECT id FROM papeis WHERE codigo = 'LIDER_CELULA')
             AND (celula_id IS NULL OR NOT (celula_id = ANY($2::uuid[])))`,
          [usuarioId, targetCelulaIds]
        );
        if ((deactLiderRes.rowCount ?? 0) > 0) {
          rbacChanged = true;
        }

        for (const cid of targetCelulaIds) {
          const existsRole = await client.query<{ id: string }>(
            `SELECT id FROM usuario_papeis
             WHERE usuario_id = $1
               AND papel_id = (SELECT id FROM papeis WHERE codigo = 'LIDER_CELULA')
               AND celula_id = $2
               AND ativo = TRUE
             LIMIT 1`,
            [usuarioId, cid]
          );
          if (!existsRole.rows[0]) {
            await client.query(
              `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo, atribuido_por_usuario_id)
               SELECT $1, id, $2, $3, TRUE, $4 FROM papeis WHERE codigo = 'LIDER_CELULA'
               ON CONFLICT DO NOTHING`,
              [usuarioId, before.igreja_id, cid, req.user!.id]
            );
            rbacChanged = true;
          }
        }

        if (targetCelulaIds.length === 0) {
          const remainingRoles = await client.query<{ id: string }>(
            `SELECT id FROM usuario_papeis WHERE usuario_id = $1 AND ativo = TRUE LIMIT 1`,
            [usuarioId]
          );
          if (!remainingRoles.rows[0]) {
            await client.query(
              `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo, atribuido_por_usuario_id)
               SELECT $1, id, $2, TRUE, $3 FROM papeis WHERE codigo = 'MEMBRO'
               ON CONFLICT DO NOTHING`,
              [usuarioId, before.igreja_id, req.user!.id]
            );
            rbacChanged = true;
          }
        }
      }
    }

    if ((isGlobal || isAdminLocal) && input.perfilAcesso && !input.criar_usuario) {
      const userRow = await client.query<{ id: string }>(
        `SELECT id FROM usuarios WHERE pessoa_id = $1 LIMIT 1`,
        [id]
      );
      const usuarioId = userRow.rows[0]?.id ?? null;
      if (usuarioId) {
        rbacUsuarioId = usuarioId;

        if (isGlobal && input.perfilAcesso !== 'ADMIN_GLOBAL') {
          const hasGlobal = await client.query<{ id: string }>(
            `SELECT id FROM usuario_papeis
             WHERE usuario_id = $1
               AND papel_id = (SELECT id FROM papeis WHERE codigo = 'ADMIN_GLOBAL')
               AND ativo = TRUE
             LIMIT 1`,
            [usuarioId]
          );
          if (hasGlobal.rows[0]) {
            const isLastGlobal = await pessoaRepo.isLastActiveAdminGlobal(client, id);
            if (isLastGlobal) {
              throw new AppError(
                400,
                'Não é permitido remover o papel do último Administrador Global ativo.',
                'LAST_GLOBAL_ADMIN'
              );
            }
            const deactGlobal = await client.query(
              `UPDATE usuario_papeis
               SET ativo = FALSE
               WHERE usuario_id = $1
                 AND papel_id = (SELECT id FROM papeis WHERE codigo = 'ADMIN_GLOBAL')
                 AND ativo = TRUE`,
              [usuarioId]
            );
            if ((deactGlobal.rowCount ?? 0) > 0) {
              rbacChanged = true;
            }
          }
        }

        if (input.perfilAcesso === 'ADMIN_GLOBAL') {
          let presbId = req.presbiterioId ?? null;
          if (!presbId && before.igreja_id) {
            const presbRes = await client.query<{ presbiterio_id: string }>(
              `SELECT presbiterio_id FROM igrejas_locais WHERE id = $1 LIMIT 1`,
              [before.igreja_id]
            );
            presbId = presbRes.rows[0]?.presbiterio_id ?? null;
          }
          if (!presbId) {
            const presbFallback = await client.query<{ id: string }>(
              `SELECT id FROM presbiterios LIMIT 1`
            );
            presbId = presbFallback.rows[0]?.id ?? null;
          }

          if (before.igreja_id) {
            const deactLocal = await client.query(
              `UPDATE usuario_papeis
               SET ativo = FALSE
               WHERE usuario_id = $1
                 AND igreja_id = $2
                 AND ativo = TRUE
                 AND papel_id IN (SELECT id FROM papeis WHERE codigo IN ('ADMIN_LOCAL', 'LIDER_CELULA', 'MEMBRO'))`,
              [usuarioId, before.igreja_id]
            );
            if ((deactLocal.rowCount ?? 0) > 0) {
              rbacChanged = true;
            }
            if (targetCelulaIds === null) {
              await client.query(
                `UPDATE celula_membros
                 SET funcao = 'MEMBRO'
                 WHERE pessoa_id = $1 AND igreja_id = $2 AND ativo = TRUE AND funcao IN ('LIDER', 'CO_LIDER')`,
                [id, before.igreja_id]
              );
            }
          }

          const hasRole = await client.query<{ id: string }>(
            `SELECT id FROM usuario_papeis
             WHERE usuario_id = $1
               AND papel_id = (SELECT id FROM papeis WHERE codigo = 'ADMIN_GLOBAL')
               AND ativo = TRUE
             LIMIT 1`,
            [usuarioId]
          );
          if (!hasRole.rows[0]) {
            await client.query(
              `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, ativo, atribuido_por_usuario_id)
               SELECT $1, id, $2, NULL, TRUE, $3 FROM papeis WHERE codigo = 'ADMIN_GLOBAL'
               ON CONFLICT DO NOTHING`,
              [usuarioId, presbId, req.user!.id]
            );
            rbacChanged = true;
          }
        } else if (before.igreja_id) {
          if (input.perfilAcesso === 'ADMIN_LOCAL') {
            const codesToDeactivate =
              targetCelulaIds === null ? ['MEMBRO', 'LIDER_CELULA'] : ['MEMBRO'];
            const deactRes = await client.query(
              `UPDATE usuario_papeis
               SET ativo = FALSE
               WHERE usuario_id = $1
                 AND igreja_id = $2
                 AND ativo = TRUE
                 AND papel_id IN (SELECT id FROM papeis WHERE codigo = ANY($3::text[]))`,
              [usuarioId, before.igreja_id, codesToDeactivate]
            );
            if ((deactRes.rowCount ?? 0) > 0) {
              rbacChanged = true;
            }
            if (targetCelulaIds === null) {
              await client.query(
                `UPDATE celula_membros
                 SET funcao = 'MEMBRO'
                 WHERE pessoa_id = $1 AND igreja_id = $2 AND ativo = TRUE AND funcao IN ('LIDER', 'CO_LIDER')`,
                [id, before.igreja_id]
              );
            }

            const hasRole = await client.query<{ id: string }>(
              `SELECT id FROM usuario_papeis
               WHERE usuario_id = $1
                 AND igreja_id = $2
                 AND papel_id = (SELECT id FROM papeis WHERE codigo = 'ADMIN_LOCAL')
                 AND ativo = TRUE
               LIMIT 1`,
              [usuarioId, before.igreja_id]
            );
            if (!hasRole.rows[0]) {
              await client.query(
                `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, ativo, atribuido_por_usuario_id)
                 SELECT $1, id, NULL, $2, TRUE, $3 FROM papeis WHERE codigo = 'ADMIN_LOCAL'
                 ON CONFLICT DO NOTHING`,
                [usuarioId, before.igreja_id, req.user!.id]
              );
              rbacChanged = true;
            }
          } else if (input.perfilAcesso === 'LIDER_CELULA') {
            const deactRes = await client.query(
              `UPDATE usuario_papeis
               SET ativo = FALSE
               WHERE usuario_id = $1
                 AND igreja_id = $2
                 AND ativo = TRUE
                 AND papel_id IN (SELECT id FROM papeis WHERE codigo IN ('ADMIN_LOCAL', 'MEMBRO'))`,
              [usuarioId, before.igreja_id]
            );
            if ((deactRes.rowCount ?? 0) > 0) {
              rbacChanged = true;
            }

            if (targetCelulaIds === null) {
              const ledCelulasRes = await client.query<{ celula_id: string }>(
                `SELECT DISTINCT celula_id
                 FROM celula_membros
                 WHERE pessoa_id = $1 AND igreja_id = $2 AND ativo = TRUE AND funcao IN ('LIDER', 'CO_LIDER')`,
                [id, before.igreja_id]
              );
              const fallbackCelulaIds =
                ledCelulasRes.rows.length > 0
                  ? ledCelulasRes.rows.map((r) => r.celula_id)
                  : input.celula_id
                  ? [input.celula_id]
                  : [];

              if (fallbackCelulaIds.length > 0) {
                for (const cid of fallbackCelulaIds) {
                  const existsRole = await client.query<{ id: string }>(
                    `SELECT id FROM usuario_papeis
                     WHERE usuario_id = $1
                       AND igreja_id = $2
                       AND papel_id = (SELECT id FROM papeis WHERE codigo = 'LIDER_CELULA')
                       AND celula_id = $3
                       AND ativo = TRUE
                     LIMIT 1`,
                    [usuarioId, before.igreja_id, cid]
                  );
                  if (!existsRole.rows[0]) {
                    await client.query(
                      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo, atribuido_por_usuario_id)
                       SELECT $1, id, $2, $3, TRUE, $4 FROM papeis WHERE codigo = 'LIDER_CELULA'
                       ON CONFLICT DO NOTHING`,
                      [usuarioId, before.igreja_id, cid, req.user!.id]
                    );
                    rbacChanged = true;
                  }
                }
              } else {
                const existsAnyLider = await client.query<{ id: string }>(
                  `SELECT id FROM usuario_papeis
                   WHERE usuario_id = $1
                     AND igreja_id = $2
                     AND papel_id = (SELECT id FROM papeis WHERE codigo = 'LIDER_CELULA')
                     AND ativo = TRUE
                   LIMIT 1`,
                  [usuarioId, before.igreja_id]
                );
                if (!existsAnyLider.rows[0]) {
                  await client.query(
                    `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo, atribuido_por_usuario_id)
                     SELECT $1, id, $2, NULL, TRUE, $3 FROM papeis WHERE codigo = 'LIDER_CELULA'
                     ON CONFLICT DO NOTHING`,
                    [usuarioId, before.igreja_id, req.user!.id]
                  );
                  rbacChanged = true;
                }
              }
            }
          } else if (input.perfilAcesso === 'MEMBRO') {
            const deactRes = await client.query(
              `UPDATE usuario_papeis
               SET ativo = FALSE
               WHERE usuario_id = $1
                 AND igreja_id = $2
                 AND ativo = TRUE
                 AND papel_id IN (SELECT id FROM papeis WHERE codigo IN ('ADMIN_LOCAL', 'LIDER_CELULA'))`,
              [usuarioId, before.igreja_id]
            );
            if ((deactRes.rowCount ?? 0) > 0) {
              rbacChanged = true;
            }
            if (targetCelulaIds === null || targetCelulaIds.length === 0) {
              await client.query(
                `UPDATE celula_membros
                 SET funcao = 'MEMBRO'
                 WHERE pessoa_id = $1 AND igreja_id = $2 AND ativo = TRUE AND funcao IN ('LIDER', 'CO_LIDER')`,
                [id, before.igreja_id]
              );
            }

            const hasRole = await client.query<{ id: string }>(
              `SELECT id FROM usuario_papeis
               WHERE usuario_id = $1
                 AND igreja_id = $2
                 AND papel_id = (SELECT id FROM papeis WHERE codigo = 'MEMBRO')
                 AND ativo = TRUE
               LIMIT 1`,
              [usuarioId, before.igreja_id]
            );
            if (!hasRole.rows[0]) {
              await client.query(
                `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, ativo, atribuido_por_usuario_id)
                 SELECT $1, id, NULL, $2, TRUE, $3 FROM papeis WHERE codigo = 'MEMBRO'
                 ON CONFLICT DO NOTHING`,
                [usuarioId, before.igreja_id, req.user!.id]
              );
              rbacChanged = true;
            }
          }
        }
      }
    }

    if (targetCelulaIds !== null || payload.sem_celula !== undefined) {
      await syncPessoaSemCelula(client, id);
    }

    if (rbacChanged && rbacUsuarioId) {
      await client.query(
        `UPDATE usuarios
         SET versao_token = versao_token + 1,
             updated_at = NOW()
         WHERE id = $1`,
        [rbacUsuarioId]
      );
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

  if (before.foto_url && before.foto_url !== updated.foto_url) {
    void removeLocalUploadIfUnreferenced(before.foto_url).catch(() => undefined);
  }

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

  if (before.foto_url && before.foto_url !== updated.foto_url) {
    void removeLocalUploadIfUnreferenced(before.foto_url).catch(() => undefined);
  }

  return sanitizePessoaForRole(updated, req);
}

export async function updateStatusPessoa(req: Request, id: string, status: 'ATIVO' | 'INATIVO') {
  const before = await pessoaRepo.findPessoaById(id);
  if (!before) {
    throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');
  }
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a pessoa de outra igreja.', 'FORBIDDEN_TENANT');
  }

  const arquivar = status === 'INATIVO';
  const updated = await withTransaction(async (client) => {
    const p = await pessoaRepo.archiveOrRestorePessoa(
      client,
      id,
      arquivar,
      arquivar ? undefined : 'ATIVO'
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: before.igreja_id,
        entidade: 'pessoas',
        entidade_id: id,
        acao: arquivar ? 'DEACTIVATE' : 'REACTIVATE',
        dados_anteriores: before,
        dados_novos: p,
        ip_address: req.ip ?? null,
      },
      client
    );
    return p!;
  });

  if (before.foto_url && before.foto_url !== updated.foto_url) {
    void removeLocalUploadIfUnreferenced(before.foto_url).catch(() => undefined);
  }

  return sanitizePessoaForRole(updated, req);
}

export async function hardDeletePessoa(req: Request, id: string) {
  const before = await pessoaRepo.findPessoaById(id);
  if (!before) {
    throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');
  }
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a pessoa de outra igreja.', 'FORBIDDEN_TENANT');
  }
  if (req.user?.pessoa_id === id) {
    throw new AppError(400, 'Não é permitido excluir o seu próprio cadastro.', 'SELF_DELETE_FORBIDDEN');
  }

  await withTransaction(async (client) => {
    const isLast = await pessoaRepo.isLastActiveAdminGlobal(client, id);
    if (isLast) {
      throw new AppError(
        400,
        'Não é possível excluir o último ADMIN_GLOBAL ativo do sistema.',
        'LAST_ADMIN_GLOBAL_FORBIDDEN'
      );
    }

    const vinculos = await pessoaRepo.findPessoaOperationalHistory(client, id);
    if (vinculos.length > 0) {
      throw new AppError(
        409,
        'Não é permitido excluir definitivamente uma pessoa que possui histórico operacional. Utilize o arquivamento do cadastro.',
        'PERSON_HAS_OPERATIONAL_HISTORY',
        { vinculos_historicos: vinculos }
      );
    }

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: before.igreja_id,
        entidade: 'pessoas',
        entidade_id: id,
        acao: 'HARD_DELETE',
        dados_anteriores: before,
        ip_address: req.ip ?? null,
      },
      client
    );

    await pessoaRepo.hardDeletePessoa(client, id);
  });

  if (before.foto_url) {
    void removeLocalUploadIfUnreferenced(before.foto_url).catch(() => undefined);
  }

  return { deleted: true, id };
}

export async function transferirCelula(
  req: Request,
  pessoaId: string,
  input: TransferirCelulaInput
) {
  const pessoa = await pessoaRepo.findPessoaById(pessoaId);
  if (!pessoa || pessoa.deleted_at !== null) {
    throw new AppError(404, 'Pessoa não encontrada ou inativa.', 'NOT_FOUND');
  }

  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && pessoa.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a pessoa de outra igreja.', 'FORBIDDEN_TENANT');
  }

  if (isLiderCelulaOnly(req)) {
    const inCelula = await pessoaRepo.isPessoaInCelulas(pessoaId, req.allowedCelulaIds ?? []);
    if (!inCelula) {
      throw new AppError(403, 'Pessoa não pertence aos seus grupos.', 'FORBIDDEN_CELULA');
    }
  }

  const celulaRes = await pool.query<{ id: string; igreja_id: string; nome: string }>(
    `SELECT id, igreja_id, nome FROM celulas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [input.celula_destino_id]
  );
  const celulaDestino = celulaRes.rows[0];
  if (!celulaDestino) {
    throw new AppError(404, 'Grupo de destino não encontrado.', 'NOT_FOUND');
  }

  if (!pessoa.igreja_id || celulaDestino.igreja_id !== pessoa.igreja_id) {
    throw new AppError(
      403,
      'O grupo de destino deve pertencer à mesma igreja da pessoa.',
      'CROSS_TENANT_FORBIDDEN'
    );
  }

  await withTransaction(async (client) => {
    const lockedRes = await client.query<{ id: string }>(
      `SELECT id FROM pessoas WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
      [pessoaId]
    );
    if (!lockedRes.rows[0]) {
      throw new AppError(404, 'Pessoa não encontrada ou inativa.', 'NOT_FOUND');
    }

    const prevRes = await client.query<{ celula_id: string; funcao: string }>(
      `SELECT celula_id, funcao::text AS funcao
       FROM celula_membros
       WHERE pessoa_id = $1 AND ativo = TRUE`,
      [pessoaId]
    );

    await client.query(
      `UPDATE celula_membros
       SET ativo = FALSE, data_saida = CURRENT_DATE
       WHERE pessoa_id = $1 AND ativo = TRUE AND celula_id <> $2`,
      [pessoaId, celulaDestino.id]
    );

    await client.query(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, data_entrada, ativo)
       VALUES ($1, $2, $3, $4::funcao_celula_enum, CURRENT_DATE, TRUE)
       ON CONFLICT (celula_id, pessoa_id) WHERE ativo = TRUE
       DO UPDATE SET funcao = EXCLUDED.funcao`,
      [pessoa.igreja_id, celulaDestino.id, pessoaId, input.funcao]
    );

    await client.query(
      `UPDATE pessoas SET sem_celula = FALSE, updated_at = NOW() WHERE id = $1`,
      [pessoaId]
    );

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: pessoa.igreja_id,
        entidade: 'pessoas',
        entidade_id: pessoaId,
        acao: 'TRANSFER_CELL',
        dados_anteriores: { celulas_ativas: prevRes.rows },
        dados_novos: {
          celula_destino_id: celulaDestino.id,
          celula_destino_nome: celulaDestino.nome,
          funcao: input.funcao,
          motivo: input.motivo ?? null,
        },
        ip_address: req.ip ?? null,
      },
      client
    );
  });

  return {
    pessoa_id: pessoaId,
    celula_destino_id: celulaDestino.id,
    celula_destino_nome: celulaDestino.nome,
    funcao: input.funcao,
  };
}

export async function batchPessoas(req: Request, input: BatchPessoasInput) {
  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));

  let processados = 0;
  await withTransaction(async (client) => {
    let refScope: { escopo: string; igreja_id: string | null } | null = null;
    if (input.acao === 'ATRIBUIR_CATEGORIA' || input.acao === 'ATRIBUIR_CARGO') {
      if (!input.referencia_id) {
        throw new AppError(400, 'referencia_id é obrigatório para esta ação em lote.', 'VALIDATION_ERROR');
      }
      if (input.acao === 'ATRIBUIR_CATEGORIA') {
        const cat = await auxRepo.findCategoriaById(input.referencia_id, client);
        if (!cat) throw new AppError(404, 'Categoria não encontrada.', 'NOT_FOUND');
        if (!isGlobal && cat.escopo === 'LOCAL' && cat.igreja_id !== req.tenantIgrejaId) {
          throw new AppError(403, 'Categoria pertence a outra igreja.', 'FORBIDDEN_TENANT');
        }
        refScope = { escopo: cat.escopo, igreja_id: cat.igreja_id };
      } else {
        const cargo = await auxRepo.findCargoById(input.referencia_id, client);
        if (!cargo) throw new AppError(404, 'Cargo não encontrado.', 'NOT_FOUND');
        if (!isGlobal && cargo.escopo === 'LOCAL' && cargo.igreja_id !== req.tenantIgrejaId) {
          throw new AppError(403, 'Cargo pertence a outra igreja.', 'FORBIDDEN_TENANT');
        }
        refScope = { escopo: cargo.escopo, igreja_id: cargo.igreja_id };
      }
    }

    for (const pessoaId of input.pessoa_ids) {
      const pRes = await client.query<{ id: string; igreja_id: string | null }>(
        `SELECT id, igreja_id FROM pessoas WHERE id = $1 LIMIT 1`,
        [pessoaId]
      );
      const p = pRes.rows[0];
      if (!p) continue;
      if (!isGlobal && p.igreja_id !== req.tenantIgrejaId) {
        throw new AppError(403, 'Acesso negado a pessoa de outra igreja.', 'FORBIDDEN_TENANT');
      }
      if (refScope && refScope.escopo === 'LOCAL' && p.igreja_id !== refScope.igreja_id) {
        throw new AppError(
          403,
          'Taxonomia local não pertence à mesma igreja da pessoa.',
          'FORBIDDEN_TENANT'
        );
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

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: req.tenantIgrejaId ?? null,
        entidade: 'pessoas',
        entidade_id: input.pessoa_ids[0]!,
        acao: `BATCH_${input.acao}`,
        dados_novos: {
          acao: input.acao,
          referencia_id: input.referencia_id ?? null,
          pessoa_ids: input.pessoa_ids,
          processados,
        },
        ip_address: req.ip ?? null,
      },
      client
    );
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
