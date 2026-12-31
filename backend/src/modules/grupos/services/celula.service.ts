import { Request } from 'express';
import { PoolClient } from 'pg';
import { pool, withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { removeLocalUploadIfUnreferenced } from '../../uploads/uploads.routes';
import * as celulaRepo from '../repositories/celula.repository';
import * as membroRepo from '../repositories/celula-membro.repository';
import {
  AddMembroCelulaInput,
  CreateCelulaInput,
  ListCelulasQuery,
  UpdateCelulaInput,
  UpdateMembroCelulaInput,
} from '../schemas/celula.schemas';

function isLiderOnly(req: Request): boolean {
  const roles = req.activeRoles ?? [];
  return (
    roles.includes('LIDER_CELULA') &&
    !roles.includes('ADMIN_GLOBAL') &&
    !roles.includes('ADMIN_LOCAL')
  );
}

function isMembroOnly(req: Request): boolean {
  const roles = req.activeRoles ?? [];
  return (
    roles.includes('MEMBRO') &&
    !roles.includes('ADMIN_GLOBAL') &&
    !roles.includes('ADMIN_LOCAL') &&
    !roles.includes('LIDER_CELULA')
  );
}

async function assertCelulaCategoriasScope(
  categoriaIds: string[],
  igrejaId: string
): Promise<void> {
  const uniqueIds = Array.from(new Set(categoriaIds));
  if (uniqueIds.length === 0) return;

  const res = await pool.query<{
    id: string;
    is_sistema: boolean;
    presbiterio_id: string | null;
    igreja_id: string | null;
  }>(
    `SELECT id, is_sistema, presbiterio_id, igreja_id
     FROM celula_categorias
     WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
    [uniqueIds]
  );
  if (res.rows.length !== uniqueIds.length) {
    throw new AppError(404, 'Uma ou mais categorias de grupo não foram encontradas.', 'NOT_FOUND');
  }
  if (
    res.rows.some((r) => !r.is_sistema && r.presbiterio_id === null && r.igreja_id !== igrejaId)
  ) {
    throw new AppError(403, 'Categoria de grupo pertence a outra igreja.', 'FORBIDDEN_TENANT');
  }
}

export async function assertCelulaAccess(req: Request, celulaId: string): Promise<celulaRepo.CelulaRow> {
  const celula = await celulaRepo.findCelulaById(celulaId);
  if (!celula) {
    throw new AppError(404, 'Grupo não encontrado.', 'NOT_FOUND');
  }

  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));

  if (!isGlobal && celula.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a grupo de outra igreja.', 'FORBIDDEN_TENANT');
  }

  if (isLiderOnly(req)) {
    const allowed = req.allowedCelulaIds ?? [];
    if (!allowed.includes(celulaId)) {
      throw new AppError(403, 'Você só pode acessar grupos sob sua liderança.', 'FORBIDDEN_CELULA');
    }
  }

  if (isMembroOnly(req)) {
    const isMember = await membroRepo.isPessoaActiveInCelula(celulaId, req.user!.pessoa_id);
    if (!isMember) {
      throw new AppError(403, 'Você não participa deste grupo.', 'FORBIDDEN_CELULA');
    }
  }

  return celula;
}

export async function listCelulas(req: Request, query: ListCelulasQuery) {
  return celulaRepo.listCelulas({
    query,
    tenantIgrejaId: req.tenantIgrejaId ?? null,
    allowedCelulaIds: req.allowedCelulaIds ?? [],
    restrictToAllowedCelulas: isLiderOnly(req),
    membroPessoaId: isMembroOnly(req) ? req.user!.pessoa_id : null,
  });
}

export async function getCelulaDetail(req: Request, id: string) {
  const celula = await assertCelulaAccess(req, id);
  const [membros, filhas, categorias] = await Promise.all([
    membroRepo.listMembrosByCelula(id, false),
    celulaRepo.listFilhasByOrigemId(id),
    celulaRepo.listCategoriasByCelula(id),
  ]);

  const lideres = membros
    .filter((m) => m.funcao === 'LIDER' || m.funcao === 'CO_LIDER')
    .map((m) => ({
      id: m.id,
      pessoa_id: m.pessoa_id,
      nome_completo: m.nome_completo,
      foto_url: m.foto_url,
      funcao: m.funcao,
    }));

  return {
    ...celula,
    categorias,
    categoria_ids: categorias.map((c) => c.id),
    lideres,
    membros,
    celulas_filhas: filhas,
  };
}

export async function createCelula(req: Request, input: CreateCelulaInput) {
  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  const requestedIgrejaId = req.requestedIgrejaId ?? input.igrejaId ?? input.igreja_id ?? null;

  let igrejaId: string;
  if (!isGlobal) {
    if (requestedIgrejaId && requestedIgrejaId !== req.tenantIgrejaId) {
      throw new AppError(
        403,
        'Não é permitido criar grupo em outra igreja.',
        'CROSS_TENANT_FORBIDDEN'
      );
    }
    if (!req.tenantIgrejaId) {
      throw new AppError(
        400,
        'Selecione uma igreja específica para criar um grupo.',
        'TENANT_REQUIRED'
      );
    }
    igrejaId = req.tenantIgrejaId;
  } else {
    const targetIgrejaId = req.tenantIgrejaId ?? input.igrejaId ?? input.igreja_id ?? null;
    if (!targetIgrejaId) {
      throw new AppError(
        400,
        'Informe igrejaId ou selecione uma igreja específica para criar um grupo.',
        'TENANT_REQUIRED'
      );
    }
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [targetIgrejaId]
    );
    if (!igRes.rows[0]) {
      throw new AppError(404, 'Igreja local não encontrada.', 'NOT_FOUND');
    }
    igrejaId = targetIgrejaId;
  }

  if (input.celula_origem_id) {
    const origem = await celulaRepo.findCelulaById(input.celula_origem_id);
    if (!origem || origem.igreja_id !== igrejaId) {
      throw new AppError(
        400,
        'Grupo de origem deve pertencer à mesma igreja local.',
        'INVALID_ORIGIN_CELL'
      );
    }
  }

  const requestedLiderIds = Array.from(
    new Set([...(input.liderIds ?? []), ...(input.liderId ? [input.liderId] : [])])
  );

  if (requestedLiderIds.length > 0) {
    const lideresRes = await pool.query<{ id: string; igreja_id: string | null }>(
      `SELECT id, igreja_id FROM pessoas WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
      [requestedLiderIds]
    );
    if (lideresRes.rows.length !== requestedLiderIds.length) {
      throw new AppError(400, 'Um ou mais líderes informados não foram encontrados.', 'VALIDATION_ERROR');
    }
    const crossTenant = lideresRes.rows.some((l) => l.igreja_id !== igrejaId);
    if (crossTenant) {
      throw new AppError(
        403,
        'Todos os líderes devem pertencer à mesma igreja do grupo.',
        'CROSS_TENANT_FORBIDDEN'
      );
    }
  }

  const requestedMembroIds = Array.from(new Set(input.membros_iniciais.map((m) => m.pessoa_id)));
  if (requestedMembroIds.length > 0) {
    const membrosRes = await pool.query<{ id: string; igreja_id: string | null }>(
      `SELECT id, igreja_id FROM pessoas WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
      [requestedMembroIds]
    );
    if (membrosRes.rows.length !== requestedMembroIds.length) {
      throw new AppError(
        404,
        'Um ou mais membros iniciais informados não foram encontrados.',
        'NOT_FOUND'
      );
    }
    if (membrosRes.rows.some((m) => m.igreja_id !== igrejaId)) {
      throw new AppError(
        403,
        'Todos os membros iniciais devem pertencer à mesma igreja do grupo.',
        'FORBIDDEN_TENANT'
      );
    }
  }

  await assertCelulaCategoriasScope(input.categoria_ids, igrejaId);

  return withTransaction(async (client) => {
    const celula = await celulaRepo.createCelula(client, igrejaId, input);
    if (input.categoria_ids.length > 0) {
      await celulaRepo.syncCelulaCategorias(client, celula.id, input.categoria_ids);
    }
    const liderSet = new Set(requestedLiderIds);
    for (const liderPessoaId of requestedLiderIds) {
      await membroRepo.addMembro(client, igrejaId, celula.id, {
        pessoa_id: liderPessoaId,
        funcao: 'LIDER',
      });
      await client.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
         SELECT u.id, p.id, $2, $3, TRUE
         FROM usuarios u
         CROSS JOIN papeis p
         WHERE u.pessoa_id = $1 AND u.ativo = TRUE AND p.codigo = 'LIDER_CELULA'
           AND NOT EXISTS (
             SELECT 1 FROM usuario_papeis up
             WHERE up.usuario_id = u.id AND up.papel_id = p.id AND up.igreja_id = $2 AND up.celula_id = $3 AND up.ativo = TRUE
           )
         ON CONFLICT DO NOTHING`,
        [liderPessoaId, igrejaId, celula.id]
      );
    }
    for (const m of input.membros_iniciais) {
      if (liderSet.has(m.pessoa_id) && m.funcao === 'LIDER') continue;
      await membroRepo.addMembro(client, igrejaId, celula.id, {
        pessoa_id: m.pessoa_id,
        funcao: m.funcao,
      });
    }

    if (isLiderOnly(req)) {
      const alreadyIncluded = input.membros_iniciais.some(
        (m) => m.pessoa_id === req.user!.pessoa_id
      );
      if (!alreadyIncluded) {
        await membroRepo.addMembro(client, igrejaId, celula.id, {
          pessoa_id: req.user!.pessoa_id,
          funcao: 'LIDER',
        });
      }
      await client.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
         SELECT $1, id, $2, $3, TRUE
         FROM papeis
         WHERE codigo = 'LIDER_CELULA'
         ON CONFLICT DO NOTHING`,
        [req.user!.id, igrejaId, celula.id]
      );
    }

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: igrejaId,
        entidade: 'celulas',
        entidade_id: celula.id,
        acao: 'CREATE',
        dados_novos: celula,
        ip_address: req.ip ?? null,
      },
      client
    );

    return celula;
  });
}

export async function updateCelula(req: Request, id: string, input: UpdateCelulaInput) {
  const before = await assertCelulaAccess(req, id);

  if (input.celula_origem_id) {
    const origem = await celulaRepo.findCelulaById(input.celula_origem_id);
    if (!origem || origem.igreja_id !== before.igreja_id) {
      throw new AppError(
        400,
        'Grupo de origem deve pertencer à mesma igreja local.',
        'INVALID_ORIGIN_CELL'
      );
    }
    const hasCycle = await celulaRepo.checkCycleInOrigemChain(id, input.celula_origem_id);
    if (hasCycle) {
      throw new AppError(
        409,
        'Referência circular detectada na árvore de multiplicação (celula_origem_id).',
        'MULTIPLICATION_CYCLE'
      );
    }
  }

  if (input.categoria_ids && input.categoria_ids.length > 0) {
    await assertCelulaCategoriasScope(input.categoria_ids, before.igreja_id);
  }

  const result = await withTransaction(async (client) => {
    const updated = await celulaRepo.updateCelula(client, id, input);
    if (input.categoria_ids) {
      await celulaRepo.syncCelulaCategorias(client, id, input.categoria_ids);
    }
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: before.igreja_id,
        entidade: 'celulas',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: before,
        dados_novos: updated,
        ip_address: req.ip ?? null,
      },
      client
    );
    return updated;
  });

  if (before.capa_url && before.capa_url !== result?.capa_url) {
    void removeLocalUploadIfUnreferenced(before.capa_url).catch(() => undefined);
  }
  if (before.avatar_url && before.avatar_url !== result?.avatar_url) {
    void removeLocalUploadIfUnreferenced(before.avatar_url).catch(() => undefined);
  }

  return result;
}

export async function archiveCelula(req: Request, id: string) {
  const before = await assertCelulaAccess(req, id);
  return withTransaction(async (client) => {
    const archived = await celulaRepo.archiveCelula(client, id);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: before.igreja_id,
        entidade: 'celulas',
        entidade_id: id,
        acao: 'ARCHIVE',
        dados_anteriores: before,
        dados_novos: archived,
        ip_address: req.ip ?? null,
      },
      client
    );
    return archived;
  });
}

export async function listMembros(req: Request, celulaId: string, incluirInativos: boolean) {
  await assertCelulaAccess(req, celulaId);
  return membroRepo.listMembrosByCelula(celulaId, incluirInativos);
}

async function syncCelulaMembroLeadershipRole(
  client: PoolClient,
  params: {
    pessoaId: string;
    igrejaId: string;
    celulaId: string;
    funcao: string;
    ativo: boolean;
    actorUsuarioId: string;
  }
): Promise<void> {
  const userRes = await client.query<{ id: string }>(
    `SELECT id FROM usuarios WHERE pessoa_id = $1 LIMIT 1`,
    [params.pessoaId]
  );
  const usuarioId = userRes.rows[0]?.id;
  if (!usuarioId) return;

  const isActiveLeader =
    params.ativo === true && (params.funcao === 'LIDER' || params.funcao === 'CO_LIDER');

  if (isActiveLeader) {
    await client.query(
      `INSERT INTO usuario_papeis (
         usuario_id, papel_id, igreja_id, celula_id, ativo, atribuido_por_usuario_id
       )
       SELECT $1, p.id, $2, $3, TRUE, $4
       FROM papeis p
       WHERE p.codigo = 'LIDER_CELULA'
         AND NOT EXISTS (
           SELECT 1 FROM usuario_papeis up
           WHERE up.usuario_id = $1
             AND up.papel_id = p.id
             AND up.igreja_id = $2
             AND up.celula_id = $3
             AND up.ativo = TRUE
         )
       ON CONFLICT DO NOTHING`,
      [usuarioId, params.igrejaId, params.celulaId, params.actorUsuarioId]
    );
    return;
  }

  const deactRes = await client.query(
    `UPDATE usuario_papeis
     SET ativo = FALSE
     WHERE usuario_id = $1
       AND igreja_id = $2
       AND ativo = TRUE
       AND papel_id = (SELECT id FROM papeis WHERE codigo = 'LIDER_CELULA')
       AND (
         celula_id = $3
         OR (
           celula_id IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM celula_membros cm
             WHERE cm.pessoa_id = $4
               AND cm.igreja_id = $2
               AND cm.ativo = TRUE
               AND cm.funcao IN ('LIDER', 'CO_LIDER')
           )
         )
       )`,
    [usuarioId, params.igrejaId, params.celulaId, params.pessoaId]
  );

  const remainingRoles = await client.query<{ id: string }>(
    `SELECT id FROM usuario_papeis WHERE usuario_id = $1 AND ativo = TRUE LIMIT 1`,
    [usuarioId]
  );
  if (!remainingRoles.rows[0]) {
    await client.query(
      `INSERT INTO usuario_papeis (
         usuario_id, papel_id, presbiterio_id, igreja_id, celula_id, ativo, atribuido_por_usuario_id
       )
       SELECT $1, p.id, NULL, $2, NULL, TRUE, $3
       FROM papeis p
       WHERE p.codigo = 'MEMBRO'
       ON CONFLICT DO NOTHING`,
      [usuarioId, params.igrejaId, params.actorUsuarioId]
    );
  }

  if ((deactRes.rowCount ?? 0) > 0) {
    await client.query(
      `UPDATE usuarios
       SET versao_token = versao_token + 1,
           updated_at = NOW()
       WHERE id = $1`,
      [usuarioId]
    );
  }
}

export async function addMembro(req: Request, celulaId: string, input: AddMembroCelulaInput) {
  const celula = await assertCelulaAccess(req, celulaId);
  const pessoaRes = await pool.query<{ id: string; igreja_id: string | null }>(
    `SELECT id, igreja_id FROM pessoas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
    [input.pessoa_id]
  );
  const pessoa = pessoaRes.rows[0];
  if (!pessoa) {
    throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');
  }
  if (pessoa.igreja_id !== celula.igreja_id) {
    throw new AppError(
      403,
      'Não é permitido vincular pessoa de outra igreja ao grupo.',
      'CROSS_TENANT_FORBIDDEN'
    );
  }
  const alreadyActive = await membroRepo.isPessoaActiveInCelula(celulaId, input.pessoa_id);
  if (alreadyActive) {
    throw new AppError(
      409,
      'Esta pessoa já é participante ativa deste grupo.',
      'MEMBER_ALREADY_ACTIVE'
    );
  }

  return withTransaction(async (client) => {
    const membro = await membroRepo.addMembro(client, celula.igreja_id, celulaId, input);
    if (!isLiderOnly(req) && (input.funcao === 'LIDER' || input.funcao === 'CO_LIDER')) {
      await syncCelulaMembroLeadershipRole(client, {
        pessoaId: input.pessoa_id,
        igrejaId: celula.igreja_id,
        celulaId,
        funcao: input.funcao,
        ativo: true,
        actorUsuarioId: req.user!.id,
      });
    }
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        igreja_id: celula.igreja_id,
        entidade: 'celula_membros',
        entidade_id: membro.id,
        acao: 'CREATE',
        dados_novos: membro,
        ip_address: req.ip ?? null,
      },
      client
    );
    return membro;
  });
}

export async function updateMembro(
  req: Request,
  celulaId: string,
  membroId: string,
  input: UpdateMembroCelulaInput
) {
  const celula = await assertCelulaAccess(req, celulaId);
  return withTransaction(async (client) => {
    const updated = await membroRepo.updateMembro(client, celulaId, membroId, input);
    if (!updated) {
      throw new AppError(404, 'Vínculo de membro não encontrado no grupo.', 'NOT_FOUND');
    }
    await syncCelulaMembroLeadershipRole(client, {
      pessoaId: updated.pessoa_id as string,
      igrejaId: celula.igreja_id,
      celulaId,
      funcao: updated.funcao as string,
      ativo: Boolean(updated.ativo),
      actorUsuarioId: req.user!.id,
    });
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        igreja_id: celula.igreja_id,
        entidade: 'celula_membros',
        entidade_id: membroId,
        acao: 'UPDATE',
        dados_novos: updated,
        ip_address: req.ip ?? null,
      },
      client
    );
    return updated;
  });
}
